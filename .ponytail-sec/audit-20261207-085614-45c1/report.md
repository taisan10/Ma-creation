# Ponytail Security Audit — `MA-Creation(update26)` (`20171f6`)

- **Scope:** Commit `20171f632fea385b69b26cbc693818a3ca5c1505` (`main`, 17 changed/deleted LMS, streaming, worker, and dependency files) plus `backend/src/middleware/rateLimiter.js` and directly coupled callers/sinks (`auth.service.js`, `admin.service.js`, `upload.middleware.js`, `docker-compose.yml`, `.env`, `next/src/components/courses/video-preview-dialog.tsx`).
- **Verification:** Offline static analysis & `node --check` on `backend/src/**/*.js`. No live MongoDB/Redis/MinIO/Docker stack ran here.

---

### Pass 1 · Code

- `C1` **Omitted watchEventSchema on watch-event leaves filter injection and unbounded writes open**
  `backend/src/routes/videos.js:24`: `watchEventSchema` is already defined in `backend/src/validators/video.validator.js:58-75` (alongside dead `videoMetaBodySchema` at lines 36-48), yet `POST /:videoId/watch-event` mounts no `validate(...)` middleware. Raw `req.body` passes into `PlaybackSession.findOne({ token })` without `sanitizeFilter` (allowing `{"$ne": null}` query matching), `type='started'` writes uncapped `Number(seconds)` including `Infinity`, and empty request bodies trigger 500 `TypeError`. Wire `validate(watchEventSchema)` onto the route, delete unused `videoMetaBodySchema`, and align `createVideoMetaSchema` max title length (`160`) with `Video.js:10`.
  **Break-risk: Medium** — strict Zod validation may reject non-UUID mobile payloads or edge event fields not visible statically.
  > ⚠️ Static analysis only — validate at runtime. Apply the fix and run it (build + deploy + exercise the real path) before trusting it; removal findings can be wrong.

- `C2` **Fallback streamTokenSecret and substring origin allowlist widen trust boundaries**
  `backend/src/config/env.js:8`: `streamTokenSecret` falls back to `process.env.JWT_SECRET` whenever `STREAM_TOKEN_SECRET` is unset (both `.env` and `backend/.env` omit it), letting 30-minute HLS `?st=` tokens satisfy `authenticate` without `jti` or `typ` rejection. Separately, `VideoService.getVideoKey` (`video.service.js:89-98`) and `app.js:46-54` accept empty `Origin`/`Referer` and check `startsWith(env.clientUrl)` plus `.includes('localhost'|'pinggy'|'trycloudflare')` unconditionally. Enforce an isolated `STREAM_TOKEN_SECRET` in `assertProductionEnv()` and replace substring/prefix checks with exact `new URL(header).origin` matching (dev hosts gated behind `NODE_ENV !== 'production'`).
  **Break-risk: Medium** — requiring `STREAM_TOKEN_SECRET` fails startup until env vars are added, and strict origin matching can break multi-origin or mobile preview configs if unconfigured.
  > ⚠️ Static analysis only — validate at runtime. Apply the fix and run it (build + deploy + exercise the real path) before trusting it; removal findings can be wrong.

- `C3` **Course and category deletion helpers duplicate and omit worker and temp cleanup**
  `backend/src/services/course.service.js:44`: `deleteCategory` (lines 44-58) and `deleteCourse` (lines 92-102) delete MongoDB documents before calling `deleteMinioVideoAssets` and omit the BullMQ/Redis job cancellation and `/tmp/uploads/<videoId>` cleanup implemented in `deleteVideo` (lines 151-190), while all three omit `WatchLog`/`PlaybackSession` deletion and `uploadRawVideo` runs `videoDoc.save()` after `completed = true` without try/catch. Extract one shared atomic purge helper from `deleteVideo` and invoke it before deleting DB records.
  **Break-risk: Medium** — reordering DB vs MinIO/Redis deletion changes partial-failure error handling under retries.
  > ⚠️ Static analysis only — validate at runtime. Apply the fix and run it (build + deploy + exercise the real path) before trusting it; removal findings can be wrong.

