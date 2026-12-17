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
