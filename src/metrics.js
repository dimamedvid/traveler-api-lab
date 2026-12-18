const client = require("prom-client");
const shards = require("./db/shards");

const register = new client.Registry();

// стандартні метрики процесу Node.js: CPU, пам'ять, event loop lag, GC
client.collectDefaultMetrics({ register });

// час відповіді по маршрутах. route береться з шаблону Express
// (/api/travel-plans/:id), а не з реального URL, щоб не було тисяч рядів з різними id
const httpDuration = new client.Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status"],
  buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

// стан пулу з'єднань для кожної БД (shard = останній символ id, 0..f)
new client.Gauge({
  name: "db_pool_connections",
  help: "pg pool connections by state",
  labelNames: ["shard", "state"],
  registers: [register],
  collect() {
    for (const key of shards.SHARD_KEYS) {
      const pool = shards.poolFor(key);
      this.set({ shard: key, state: "total" }, pool.totalCount);
      this.set({ shard: key, state: "idle" }, pool.idleCount);
      this.set({ shard: key, state: "waiting" }, pool.waitingCount);
    }
  },
});

function metricsMiddleware(req, res, next) {
  if (req.path === "/metrics") {
    return next();
  }

  const end = httpDuration.startTimer();

  res.on("finish", () => {
    const route = req.route
      ? `${req.baseUrl}${req.route.path === "/" ? "" : req.route.path}`
      : "unmatched";

    end({ method: req.method, route, status: res.statusCode });
  });

  next();
}

async function metricsHandler(req, res) {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
}

module.exports = { metricsMiddleware, metricsHandler };
