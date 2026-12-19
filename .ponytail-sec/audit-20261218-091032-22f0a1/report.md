# Security & Code Audit Report (`audit-20261218-091032-22f0a1`)

**Scope:** Scoped audit of the 22 user-specified backend files (`app.js`, `env.js`, `email.js`, `redis.js`, `swagger.js`, `User.js`, `email.queue.js`, `email.worker.js`, `brevo.provider.js`, `otp.service.js`, `email.service.js`, `webhook.service.js`, `auth.service.js`, `payment.service.js`, `authController.js`, `webhookController.js`, `routes/auth.js`, `routes/webhooks.js`, `middleware/auth.js`, `rateLimiter.js`, `ensure-indexes.js`, `seed.js`). Remaining repository paths are `out_of_scope` for this run.

**Delta since last audit (`audit-20261207-085614-45c1`, overlapping scope):**
- ✅ Resolved: `S5` (percent-encoded `videoId` normalized in `middleware/auth.js:75-83`), `S3` (`isBypassed()` removed from `rateLimiter.js`), `S1` JWT side (`middleware/auth.js:122` rejects `typ==='hls'` and missing `jti`), `S16` logger side (`app.js:38` uses `scrubSensitiveQuery`), and `S2` logout side (`auth.service.js:284` purges `PlaybackSession`).
- 🔁 Recurring (within 22-file scope): `C2` (`env.js:8`), `D1`, `D2`, `D3`, `S2` (containment side in `auth.service.js:217-229`), `S6` (prior `S9` in `app.js:35` & `rateLimiter.js:10`).
- 🔴 New (in new/modified email, auth, payment, and webhook files): `C1`, `C2`, `S1`, `S3`, `S4`, `S5`, `S7`, `S8`.

---

### Pass 1 · Code (`ponytail` / `ponytail-sec-audit`)

`C1` **Dead Redis helpers, commented register block, and duplicated OTP dispatch inflate auth surface**
`backend/src/config/redis.js:76`, `backend/src/controllers/authController.js:37`, `backend/src/services/auth.service.js:369`: `redis.get` and `redis.set` have zero callers in `backend/src`; `authController.js` leaves an old commented-out `register` block (lines 37–46) and duplicates un-trimmed `x-client-platform` extraction in `refresh`/`logout` instead of reusing `getContext(req)`; `AuthService.registerUser` duplicates `EmailService.sendOtpEmail` + `rollbackIssuedOtp` inline for existing unverified accounts instead of sharing `dispatchVerificationOtp`. **Break-risk: Low.**

`C2` **OTP dispatch duplicates plaintext code into Redis job subject metadata**
`backend/src/services/email/email.service.js:17`: `sendOtpEmail` places plaintext `${otp}` into `subject` even though Brevo template mode ignores `subject` (`brevo.provider.js:46-48`) and console mode already prints `params.otp`. Replace with static `"MA Creation Verification Code"`. **Break-risk: Low.**

`C3` **Unvalidated EMAIL_PROVIDER allows silent console fallback and dev streamTokenSecret shares JWT_SECRET**
`backend/src/config/env.js:8,33`: `env.emailProvider` accepts any arbitrary string without validation (a typo silently disables real emails), and `streamTokenSecret` falls back to `jwtSecret` outside `NODE_ENV=production` (recurring `C2`). **Break-risk: Medium.**
> ⚠️ Static analysis only — validate at runtime. Ensure local/CI dev envs define distinct `STREAM_TOKEN_SECRET` and valid `EMAIL_PROVIDER` (`brevo` | `console`) before tightening boot assertions.

Clean for Pass 1 (no removable bloat): `email.js`, `swagger.js`, `User.js`, `email.queue.js`, `email.worker.js`, `brevo.provider.js`, `otp.service.js`, `webhook.service.js`, `payment.service.js`, `webhookController.js`, `routes/auth.js`, `routes/webhooks.js`, `middleware/auth.js`, `rateLimiter.js`, `ensure-indexes.js`, `seed.js`.

---

### Pass 2 · Dependencies

Zero new dependencies were added for the Brevo/OTP/BullMQ pipeline (native Node 20 `node:crypto`, `fetch`, `AbortSignal.timeout`, and existing `bullmq`/`ioredis` were reused). Existing `backend/package.json` findings carry forward:

- `D1` **Exact-pinned mongoose 8.18.0 exposes prototype pollution via unvalidated admin updates** (`backend/package.json:33`) → **upgrade-pin** to `>=8.24.7` (recurring; Automattic/MongoDB org maintainer, `SECURITY.md` via Tidelift, OpenSSF Scorecard ~6.4). **Break-risk: Medium.**
- `D2` **Dev-only swagger-ui-express in prod dependencies runs Scarf install telemetry in Docker** (`backend/package.json:37`) → **remove** from `dependencies` to `devDependencies` (recurring; individual maintainer, stale `5.0.1`, unused when `NODE_ENV=production`). **Break-risk: Medium.**
- `D3` **Remaining pinned email, auth, and queue runtime dependencies are org-maintained** (`backend/package.json:19`) → **keep** exact `package-lock.json` pins (`bullmq@6.3.19`, `ioredis@6.0.0`, `express-rate-limit@8.7.0`, `jsonwebtoken@9.0.3`, `argon2@0.45.1`, `helmet@8.1.0`, `zod@4.6.5`, `razorpay@2.9.6`, `@sentry/node@11.12.0`, `pino@10.4.0`, `pino-http@11.0.0`, `cookie-parser@1.4.7`, `cors@2.8.5`, `dotenv@16.4.7`, `express@5.1.0`). **Break-risk: Low.**

