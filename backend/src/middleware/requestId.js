import { randomUUID } from "node:crypto";

const SAFE_REQUEST_ID_REGEX = /^[a-zA-Z0-9._-]{8,64}$/;

/**
 * Assigns a globally unique correlation ID (UUID) per request
 * and echoes it back via X-Request-Id for client & DevOps log tracing.
 */
export function requestId(req, res, next) {
  const incoming = req.headers["x-request-id"];
  const id =
    typeof incoming === "string" && SAFE_REQUEST_ID_REGEX.test(incoming.trim())
      ? incoming.trim()
      : randomUUID();

  req.id = id;
  res.setHeader("X-Request-Id", id);
  next();
}