- `C4` **Dead refund_failed status predicate and missing READY guard diverge across routes**
  `backend/src/middleware/requireEntitlement.js:13`: Checks `Payment` `status: { $in: ['paid', 'refund_failed'] }` (`refund_failed` is never written anywhere in `backend/src`) and omits `status: 'READY'`, unlike `CourseService.hasAnyPaidCourse`/`listUserCourses` (`status: 'paid'`) and `getCourseVideos` (`status: 'READY', active: true`). Unify on one constant and enforce `status: 'READY'` before serving playback tokens, manifests, or AES keys.
  **Break-risk: Medium** — an external webhook or legacy DB record using `refund_failed`, or a re-uploading video intentionally kept playable, would start receiving 403/404.
  > ⚠️ Static analysis only — validate at runtime. Apply the fix and run it (build + deploy + exercise the real path) before trusting it; removal findings can be wrong.

- `backend/src/config/minio.js`, `backend/src/controllers/courseController.js`, `backend/src/models/LMS/Video.js`: **Clean** (of standalone Pass 1 security debt; minor stale comments belong to `/ponytail`).

---

### Pass 2 · Dependencies

- `D1` **Exact-pinned mongoose 8.18.0 exposes prototype pollution via unvalidated admin updates**
  - **Verdict:** Upgrade and keep immutably pinned (`>=8.24.7` or `9.13.2` after testing)
  - **Upstream:** https://www.npmjs.com/package/mongoose/v/8.18.0 (`backend/package.json:29`)
  - **Maintainer:** Organization / ecosystem lead (Valeri Karpov `vkarpov15`, Automattic & MongoDB contributors)
  - **Freshness:** Latest `9.13.2` published Nov/Dec 2026 (`8.18.0` downgraded from `8.24.9` in commit `8169ed8`)
  - **Security posture:** Active GitHub advisories & patch cadence (`CVE-2026-73562` fixed in `8.24.1`; `CVE-2026-125118` fixed in `8.24.7`)
  - **OpenSSF Scorecard:** ~6.4 / 10 historically reported for `Automattic/mongoose`
  - **Action:** Bump `mongoose` exact pin to `>=8.24.7` (or validate upgrade to `9.13.2`) and validate `POST`/`PATCH /api/admin/resources/:resource` bodies with per-resource Zod schemas
  - **Break-risk:** Medium — Mongoose minor/major bump may affect custom middleware or strict update semantics.
  > ⚠️ Static analysis only — validate at runtime. Apply the fix and run it (build + deploy + exercise the real path) before trusting it; removal findings can be wrong.

- `D2` **Dev-only swagger-ui-express in prod dependencies runs Scarf install telemetry in Docker**
  - **Verdict:** Remove from prod `dependencies` (move to `devDependencies` or delete)
  - **Upstream:** https://www.npmjs.com/package/swagger-ui-express/v/5.0.1 (`backend/package.json:33`)
  - **Maintainer:** Individual lead maintainer (`scottganyo` / contributors)
  - **Freshness:** Last release `5.0.1` mid-2024 (~2 years old; flagged low-cadence)
  - **Security posture:** No dedicated independent `SECURITY.md` (relies on upstream `swagger-api/swagger-ui`); bundles `swagger-ui-dist@5.35.0` -> `@scarf/scarf@1.4.0` (`hasInstallScript: true`) which runs during `npm ci --omit=dev`
  - **Action:** Move `swagger-ui-express` to `devDependencies`, delete the un-SRI `unpkg.com` fallback in `swagger.js`, and set `SCARF_ANALYTICS=false DO_NOT_TRACK=1` in `backend/Dockerfile`
  - **Break-risk:** Medium — staging environments running `NODE_ENV !== 'production'` with `--omit=dev` would lose `/api-docs` if they expected it there.
  > ⚠️ Static analysis only — validate at runtime. Apply the fix and run it (build + deploy + exercise the real path) before trusting it; removal findings can be wrong.

