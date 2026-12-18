const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool, types } = require("pg");

// PostgreSQL DATE (OID 1082) повертаємо як рядок YYYY-MM-DD,
// щоб дата не змінювалась через часовий пояс.
types.setTypeParser(1082, (value) => value);

// 16 віртуальних вузлів: БД обирається за останнім символом UUID
const SHARD_KEYS = "0123456789abcdef".split("");

function createPool(config) {
  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    max: config.max,
  });

  // без обробника обрив з'єднання з однією БД покладе весь процес
  pool.on("error", (error) => {
    console.error(`Pool error (${config.database}):`, error.message);
  });

  return pool;
}

// mapping.json: ключ (0..f) -> host, port, database.
// Логін і пароль однакові для всіх БД і беруться з .env
function loadMapping(file) {
  const data = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));

  for (const key of SHARD_KEYS) {
    if (!data.databases || !data.databases[key]) {
      throw new Error(`mapping.json: no database for key "${key}"`);
    }
  }

  return data.databases;
}

const mappingFile = process.env.SHARD_MAPPING_FILE;
const poolByKey = {};
let pools;

if (mappingFile) {
  const mapping = loadMapping(mappingFile);
  const max = Number(process.env.SHARD_POOL_MAX || 5);

  pools = SHARD_KEYS.map((key) => {
    poolByKey[key] = createPool({ ...mapping[key], max });
    return poolByKey[key];
  });
} else {
  // без mapping.json усі 16 ключів ведуть в одну БД (як до шардингу)
  const single = createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    max: 10,
  });

  for (const key of SHARD_KEYS) {
    poolByKey[key] = single;
  }

  pools = [single];
}

function shardKey(id) {
  return String(id).slice(-1).toLowerCase();
}

function poolFor(id) {
  const pool = poolByKey[shardKey(id)];

  if (!pool) {
    throw new Error(`No database for id ${id}`);
  }

  return pool;
}

// id генерує додаток, а не база: треба знати шард ще до INSERT
function newId(key) {
  const id = crypto.randomUUID();
  return key ? id.slice(0, -1) + key : id;
}

module.exports = {
  SHARD_KEYS,
  sharded: Boolean(mappingFile),
  pools,
  shardKey,
  poolFor,
  newId,
};
