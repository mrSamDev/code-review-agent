import { Gauge } from "prom-client";
import { register } from "./register.ts";

export const dbPoolConnections = new Gauge({
  name: "db_pool_connections",
  help: "Active + idle connections per pool",
  labelNames: ["pool"] as const,
  registers: [register],
});

export const dbPoolWaiting = new Gauge({
  name: "db_pool_waiting",
  help: "Number of requests waiting for a DB connection",
  labelNames: ["pool"] as const,
  registers: [register],
});