- `D3` **Remaining pinned runtime dependencies are org-maintained with minor patch lag**
  - **Verdict:** Keep with immutable exact lockfile pins
  - **Upstream:** https://www.npmjs.com/package/express-rate-limit/v/8.7.0 (plus `bullmq@6.3.19`, `minio@8.0.7`, `jsonwebtoken@9.0.3`, `busboy@1.6.0`, `argon2@0.45.1`, `helmet@8.1.0`, `zod@4.6.5`, `ioredis@6.0.0`, `razorpay@2.9.6`, `@sentry/node@11.12.0`)
  - **Maintainer:** Active organizations and established OSS leads (Taskforce.sh, MinIO, Auth0/Okta, Sentry, Razorpay, `colinhacks`, `helmetjs`, `express-rate-limit`, `ranisalt`, `mscdex`, `redis`)
  - **Freshness:** Active 2026 updates (`express-rate-limit` `8.7.5`, `bullmq` `6.7.12`); `busboy@1.6.0` is maintenance-stable and cleanly off legacy `dicer`
  - **Security posture:** GitHub Security Advisories / `security@sentry.io` / Trusted Publishing workflows; zero immediate replacement triggers
  - **Action:** Retain exact lockfile pins and fold routine patch bumps (`bullmq`, `express-rate-limit`, `helmet`, `zod`, `@sentry/node`, `argon2`, `ioredis`, `razorpay`) into normal maintenance
  - **Break-risk:** Low

---

### Pass 3 · Security findings

