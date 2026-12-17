# Resto Bar POS — GitHub / Vercel / Cloudflare Deployment

Static site. Walang build step, walang server code. `index.html` ang entry point.

## Files

- `index.html` — full HTML document (ctype/charset/viewport), loads `styles.css`, `vendor/*.js`, `app.js`
- `styles.css` — all styling + print CSS (identical to generator `src/styles.css`)
- `app.js` — all POS logic (identical to generator `src/app.js`; incl. 9 seed products + `SEED_VERSION=4` merge)
- `logo.png`, `scan-camera.png`, `scan-device.png` — images (root paths, no `src/` prefix)
- `og-image.jpg` (1200×630, desktop share preview), `og-image-square.jpg` (1200×1200, mobile share preview)
- `vendor/qrcode.min.js` (qrcodejs 1.0.0), `vendor/JsBarcode.all.min.js` (JsBarcode 3.8.0), `vendor/html5-qrcode.min.js` (2.3.8)
- `resto-bar-pos-standalone.html` — optional single-file version (everything inlined). Pwede ring ito ang i-rename to `index.html` kung gusto ng solong file.

## Notes

- **Storage:** data (products/sales/settings) nasa browser `localStorage` (`fm_*_v1` keys) per domain — walang database. Sa Vercel/Cloudflare domain, bagong imbakan iyon; gamitin ang Settings > Backup data (JSON) para mag-transfer ng data mula sa Perchance/phone.
- **Catalogue:** ang deployed build ay nagsisimula sa **EMPTY catalogue** — walang kasamang demo products/photos. Ang user/deployer mismo ang maglalagay ng products niya sa Inventory > Add product (o Import CSV), at ilalagay ang store name sa Settings. May "Add your first product" prompt sa Checkout pag wala pang products.
- **kv-plugin:** hindi available sa labas ng Perchance; app falls back to localStorage-only automatically. Walang babaguhin.
- **Camera scanner:** kailangan ng HTTPS (Vercel/Cloudflare default HTTPS — OK). Sa `http://localhost` gumagana rin for testing.
- **Offline:** vendored libs, walang CDN sa `index.html` load path. Pagkatapos ma-load once, gumagana offline (browser cache) except camera permission.
- Default view = desktop layout (auto fit-zoom sa phone). `?view=mobile` / `?view=desktop` gumagana pa rin.

## Share preview (OG metadata)
Sa `<head>` ng `index.html` may `og:` + `twitter:` tags (title/description/image) para pag ni-share ang live link sa Messenger/Facebook/Viber, lalabas ang Dansoft POS artwork bilang preview. Dalawang image variants: `og-image.jpg` (1200×630, desktop/large) una sa listahan, `og-image-square.jpg` (1200×1200, mobile) pangalawa — ibang platforms ay pipili ng pinakaangkop. **Mahalaga:** ang `og:url` at `og:image` ay ABSOLUTE URLs na naka-point sa `https://dnsft-pos-system.vercel.app/` — kung magpapalit ng domain, i-update ang mga ito sa `<head>` ng `index.html` (at ng generator build script), o hindi magre-refresh ang preview. Crawler cache: after deploy, puwedeng lumang preview ang makita nang ilang oras/araw; i-force re-scrape sa Facebook Sharing Debugger ("Scrape Again") o magdagdag ng `?v=...` sa shared link.

## Backend: accounts + cloud photo storage (Cloudflare Pages Functions, optional)
Ang POS ay may **👤 Login** button sa header. Register/Login gamit ang email+password o **Google**, at pag naka-login, nagsi-sync ang products/sales/settings sa cloud (KV, tig-isang copy bawat user) at ang bagong product photos ay ina-upload sa **R2** bucket `product-images` (folder ng user) at nise-serve pabalik via `/api/img?key=...`. Backend code ay nasa `functions/api/*` sa repo — walang build step at **walang secret key sa browser** (ang `AUTH_SECRET` ay nasa Cloudflare environment variables lang). Kung walang naka-configure na backend, tuloy lang ang POS nang local/offline gaya dati.

**Pilot limit: 20 accounts lang ang makakapag-register** — sine-check ito ng server sa bawat registration (email at Google pareho).