---

### Pass 3 · Security Findings

| # | Class | Rating | Stage | Location | Finding | Fix | Break-risk |
|---|---|---|---|---|---|---|---|
| S1 | Vulnerability | Severity: Medium (CVSS-B 6.9) | 1 · Trust | `backend/src/services/payment.service.js:257` | `[inject]` String `.length` check before `crypto.timingSafeEqual` crashes `/api/payments/webhook` with `RangeError` (`500`) on multibyte UTF-8 `x-razorpay-signature` headers | Compare UTF-8 `Buffer.byteLength` / `Buffer.from` lengths before `timingSafeEqual` | Low |
| S2 | Vulnerability | Severity: Medium (CVSS-B 6.0) | 1 · Trust | `backend/src/services/auth.service.js:217` | `[auth]` `refreshTokens` skips `isEmailVerified` and `lockedUntil` checks, and breach containment omits `PlaybackSession.deleteMany` | Enforce verification + lock checks and purge `PlaybackSession` on token reuse | Low |
| S3 | Hardening | Efficacy: High | 2 · Authz | `backend/src/middleware/rateLimiter.js:54` | `[auth · CWE-307]` `authLimiter` left at `max: 150` per 15m from testing, expanding Argon2id CPU DoS and credential stuffing window 30× | Lower `authLimiter` max to `15`–`25` per 15m | Low |
| S4 | Hardening | Efficacy: High | 4 · Data | `backend/src/config/email.js:28` | `[secret · CWE-1188]` Production boot with `EMAIL_PROVIDER!=brevo` only warns, permits `OTP_HMAC_SECRET` fallback to `jwtSecret`, and logs plaintext OTPs in `brevo.provider.js:33` | Require `OTP_HMAC_SECRET !== JWT_SECRET` always in prod and block `console` provider in live prod | Medium |
| S5 | Hardening | Efficacy: Medium | 1 · Trust | `backend/src/controllers/authController.js:100` | `[auth · CWE-352]` `refresh` and `logout` fall back to `req.cookies?.refreshToken` even when mobile `x-client-platform` skips `refreshCsrfGuard` | Restrict cookie reading strictly to `platform === 'WEB'` | Medium |
| S6 | Hardening | Efficacy: Medium | 2 · Authz | `backend/src/app.js:35` | `[isolate · CWE-770]` `trust proxy: 1` collapses or allows spoofing behind 2-hop CDN→Caddy→backend chains, and `rateLimiter.js` uses volatile `MemoryStore` | Match proxy hop trust to edge topology and back limiters with Redis | Medium |
| S7 | Hardening | Efficacy: Low | 2 · Authz | `backend/src/services/auth.service.js:413` | `[auth · CWE-204]` `resendVerification` returns `429 OTP_COOLDOWN` for unverified existing emails vs silent `200` for unknown/verified emails | Return generic `200` silently during cooldown or document UX tradeoff | Medium |
| S8 | Hardening | Efficacy: Low | 4 · Data | `backend/src/app.js:49` | `[expose · CWE-693]` `helmet({ contentSecurityPolicy: false })` disables CSP even when `NODE_ENV=production` disables `/api-docs` | Enable default CSP when `NODE_ENV === 'production'` | Low |

```text
Vectors:
  S1  CVSS-B 6.9  CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:L/SC:N/SI:N/SA:N
  S2  CVSS-B 6.0  CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:H/VI:L/VA:N/SC:N/SI:N/SA:N
```

`kill-chain: 2 vulnerability paths and 6 hardening gaps found within the 22-file perimeter.`

**Blast radius & perimeter:** Within the 22 audited files, the OTP/Brevo subsystem itself enforces strong cryptographic boundaries (`HMAC-SHA256`, `timingSafeEqual`, atomic Redis Lua scripts, strict `verify-before-login`, and `timingSafeEqual` secret checks on `/api/webhooks/brevo`). The highest newly confirmed runtime bugs sit at adjacent trust edges: an unauthenticated caller can trigger a `500` crash on the Razorpay webhook (`S1`), and compromised/revoked refresh families leave `PlaybackSession` UUIDs alive while `refreshTokens` ignores `lockedUntil` (`S2`). Note that scores are `CVSS-B` base metrics assuming worst-case reachability outside deployment controls we cannot verify statically (such as Cloudflare/Caddy network boundaries).

**If I were you:** Start with `S1`, `S2`, and `S3` — all three are Low break-risk, 2–5 line fixes that eliminate a live unauthenticated `500` crash (`S1`), close session persistence across refresh/theft containment (`S2`), and restore Argon2id brute-force protection (`S3`) before your KVM deploy. Next tighten `S4` (`env.js`) so a typo or misconfigured container can never log OTPs in live production.

> 8 open findings (2 vulnerability, 6 hardening), 4 with Medium break risk — triaged below under `triage/`.