| # | Class | Rating | Stage | Location | Finding | Fix | Break-risk |
|---|---|---|---|---|---|---|---|
| S1 | Vulnerability | Severity: High (CVSS-B 7.6) | 1 · Trust | `backend/src/config/env.js:8` | `[auth]` `STREAM_TOKEN_SECRET` unset so 30m `st` tokens sign with `JWT_SECRET` without `jti`/`typ` checks and act as unrevocable full API Bearer tokens | Require isolated `STREAM_TOKEN_SECRET`; reject `typ==='hls'` and `jti`-less JWTs in `authenticate` | Medium |
| S2 | Vulnerability | Severity: High (CVSS-B 7.1) | 1 · Trust | `backend/src/services/auth.service.js:242` | `[auth]` `logout` and theft containment retain `PlaybackSession`s, which authenticate `/playback-token` to self-renew and clone unboundedly | Forbid `PlaybackSession` UUIDs on `/playback-token`, purge on logout, bind `sessionId`, cap concurrent sessions | Medium |
| S3 | Hardening | Efficacy: High | 1 · Trust | `.env:8` | `[auth · CWE-1188]` `.env` sets `NODE_ENV=development` and `LOAD_TEST_MODE=true` overriding Dockerfile production mode, disabling all rate limiters | Set `NODE_ENV=production` & unset `LOAD_TEST_MODE`; fail startup in `assertProductionEnv` if enabled | Medium |
| S4 | Hardening | Efficacy: Medium | 1 · Trust | `backend/src/controllers/videoController.js:51` | `[auth · CWE-613]` `verifyStreamToken` skips ban/lock/refund/logout/active DB checks for 30m and caches private `.ts` chunks as `public, immutable` | Shorten `st` TTL, validate live revocation/session state, send `Cache-Control: private, no-store` | Medium |
| S5 | Vulnerability | Severity: High (CVSS-B 7.1) | 2 · Authz | `backend/src/middleware/auth.js:57` | `[rbac]` Un-decoded `req.originalUrl` regex returns `null` when `:videoId` contains `%xx` while Express 5 decodes `req.params.videoId`, bypassing per-video binding | Match decoded lowercase `req.params.videoId` and fail closed on malformed IDs | Low |
| S6 | Vulnerability | Severity: Medium (CVSS-B 5.3) | 2 · Authz | `backend/src/services/video.service.js:83` | `[auth]` `GET /manifest.m3u8` and `GET /key` work directly with login JWTs without `PlaybackSession` or `WatchLog` increment, and `durationSeconds=0` fails open | Require metered `PlaybackSession` for manifest/key delivery; fail closed when `durationSeconds <= 0` | Medium |
| S7 | Vulnerability | Severity: Medium (CVSS-B 5.3) | 2 · Authz | `backend/src/routes/videos.js:24` | `[inject]` `POST /watch-event` omits `watchEventSchema` and `sanitizeFilter`, permitting `$ne` token matching, `Infinity` writes, consumed race, and 500 TypeError | Mount `validate(watchEventSchema)`, set `sanitizeFilter: true`, cap `started` seconds, use atomic `findOneAndUpdate` | Medium |
| S8 | Vulnerability | Severity: Medium (CVSS-B 5.3) | 2 · Authz | `backend/src/services/video.service.js:127` | `[auth]` `reportWatchEvent` omits `expiresAt > new Date()`, expires flagged sessions softly until TTL lag, and skips entitlement/lock checks | Filter `expiresAt > new Date()`, delete terminated sessions immediately, enforce lock and entitlement | Low |
| S9 | Hardening | Efficacy: Medium | 2 · Authz | `backend/src/middleware/rateLimiter.js:11` | `[isolate · CWE-770]` Rate limiters use volatile `MemoryStore`, count 6s HLS segment traffic in 1200 req/15m IP cap, and collapse two-hop proxy IPs (`trust proxy: 1`) | Switch to Redis store, exempt/separate HLS routes, align `trust proxy` hop count | Medium |
| S10 | Hardening | Efficacy: Low | 2 · Authz | `backend/src/services/video.service.js:89` | `[auth · CWE-942]` `getVideoKey` anti-leech and `app.js` CORS skip empty `Origin`/`Referer` and permit `startsWith` and substring `localhost`/`pinggy`/`trycloudflare` | Parse exact `URL.origin` against production allowlist; gate dev/tunnel hosts by `NODE_ENV !== 'production'` | Medium |
| S11 | Hardening | Efficacy: Low | 2 · Authz | `backend/src/middleware/requireEntitlement.js:29` | `[isolate · CWE-362]` Entitlement, manifest, and key handlers ignore `status==='READY'` while re-uploads overwrite shared MinIO prefixes | Require `status === 'READY'` across playback/key endpoints and version `hlsDirectory` per transcode | Medium |
| S12 | Vulnerability (CVE) | Severity: High (CVSS-B 7.0) | 3 · Exec | `backend/src/services/admin.service.js:116` | `[dep · CVE-2026-73562]` Unvalidated `PATCH /resources/:resource/:id` passes raw `req.body` into `$set` on `mongoose@8.18.0`, polluting `Object.prototype.$fullPath` via `__proto__.*` | Upgrade `mongoose` to `>=8.24.7` and validate admin resource updates with Zod schemas | Medium |
| S13 | Vulnerability | Severity: High (CVSS-B 7.0) | 3 · Exec | `backend/src/services/transcode.service.js:195` | `[isolate]` Unawaited async `onProgress` in FFmpeg stderr crashes `lms_worker` via `UnhandledPromiseRejection` on deletion, leaves FFmpeg unkilled, and misses >80% deletes | Wire `AbortController` + `proc.kill('SIGKILL')`, poll deletion on a fixed timer, re-check DB before MinIO upload | Medium |
| S14 | Vulnerability | Severity: High (CVSS-B 7.0) | 3 · Exec | `backend/src/services/course.service.js:54` | `[isolate]` `deleteCourse`/`deleteCategory` omit BullMQ/`/tmp/uploads`/`WatchLog`/`PlaybackSession` purge and race with `busboy.finish()`, crashing and leaking 5 GB files | Share atomic cleanup helper in `CourseService` before DB deletes; wrap `busboy` completion in try/catch cleanup | Medium |
| S15 | Hardening | Efficacy: Low | 3 · Exec | `backend/Dockerfile:23` | `[dep · CWE-829]` Production image build executes `@scarf/scarf` telemetry, copies dev scripts (`COPY . .`), and `swagger.js` keeps un-SRI CDN fallback | Move `swagger-ui-express` to `devDependencies`, drop un-SRI fallback, exclude `src/scripts`, disable Scarf telemetry | Medium |
| S16 | Vulnerability | Severity: High (CVSS-B 7.1) | 4 · Data | `next/src/components/courses/video-preview-dialog.tsx:73` | `[expose]` Admin JWTs (`?token=`, also breaking Safari `/key` `UUID_REGEX`), `st`, and UUIDs travel in query URLs logged verbatim by `pinoHttp`/`errorHandler`/Dozzle | Drop `?token=` JWT param, reject query JWTs in `authenticate`, redact `token`/`st`/`tk` in logger/Sentry | Medium |

