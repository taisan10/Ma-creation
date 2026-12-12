import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import AccessTokenSession from "../models/AUTH/AccessTokenSession.js";
import User from "../models/AUTH/User.js";
import PlaybackSession from "../models/LMS/PlaybackSession.js";

export async function authenticate(req, res, next) {
  // 🛡️ Security Check: Query parameter token sirf video streaming routes par allow karein (URL token leakage defense)
  // Query parameters ko sanitize karke sirf pathname verify karein (Prevents /api/admin/users?ref=/api/videos bypass)
  const requestPath = (req.originalUrl || req.url || "").split("?")[0];
  const isVideoRoute = Boolean(
    req.baseUrl?.startsWith("/api/videos") ||
    requestPath.startsWith("/api/videos"),
  );

  // 1. Header se token lein; agar header na ho to query parameter se (sirf video routes par)
  const rawToken = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : isVideoRoute
      ? req.query?.token
      : null;

  if (!rawToken) {
    return next(new AppError("Authentication required", 401, "UNAUTHORIZED"));
  }

  // Android ke liye playback session token (UUID format)
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      rawToken,
    )
  ) {
    // 🛡️ Security Check 1: Playback token ko sirf video routes par allow karein
       if (!isVideoRoute || requestPath.endsWith("/playback-token")) {
      return next(
        new AppError(
          "Login access token required to create a playback session",
          403,
          "FORBIDDEN",
        ),
      );
    }
    try {
      const session = await PlaybackSession.findOne({ token: rawToken });
      if (!session || (session.expiresAt && session.expiresAt <= new Date())) {
        return next(
          new AppError(
            "Playback session expired or invalid",
            401,
            "UNAUTHORIZED",
          ),
        );
      }

      // Video ID Binding check (Token usi video ka hona chahiye)
           let decodedPath = requestPath;
      try {
        decodedPath = decodeURIComponent(requestPath);
      } catch {
        return next(new AppError("Malformed video path", 400, "BAD_REQUEST"));
      }

      const videoIdMatch = decodedPath.match(/\/api\/videos\/([0-9a-fA-F]{24})(?:\/|$)/);
      if (!videoIdMatch || session.video.toString() !== videoIdMatch[1].toLowerCase()) {
        return next(
          new AppError(
            "Playback session does not belong to this video",
            403,
            "FORBIDDEN",
          ),
        );
      }

      const user = await User.findById(session.user).select(
        "role isActive lockedUntil email playbackLocked",
      );
      if (!user || !user.isActive) {
        return next(
          new AppError(
            "User account inactive or not found",
            401,
            "UNAUTHORIZED",
          ),
        );
      }

      // 🛡️ Account Lockout Defense for Playback Sessions
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        const waitMinutes = Math.ceil(
          (user.lockedUntil.getTime() - Date.now()) / 60000,
        );
        return next(
          new AppError(
            `Account is temporarily locked. Please try again in ${waitMinutes} minute(s).`,
            423,
            "ACCOUNT_LOCKED",
          ),
        );
      }

      req.user = {
        sub: user._id.toString(),
        userId: user._id.toString(),
        id: user._id.toString(),
        email: user.email,
        role: user.role,
        playbackLocked: Boolean(user.playbackLocked),
        playbackSessionId: session._id,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  let payload;
  try {
    payload = jwt.verify(rawToken, env.jwtSecret);
  } catch {
    return next(new AppError("Invalid or expired token", 401, "UNAUTHORIZED"));
  }

  
     if (payload.typ === "hls" || !payload.jti) {
    return next(
      new AppError("Invalid authentication token scope", 401, "UNAUTHORIZED"),
    );
  }

  try {
    // 1. Instant Revocation Check (Logout ke baad token instantly dead hoga)
    const session = await AccessTokenSession.findOne({ jti: payload.jti });
    if (!session || session.expiresAt <= new Date()) {
      return next(
        new AppError("Session revoked or expired", 401, "UNAUTHORIZED"),
      );
    }

    // 2. Active status check
    const user = await User.findById(payload.sub).select(
      "role isActive lockedUntil playbackLocked",
    );
    if (!user || !user.isActive) {
      return next(
        new AppError("User account inactive or not found", 401, "UNAUTHORIZED"),
      );
    }

    // 🛡️ Account Lockout Defense: Agar account locked hai to request reject karein
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const waitMinutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60000,
      );
      return next(
        new AppError(
          `Account is temporarly locked. Please try again in ${waitMinutes} minute(s).`,
          423,
          "ACCOUNT_LOCKED",
        ),
      );
    }
    req.user = {
      sub: user._id.toString(),
      userId: user._id.toString(),
      id: user._id.toString(),
      email: payload.email,
      role: user.role,
      playbackLocked: Boolean(user.playbackLocked),
      jti: payload.jti,
      sessionId: payload.sessionId,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return next(new AppError("Admin access required", 403, "FORBIDDEN"));
  }
  next();
}
