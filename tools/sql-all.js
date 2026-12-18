#!/usr/bin/env node
// Застосовує один SQL файл (DDL або DML) на всіх 16 БД з mapping.json.
//
//   node tools/sql-all.js <file.sql | -> [--dry-run]
//
// "-" означає читати SQL зі stdin, наприклад у контейнері:
//   docker compose -f docker-compose.shard.yml exec -T web node tools/sql-all.js - < script.sql
//
// Як працює:
//   1. з'єднання і BEGIN у кожній з 16 БД;
//   2. весь файл виконується в кожній БД;
//   3. якщо хоч одна БД дала помилку, ROLLBACK у всіх;
//   4. інакше PREPARE TRANSACTION у всіх (двофазний коміт),
//      і тільки коли всі 16 підготовлені, COMMIT PREPARED.
// Так зміни або є у всіх 16 БД, або їх немає ніде.
// --dry-run виконує скрипт і робить ROLLBACK, щоб перевірити його без змін.
require("dotenv").config({ quiet: true });

const fs = require("fs");
const crypto = require("crypto");
const { Client } = require("pg");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const file = args.find((arg) => arg !== "--dry-run");

if (!file) {
  console.error("Usage: node tools/sql-all.js <file.sql | -> [--dry-run]");
  process.exit(2);
}

const mappingFile = process.env.SHARD_MAPPING_FILE || "config/mapping.json";
const mapping = JSON.parse(fs.readFileSync(mappingFile, "utf8")).databases;
const sql = fs.readFileSync(file === "-" ? 0 : file, "utf8");

if (sql.trim().length === 0) {
  console.error("SQL file is empty");
  process.exit(2);
}

// id підготовленої транзакції унікальний на весь сервер PostgreSQL,
// тому до спільної частини додаємо ключ БД (на одному вузлі їх 4)
const gid = `sql_all_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

async function main() {
  const targets = Object.keys(mapping).sort().map((key) => ({
    key,
    name: `${mapping[key].host}/${mapping[key].database}`,
    client: new Client({
      host: mapping[key].host,
      port: mapping[key].port,
      database: mapping[key].database,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    }),
    status: "not run",
  }));

  // крок 1 і 2: з'єднання, BEGIN і скрипт у кожній БД
  const results = await Promise.allSettled(
    targets.map(async (t) => {
      await t.client.connect();
      await t.client.query("BEGIN");
      t.inTx = true;
      const res = await t.client.query(sql);
      const list = Array.isArray(res) ? res : [res];
      t.rows = list.reduce((sum, r) => sum + (r.rowCount || 0), 0);
      t.status = "ok";
    })
  );

  results.forEach((r, i) => {
    if (r.status === "rejected") {
      targets[i].status = `error: ${r.reason.message}`;
    }
  });

  const failed = targets.filter((t) => t.status !== "ok");
  let outcome;

  if (failed.length > 0 || dryRun) {
    // крок 3: відкат у всіх БД
    await Promise.allSettled(
      targets.filter((t) => t.inTx).map((t) => t.client.query("ROLLBACK"))
    );
    outcome = dryRun && failed.length === 0 ? "DRY RUN, rolled back" : "ROLLBACK on all databases";
  } else {
    // крок 4: перша фаза, підготовка в усіх БД
    const prepared = await Promise.allSettled(
      targets.map((t) => t.client.query(`PREPARE TRANSACTION '${gid}_${t.key}'`))
    );
    const notPrepared = prepared.filter((r) => r.status === "rejected");

    if (notPrepared.length > 0) {
      // хтось не зміг підготуватись: скасовуємо ті, що вже підготовлені
      await Promise.allSettled(
        targets.map((t, i) =>
          prepared[i].status === "fulfilled"
            ? t.client.query(`ROLLBACK PREPARED '${gid}_${t.key}'`)
            : null
        )
      );
      prepared.forEach((r, i) => {
        if (r.status === "rejected") {
          targets[i].status = `prepare error: ${r.reason.message}`;
        }
      });
      outcome = "ROLLBACK on all databases";
    } else {
      // друга фаза: коміт у всіх
      const committed = await Promise.allSettled(
        targets.map((t) => t.client.query(`COMMIT PREPARED '${gid}_${t.key}'`))
      );
      committed.forEach((r, i) => {
        if (r.status === "rejected") {
          targets[i].status = `commit error: ${r.reason.message} (finish with COMMIT PREPARED '${gid}_${t.key}')`;
        }
      });
      outcome = committed.every((r) => r.status === "fulfilled")
        ? "COMMIT on all databases"
        : "PARTIAL COMMIT, see errors";
    }
  }

  await Promise.allSettled(targets.map((t) => t.client.end()));

  for (const t of targets) {
    const rows = t.rows !== undefined ? `, rows: ${t.rows}` : "";
    console.log(`${t.key}  ${t.name.padEnd(20)} ${t.status}${rows}`);
  }
  console.log(`Result: ${outcome}`);

  process.exit(outcome.startsWith("COMMIT") || outcome.startsWith("DRY RUN") ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