```
Vectors:
  S1   CVSS-B 7.6  CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N
  S2   CVSS-B 7.1  CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:L/VA:N/SC:N/SI:N/SA:N
  S5   CVSS-B 7.1  CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:L/VA:N/SC:N/SI:N/SA:N
  S6   CVSS-B 5.3  CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:L/VI:L/VA:N/SC:N/SI:N/SA:N
  S7   CVSS-B 5.3  CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:N/VI:L/VA:L/SC:N/SI:N/SA:N
  S8   CVSS-B 5.3  CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:N/VI:L/VA:N/SC:N/SI:N/SA:N
  S12  CVSS-B 7.0  CVSS:4.0/AV:N/AC:L/AT:N/PR:H/UI:N/VC:N/VI:H/VA:H/SC:N/SI:N/SA:N
  S13  CVSS-B 7.0  CVSS:4.0/AV:N/AC:L/AT:N/PR:H/UI:N/VC:N/VI:L/VA:H/SC:N/SI:N/SA:N
  S14  CVSS-B 7.0  CVSS:4.0/AV:N/AC:L/AT:N/PR:H/UI:N/VC:N/VI:L/VA:H/SC:N/SI:N/SA:N
  S16  CVSS-B 7.1  CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N
```

`kill-chain: 3 paths found.`
- Path 1 (`S16 -> S1`): Unredacted logs / browser URLs expose `?st=` (including admin preview sessions), which shares `JWT_SECRET` and lacks `jti`, yielding 30-minute unrevocable full-API access.
- Path 2 (`S16 -> S2 -> S5`): Leaked or owned `PlaybackSession` UUIDs survive `logout` / theft containment, self-renew via `/playback-token`, and cross to other owned videos via `%xx`-encoded `:videoId`.
- Path 3 (`S3 -> S6 + S7`): `.env` `LOAD_TEST_MODE=true` disables all IP rate limits while `manifest`/`key` omit `PlaybackSession` metering and `watch-event` omits schema validation.

**Blast radius.** `S1`, `S2`, and `S16` together turn HLS query credentials into durable or privileged sessions (`S1` breaks token domain separation across logout and single-device enforcement, especially if an admin previews a video). `S5`, `S6`, `S7`, and `S8` weaken paid video quota and per-video session guarantees for already-entitled accounts, while unentitled access to course keys and manifests stays blocked by `requireVideoEntitlement` and `Video` AES-128 encryption (documented perimeter: `.ts` ciphertext alone cannot be decrypted without `/key`). `S12`, `S13`, and `S14` require authenticated admin credentials (`PR:H`) and remain contained inside admin/worker boundaries (`auth.js` does not accept cookies, eliminating ambient browser CSRF on JSON/header routes). Notice all scores above are CVSS-B base values assuming repository `.env` defaults without out-of-band production secret or reverse-proxy overrides.

**If I were you.** I'd start with **`S1`**, **`S2`**, and **`S16`** — isolating `STREAM_TOKEN_SECRET`, requiring `jti` + rejecting `typ === 'hls'` in `authenticate`, forbidding `PlaybackSession` self-renewal, and stopping query-string `?token=`/`?st=` exposure immediately eliminates both token-confusion admin/session takeover and the session-chaining loop (`S5` becomes moot once `/playback-token` rejects `PlaybackSession` UUIDs and compares decoded `req.params.videoId`). Next, wire `validate(watchEventSchema)` and `NODE_ENV=production` / `LOAD_TEST_MODE` guards (`S7`, `S3`) before shipping to production, then address worker cleanup (`S13`, `S14`) and `mongoose >=8.24.7` (`S12`).

> 16 open findings (10 vulnerability, 6 hardening), 14 security findings plus `C1`–`C4` and `D1`–`D2` with Medium break risk that need runtime verification. Want me to run `/ponytail-sec-triage` on them? `all`, pick by number (e.g. `S1`), or `no`.
>
> ⚠️ **Do NOT commit `.ponytail-sec/audit-20261207-085614-45c1/` publicly** while open `vulnerability` findings remain unpatched in active code.

---

> ⚠️ Static analysis only — validate Medium/High break-risk changes at runtime (build + deploy + exercise the real path) before trusting them in production.
