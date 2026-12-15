import { Redis } from "ioredis";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";

const redisHost = process.env.REDIS_HOST || "127.0.0.1"; //before production remider update
const redisPort = Number(process.env.REDIS_PORT) || 6379;
const redisPassword = process.env.REDIS_PASS || undefined;

export const redisOptions = {
  host: redisHost,
  port: redisPort,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  password: redisPassword,

  retryStrategy(times) {
    return Math.min(times * 2500, 30000); // 2.5s, 5s... max every 30s (never permanently dies)
  },

  reconnectOnError(err) {
    const targetError = "READONLY";
    if (err.message.includes(targetError)) {
      return true; // Reconnect if read-only failover happens
    }
    return false;
  },
};

export const redisConnection = new Redis(redisOptions);

redisConnection.on("connect", () => {
  console.log("Redis Connected");
});

redisConnection.on("error", (err) => {
  console.error("[Redis Error]", err.message);
});

redisConnection.on("reconnecting", () => {
  console.log("Redis Reconnecting");
});

const INCR_WITH_TTL_LUA = `
local v = redis.call("INCR", KEYS[1])
if v == 1 or redis.call("TTL", KEYS[1]) == -1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
return v
`;

const DECR_CLAMPED_LUA = `
if redis.call("EXISTS", KEYS[1]) == 0 then return 0 end
local v = redis.call("DECR", KEYS[1])
if v <= 0 then
  redis.call("DEL", KEYS[1])
  return 0
end
return v
`;

async function exec(fn, { fallback = undefined, op = "redis" } = {}) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error({ op, err: err.message }, "[Redis Operation Error]");
    if (fallback !== undefined) return fallback;
    throw new AppError(
      "Temporary verification service error. Please try again.",
      503,
      "REDIS_UNAVAILABLE",
    );
  }
}
export const redis = {
  get: (key, fallback) =>
    exec(() => redisConnection.get(key), { fallback, op: "get" }),
  del: (...keys) =>
    keys.length ? exec(() => redisConnection.del(...keys), { op: "del" }) : 0,
  set: (key, val, ttlSec) =>
    exec(
      () =>
        ttlSec
          ? redisConnection.set(key, String(val), "EX", ttlSec)
          : redisConnection.set(key, String(val)),
      { op: "set" },
    ),
  setNx: (key, val, ttlSec) =>
    exec(
      async () =>
        (await redisConnection.set(key, String(val), "EX", ttlSec, "NX")) ===
        "OK",
      { op: "setNx" },
    ),
  incrWithTtl: (key, ttlSec) =>
    exec(
      () => redisConnection.eval(INCR_WITH_TTL_LUA, 1, key, String(ttlSec)),
      { op: "incrWithTtl" },
    ),
  decrClamped: (key) =>
    exec(() => redisConnection.eval(DECR_CLAMPED_LUA, 1, key), {
      op: "decrClamped",
    }),
  eval: (script, keys = [], args = []) =>
    exec(() => redisConnection.eval(script, keys.length, ...keys, ...args), {
      op: "eval",
    }),
};