### Setup sa Cloudflare (one-time, ~10 min)
1. Sa Cloudflare dashboard: **Workers & Pages → Create → Connect to Git** → piliin ang GitHub repo na `dnsft-pos-system`. Framework preset: **None**, Build command: (empty), Build output directory: `/` (root). (Ang `functions/` folder sa repo ay automatic na ma-deploy bilang Pages Functions; ang Vercel deployment ay puwede ring manatili, pero ang `/api/*` backend ay gumagana lang sa Cloudflare Pages URL.)
2. **KV storage:** Workers & Pages → KV → Create a namespace (hal. `dansoft-pos-kv`). Tapos sa Pages project: **Settings → Functions → KV namespace bindings** → idagdag: Variable name = `POS_KV`, KV namespace = ang ginawa mo.
3. **R2 storage:** Workers & Pages → R2 → Create bucket, pangalanan ng `product-images` (hindi kailangang i-enable ang public access — ang images ay nise-serve ng function). Sa Pages project: **Settings → Functions → R2 bucket bindings** → Variable name = `POS_IMAGES`, bucket = `product-images`.
4. **Environment variables** (Pages project → Settings → Environment variables, Production): `AUTH_SECRET` = mahabang random string na ikaw lang ang nakakaalam (hal. 32+ characters). Ito ang ginagamit pang-hash ng passwords at pag-sign ng session tokens — huwag ilagay kahit saan sa code/browser. Pagkatapos magdagdag, kailangan ng bagong deployment para ma-apply.
5. **Google sign-in (optional):** sa Google Cloud Console gumawa ng OAuth 2.0 Web client na may Authorized redirect URI na `https://dnsft-pos-system.pages.dev/api/auth/google/callback` (palitan ng iyong Pages URL kung iba ang project name/domain). Ilagay ang Client ID/Secret bilang environment variables `GOOGLE_CLIENT_ID` at `GOOGLE_CLIENT_SECRET` sa Pages project.
6. Pagkatapos ng deploy, buksan ang Pages URL (`https://dnsft-pos-system.pages.dev` kung iyon ang project name), pindutin ang 👤 Login at mag-register. Pag naka-login, pindutin ang **“🖼 Upload local photos”** para i-migrate ang dati nang local na product photos sa R2.
7. Kung ang frontend ay mananatili sa Vercel pero ang backend ay nasa Cloudflare Pages: sa POS 👤 modal → “Backend configuration”, ilagay ang Pages address sa **Backend API URL** (hal. `https://dnsft-pos-system.pages.dev`) sa bawat device — o ibigay kay assistant para i-bake bilang `BAKED_API_BASE` sa `app.js` sa susunod na ZIP. (CORS ay naka-allow sa backend.)

Palakihin ang pilot limit balang araw: baguhin ang `USER_LIMIT` sa `functions/_lib.js` (default 20) at i-push.

Sharing preview note: ang `og:image`/`og:url` sa `<head>` ay naka-point sa `https://dnsft-pos-system.vercel.app/` — kung ang Cloudflare Pages URL ang magiging shared link, palitan ang domain doon sa `<head>` ng `index.html` (at ng susunod na build) sa iyong `.pages.dev` address.

**API endpoints** (lahat nasa `functions/api/`): `GET /api/health` (status + user count), `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/google` + `GET /api/auth/google/callback`, `GET|PUT /api/data` (per-user POS JSON sa KV), `POST /api/upload` (photo → R2), `GET /api/img?key=...` (serve photo mula R2).

### Recommended split deployment: Vercel frontend + Cloudflare backend
Oo, puwede — at ito ang naka-configure sa v1.4.1: ang **Vercel** ang nagho-host ng frontend (ang shared live link ay `https://dnsft-pos-system.vercel.app/`), at ang **Cloudflare Pages** naman ang backend API (mula sa **parehong GitHub repo** — sabay silang mag-a-auto-deploy sa bawat push).
- Ang Cloudflare Pages project ay dapat ngalanang **`dnsft-pos-system`** para ang backend origin ay `https://dnsft-pos-system.pages.dev` — ito na ang naka-bake sa app (`BAKED_API_BASE` sa `app.js`), kaya ang Vercel frontend ay automatic nang tatawag sa Cloudflare backend. Kung iba ang ipapangalan mo sa Pages project, ibigay ang tunay na `.pages.dev` address kay assistant para i-rebake, o ilagay ito sa POS 👤 → Backend API URL sa bawat device.
- Ang `.vercelignore` sa repo root ay nag-e-exclude ng `functions/` sa Vercel deployment — frontend-only ang Vercel, at hindi naka-expose ang backend source files bilang static assets.
- Ang Google OAuth redirect URI ay nasa Cloudflare domain pa rin: `https://dnsft-pos-system.pages.dev/api/auth/google/callback`; pagkatapos mag-login sa Google, ibabalik ng backend ang user sa Vercel site (ang frontend origin ay ipinapasa sa `?origin=` ng login link).
- Ang OG/share tags ay naka-point sa Vercel URL (ang sine-share na link), at ang `og-image.jpg` files ay nasa repo root kaya nase-serve ng Vercel frontend deployment.

## Option A — GitHub, tapos Vercel (recommended)

1. Sa GitHub: Create new repository (e.g. `resto-bar-pos`), Public o Private.
2. Upload files: `Add file > Upload files` — i-drag ang lahat ng files/folder sa zip na ito (panatilihin ang `vendor/` folder). O locally: unzip, `git init`, commit, push.
3. Sa vercel.com: Add New > Project > Import Git Repository > piliin ang repo.
4. Framework Preset: **Other**. Build Command: **(empty/disable)**. Output Directory: **./** (root).
5. Deploy. Live URL: `https://<repo>.vercel.app`

## Option B — Cloudflare Pages (direct upload, walang GitHub)

1. Cloudflare Dashboard > Workers & Pages > Create > Pages > Upload assets.
2. Pangalanan ang project (e.g. `resto-bar-pos`), i-upload ang zip folder contents.
3. Build settings: Framework preset **None**, Build command **(empty)**, Build output directory **`./`** (o `/`).
4. Deploy. Live URL: `https://<project>.pages.dev`

## Option C — Cloudflare Pages via GitHub

Create Pages project > Connect to Git > piliin ang repo > Framework preset **None**, build command empty, output `./` > Deploy.

## After deploy

- Buksan ang live URL, i-check: 9 products, mag-add sa cart, Charge > Cash, umabot sa success/receipt.
- I-test ang Barcode Device Scanner (USB) at Camera Scanner (HTTPS required).
- Mag-Backup sa lumang Perchance version (Settings > Backup data), tapos Restore sa bagong domain kung gusto mong dalhin ang data.
- Press **Save** sa Perchance editor kung may babaguhin pa sa generator side.
