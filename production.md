# ⏳ Pending for Production (VPS Deployment)

VPS par deploy karte waqt sirf ye cheezein update aur run karni hain:

---

### 1. Production `.env` me Secrets Update karna:

- [ ] **`ADMIN_PASSWORD`** ➡️ `Admin@12345` ko badal kar apna strong production password rakhein.
- [ ] **`RAZORPAY_KEY_ID`** ➡️ Test key (`rzp_test_...`) ko badal kar apni live key (`rzp_live_...`) daalein.
- [ ] **`RAZORPAY_KEY_SECRET`** ➡️ Razorpay live secret key paste karein.
- [ ] **`RAZORPAY_WEBHOOK_SECRET`** ➡️ Strong random string banayein aur use Razorpay dashboard me bhi enter karein.
- [ ] **`MINIO_ROOT_PASSWORD` / `MINIO_SECRET_KEY`** ➡️ `devpassword@$123` ko badal kar random 32-character secret banayein.
- [ ] **`NODE_ENV`** ➡️ `development` se badal kar `production` karein.
- [ ] **`APP_DOMAIN` / `CLIENT_URL`** ➡️ `localhost` se badal kar apna real domain (jaise `https://macreation.in`) karein.

---

### 2. VPS par First-Time Commands:

VPS par container start karne ke baad ye 2 commands terminal me chalani hain:

```bash
# 1. Database me Plans aur Categories seed karne ke liye:
docker compose exec backend npm run seed

# 2. Database me high-speed indexes lagane ke liye:
docker compose exec backend npm run db:indexes
```

---

### 3. Development Tunnels (`pinggy` / `trycloudflare`) Restrict karna:

Mobile app / Flutter testing ke baad, production me tunnels ko restrict karna:

- [ ] **Point 1: [backend/src/services/video.service.js](file:///c:/Users/Asus/Downloads/MA-Creation(update26)/backend/src/services/video.service.js#L95-L98) (Line 95-98)**  
  DRM Key delivery me `origin.includes('pinggy')` aur `origin.includes('trycloudflare')` ko production me disable karein taaki sirf official domain (`env.clientUrl`) par hi key deliver ho.

- [ ] **Point 2: [backend/src/app.js](file:///c:/Users/Asus/Downloads/MA-Creation(update26)/backend/src/app.js#L59) (Line 59)**  
  CORS origin allowlist me se `pinggy` aur `trycloudflare` ko production me block karein taaki bahar se koi unauthorized domain API access na kar sake.

---

### 4. MinIO Web Console Security (Caddy HTTPS Reverse Proxy):

- [ ] **MinIO Ports Host Binding:** `docker-compose.yml` me MinIO ke raw ports (`9000:9000`, `9001:9001`) ko public IP par expose na karein.
- [ ] **Caddy Subdomain (Enterprise Pattern):** `Caddyfile` ke zariye MinIO Web Console ko secure HTTPS subdomain se chalayein (e.g. `storage.macreation.in { reverse_proxy minio:9001 }`), taaki dashboard SSL encrypted rahe aur sirf MinIO ID/Password se login ho.


Backend me cloudflare / pinggy ke alawa aur kya remove / check karna hai production se pehle?

Maine poora backend/src/ scan kiya — exact checklist niche hai:

A. Code / Env Bypass jo Production me Danger hai:
LOAD_TEST_MODE in rateLimiter.js#L3-L4:
process.env.LOAD_TEST_MODE === 'true' production me bhi Global DDoS, Auth (Brute-force), aur Refund rate limiters ko bypass kar deta hai!
Action: Production .env me LOAD_TEST_MODE kabhi 'true' mat rakhna (ya load-test finish hone ke baad rateLimiter.js se hata dein).
Weak Default Admin Password in env.js#L17-L18:
adminPassword: process.env.ADMIN_PASSWORD || "Admin@12345" hardcoded fallback hai.
Action: Production .env me strong ADMIN_PASSWORD / ADMIN_EMAIL set karein (ya prod ke liye default password fallback hata dein).
CORS & Anti-Leech localhost / pinggy / trycloudflare (app.js#L46-L52 & video.service.js#L126-L133):
Isko Point 5 me central NODE_ENV !== 'production' gate + exact ALLOWED_ORIGINS se fix karenge.
B. Production .env me Replace karne wale Localhost Defaults:
env.js#L5: CLIENT_URL (http://localhost:5173 fallback) → production domain + ALLOWED_ORIGINS.
redis.js#L3: REDIS_HOST (127.0.0.1 fallback; note env.js production me REDIS_HOST require karta hai, Docker me redis rakhna hoga).
env.js#L21 & minio.js#L7: MINIO_ENDPOINT (127.0.0.1 fallback) → Docker service minio ya real endpoint.
C. Sirf Dev / Testing Files (Production DB par mat chalana):
seed-load-test-data.js: Bulk dummy students (student_*@loadtest.macreation.in) banata hai — prod DB par run na karein.
docs/openapi.json#L10: "http://localhost:5000/api" likha hai, lekin app.js#L104 par /api-docs already NODE_ENV !== "production" me band rehta hai, toh prod par leak nahi hoga.
D. Jo Comment Padhkar Delete NAHI Karna (Production-Safe Already):
app.js#L37-L44: helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } }) — cross-origin HLS video/PDF aur REST API ke liye production me bhi zaroori hai.
error.js#L82-L90: isProd pehle se stack trace aur internal 500 messages production me hide karta hai.







Dead Duplicate Doc File (openapi.json vs swagger.js)
Maine check kiya: routes/swagger.js#L2 sirf config/swagger.js serve karta hai — backend/src/docs/openapi.json kahin runtime par use hi nahi hota. Senior dev sirf 1 spec file maintain karta hai.


Prod Secret Hygiene Note: .gitignore .env files ko ignore karta hai, lekin live VPS deploy se pehle .env & backend/.env ke sabhi dev/test passwords/secrets aur default ADMIN_PASSWORD (env.js L18) rotate karna zaroori hai.


3. S1 — CORS & Anti-Leech startsWith / .includes Bypass (app.js L51-L61, video.service.js L189-L203) (Point 5)
Issue (Asaan Bhasha Me): Abhi do jagah origin check aise likha hai: origin.startsWith(env.clientUrl) || origin.includes('localhost') || origin.includes('pinggy') || origin.includes('trycloudflare') (saath me credentials: true).
Real-Life Attack Example (Why Hackers Love This):
Prefix Bypass (startsWith): Maan lo production me CLIENT_URL=https://macreation.in hai. Koi attacker https://macreation.in.evil.com domain kharid le toh "https://macreation.in.evil.com".startsWith("https://macreation.in") TRUE ho jata hai!
Substring Bypass (includes): Koi attacker https://pinggy-free.evil.com ya apna khud ka Cloudflare Quick Tunnel (https://hacker-app.trycloudflare.com) bana kar aapke logged-in admin/student ko link bheje -> unke browser se API cookies (credentials: true) aur AES /key fetch kar sakta hai!
Solution (Deploy Step / Point 5 me Lagayenge):
.env me exact comma-separated allowlist banayein: ALLOWED_ORIGINS=https://yourdomain.com,https://admin.yourdomain.com
Ek shared helper me new URL(origin).origin nikal kar exact Set.has(exactOrigin) check karein (startsWith aur includes poori tarah khatam!).
localhost / pinggy / trycloudflare sirf tab allow hon jab process.env.NODE_ENV !== "production" ho — live production me zero tunnels allowed!















<!-- 


# {$APP_DOMAIN:yourdomain.com} {
:80 {
     reverse_proxy backend:5000
    # @api path /api/*
    # handle @api {
    #     reverse_proxy backend:5000
    # }
    # handle {
    #     reverse_proxy frontend:80
    # }
}

# {$CDN_DOMAIN:cdn.yourdomain.com} {
#     reverse_proxy minio:9000
#     request_body {
#         max_size 0
#     }
# } -->
