#!/usr/bin/env node
// Показує, скільки планів і локацій (з JSONB) лежить у кожній з 16 БД,
// і перевіряє, що останній символ id збігається з БД (рядок "wrong" має бути 0).
//
//   docker compose -f docker-compose.shard.yml exec web node tools/shard-stats.js
require("dotenv").config({ quiet: true });

const fs = require("fs");
const { Client } = require("pg");

const mappingFile = process.env.SHARD_MAPPING_FILE || "config/mapping.json";
const mapping = JSON.parse(fs.readFileSync(mappingFile, "utf8")).databases;

async function stats(key) {
  const db = mapping[key];
  const client = new Client({
    host: db.host,
    port: db.port,
    database: db.database,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });

  await client.connect();
  try {
    const res = await client.query(
      `
      SELECT
        (SELECT count(*) FROM travel_plans) AS plans,
        (SELECT COALESCE(sum(jsonb_array_length(locations)), 0) FROM travel_plans) AS locations,
        (SELECT count(*) FROM travel_plans WHERE right(id::text, 1) <> $1)
          + (SELECT count(*)
             FROM travel_plans, jsonb_array_elements(locations) AS l
             WHERE right(l ->> 'id', 1) <> $1) AS wrong
      `,
      [key]
    );
    return { key, name: `${db.host}/${db.database}`, ...res.rows[0] };
  } finally {
    await client.end();
  }
}

async function main() {
  const rows = await Promise.all(Object.keys(mapping).sort().map(stats));

  console.log("key  database              plans  locations  wrong");
  for (const r of rows) {
    console.log(
      `${r.key}    ${r.name.padEnd(20)} ${String(r.plans).padStart(6)} ${String(r.locations).padStart(10)} ${String(r.wrong).padStart(6)}`
    );
  }

  const total = (field) => rows.reduce((sum, r) => sum + Number(r[field]), 0);
  console.log(`total                      ${String(total("plans")).padStart(6)} ${String(total("locations")).padStart(10)} ${String(total("wrong")).padStart(6)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
