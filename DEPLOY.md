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
Tandaan: ang Worker deployment mula Git ay **static-assets lang by default** (sa build log, “Total Upload: 0.33 KiB” at walang script) — hindi nito pinapatakbo ang `/api/*` hangga’t walang worker script. Simula v1.4.2, ang repo ay may `worker.js` (entry point na nagra-route ng `/api/*` sa handlers sa `functions/api/*`) at `wrangler.jsonc` (R2 binding `POS_IMAGES`, assets `.`), kaya ang `npx wrangler deploy` ng Workers Builds ay automatic nang mag-deploy ng backend + site sa bawat push.

1. **R2 bucket muna bago mag-push:** Cloudflare dashboard → Storage & Databases → R2 → Create bucket → pangalanan ng `product-images`. (Ito ang storage ng accounts/data/photos via adapter sa `functions/_lib.js`; hindi na kailangan ng KV para sa Worker deployment.)
2. I-push ang v1.4.2 (MGit → commit → push). Ang Workers Builds ng existing Worker (`dnsft-pos-system`) ay magra-run ng `npx wrangler deploy` gamit ang `wrangler.jsonc` sa repo — dapat makita sa log ang script upload (hindi na 0.33 KiB lang) sa `https://dnsft-pos-system.dansoftware.workers.dev`.
3. **Secrets sa Worker:** Worker → Settings → Variables and Secrets → idagdag ang `AUTH_SECRET` (secret, mahabang random string na ikaw lang ang nakakaalam; ginagamit pang-hash ng passwords at pag-sign ng session tokens — huwag ilagay kahit saan sa code/browser). Pagkatapos magdagdag, mag-redeploy (bagong commit o Deploy button).
4. **Google sign-in (optional):** sa Google Cloud Console gumawa ng OAuth 2.0 Web client na may Authorized redirect URI na `https://dnsft-pos-system.dansoftware.workers.dev/api/auth/google/callback`; sa Worker variables/secrets idagdag ang `GOOGLE_CLIENT_ID` (variable) at `GOOGLE_CLIENT_SECRET` (secret).
5. Buksan ang **Vercel link** (ang frontend ay naka-bake na sa workers.dev API origin) → 👤 Register ng test account → “🖼 Upload local photos” para i-migrate ang dati nang local na product photos sa R2.
6. **Alternatibo (Pages):** puwede ring gumawa ng classic Pages project mula sa repo — automatic ang `functions/` doon; i-bind ang KV bilang `POS_KV` at R2 bilang `POS_IMAGES` sa dashboard (mas pinipili ng storage adapter ang KV kung naka-bind). Kung Pages ang gagamitin at ibang subdomain ang lalabas, ibigay ang address kay assistant para i-rebake ang `BAKED_API_BASE`, o ilagay ito sa POS 👤 → Backend API URL sa bawat device.

Palakihin ang pilot limit balang araw: baguhin ang `USER_LIMIT` sa `functions/_lib.js` (default 20) at i-push.

Sharing preview note: ang `og:image`/`og:url` sa `<head>` ay naka-point sa `https://dnsft-pos-system.vercel.app/` — kung ang Cloudflare Pages URL ang magiging shared link, palitan ang domain doon sa `<head>` ng `index.html` (at ng susunod na build) sa iyong `.pages.dev` address.

**API endpoints** (lahat nasa `functions/api/`): `GET /api/health` (status + user count), `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/google` + `GET /api/auth/google/callback`, `GET|PUT /api/data` (per-user POS JSON sa KV), `POST /api/upload` (photo → R2), `GET /api/img?key=...` (serve photo mula R2).

### Recommended split deployment: Vercel frontend + Cloudflare backend
Oo, puwede — at ito ang naka-configure sa v1.4.1: ang **Vercel** ang nagho-host ng frontend (ang shared live link ay `https://dnsft-pos-system.vercel.app/`), at ang **Cloudflare Pages** naman ang backend API (mula sa **parehong GitHub repo** — sabay silang mag-a-auto-deploy sa bawat push).
- Ang Cloudflare Worker project ay dapat ngalanang **`dnsft-pos-system`** para ang backend origin ay `https://dnsft-pos-system.dansoftware.workers.dev` — ito na ang naka-bake sa app (`BAKED_API_BASE` sa `app.js`), kaya ang Vercel frontend ay automatic nang tatawag sa Cloudflare backend. Kung iba ang workers.dev subdomain ng deployment mo, ibigay ang tunay na address kay assistant para i-rebake, o ilagay ito sa POS 👤 → Backend API URL sa bawat device.
- Ang `.vercelignore` sa repo root ay nag-e-exclude ng `functions/` sa Vercel deployment — frontend-only ang Vercel, at hindi naka-expose ang backend source files bilang static assets.
- Ang Google OAuth redirect URI ay nasa Cloudflare domain pa rin: `https://dnsft-pos-system.dansoftware.workers.dev/api/auth/google/callback`; pagkatapos mag-login sa Google, ibabalik ng backend ang user sa Vercel site (ang frontend origin ay ipinapasa sa `?origin=` ng login link).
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


## v1.4.3 note (Worker build fix)
- Fixed `_lib.js` import paths in `functions/api/**` (one extra `../` broke `wrangler deploy` bundling with 8 resolve errors; the Vercel frontend was unaffected).
- Before pushing: create the R2 bucket `product-images` (dashboard -> R2) and set the Worker secret `AUTH_SECRET` (Worker -> Settings -> Variables and Secrets). The same GitHub push then deploys both Vercel (frontend) and the Cloudflare Worker (backend).


## v1.4.4 note (Google OAuth branding URLs)
- New root pages `terms.html` and `privacy.html` (sources in `src/`). After deploying, set Google Auth Platform -> Branding -> App domain: Homepage `https://dnsft-pos-system.vercel.app/`, Privacy policy `https://dnsft-pos-system.vercel.app/privacy.html`, Terms of service `https://dnsft-pos-system.vercel.app/terms.html`, then Audience -> Publish app so any Google account can sign in (no test users).


## v1.5.0 note (login required for products)
- Managing products (Add/Edit/Delete, CSV import, Reset catalogue) now requires a signed-in account; signed-out taps show a login prompt and open the account modal. Selling/checkout stays available without login. A valid session token is sufficient, so product management also works offline after signing in.

- Developer tools note (same v1.5.0 build): the Backend configuration (admin) section is hidden from regular users in the account modal. On the developer's own device, open the developer link `https://dnsft-pos-system.vercel.app/?dev=1` once (or tap the header version 5 times) to reveal it; use Hide developer tools to lock it again. The flag is per-device localStorage (`fm_dev_v1`).

- Registered-users developer list: set the Worker secret `ADMIN_EMAIL` to the owner/developer account email (the account used to log in). In the app: open `?dev=1`, open the account modal, log in as the owner, then in Backend configuration (admin) tap Refresh user list. Presence (`seen:<uid>`) updates on login, every authenticated request, and a 60s heartbeat ping to /api/auth/me while signed in; online = seen within 90 seconds.

- v1.5.1: Google sign-in button uses the official button image `signin-google.png` (root asset, user-provided, trimmed/resized 874x168). Same accGoogleBtn handler and OAuth flow; only the presentation changed.

- v1.5.2: removed the account status line from the login dialog; Backend configuration (admin) now appears ONLY when the current page URL is the developer link (?dev=1) — dev mode is never stored on the device (legacy fm_dev_v1 flag is cleared on load), and the 5-tap version gesture was removed.


## v1.6.0 note
- Products are per-account only: signed-out shows no products; the catalogue is stored per user (cloud envelope `data:<uid>` + per-account cache on device). The old shared `fm_products_v1` catalogue is claimed once by the first account that logs in on a device.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.6.0`.


## v1.6.1 note
- After logout the "+ Add your first product" button returns on both POS and Inventory empty states (Inventory previously showed plain text). Logout resets filters and re-renders grid/inventory.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.6.1`.


## v1.6.2 note
- Pilot cap: developer/owner account (ADMIN_EMAIL) is NOT counted toward the 20-user limit and is never blocked by it (functions/_lib.js countUsers + isAdminEmail; register and Google callback exempt it). 20 regular users always fit in addition to the developer account.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`, `functions/_lib.js`, `functions/api/auth/register.js`, `functions/api/auth/google/callback.js`). Commit message: `v1.6.2`.


## v1.7.0 note
- DANSOFT splash screen on load (from user-provided splash HTML): animated mascot + wordmark, orbs, tap-to-skip, auto-hide 3.2s.
- IMPORTANT: new file `splash-logo.png` (repo root) — make sure it is added/committed in MGit together with `index.html`, `app.js`, `styles.css`, `README.md` (modified). Commit message: `v1.7.0`.


## v1.7.1 note
- Adsterra ad slot below the header: paste the Adsterra banner code (container div + invoke script from Adsterra dashboard) INSIDE `<div id="adsterraTopCtn" class="adsterra-top">...</div>` in `index.html` (marked by HTML comments). While empty it is hidden (no gap). To show ads on the Perchance copy too, paste the same code in the Perchance editor's index.html at the same spot.
- No new files in this release (modified: `app.js`, `index.html`, `styles.css`, `README.md`). Commit message: `v1.7.1`.


## v1.7.2 note
- Adsterra 320x50 banner embedded in the top slot (#adsterraTopCtn below header) using the user-provided atOptions iframe code. Ad unit registered for the Vercel domain — verify the creative on https://dnsft-pos-system.vercel.app after deploy (may stay blank on other domains).
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.2`.


## v1.7.3 note
- Adsterra Social Bar script embedded at the end of index.html (before app.js), user-provided code. After deploy, verify on the Vercel URL (phone) that widgets do not cover POS buttons (cart/Charge); if they do, ask to make it desktop-only or remove.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.3`.


## v1.7.4 note
- Desktop is the default view again: one-time migration (fm_viewmode_default_v2) resets devices stuck on an old stored mobile/auto preference back to desktop. Explicit Settings/?view= choices afterwards still persist.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.4`.


## v1.7.5 note
- REMOVED the Adsterra Social Bar script: on the live Vercel site (phone) its injected widget/styles blanked the POS content (header visible, white page below). The 320x50 banner in the top slot remains and works.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.5`.


## v1.7.6 note (diagnosis build)
- BOTH Adsterra scripts removed (Social Bar in v1.7.5, banner in v1.7.6); top slot kept but hidden while empty. Live v1.7.5 still blank on owner's Android phone while identical code renders fine in Perchance preview (desktop mode + phone viewport verified) — ad loaders only fully activate on the real domain, and/or the old tab served cached/bfcache page. After pushing v1.7.6, test in a NEW Incognito tab on the Vercel URL: if it works there, re-add banner only (next version) and retest; if still blank in Incognito, suspect Android Chrome + body zoom fit for desktop mode and report back for a scaling fix.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.6`.


## v1.7.7 note
- Banner ad re-added ALONE in the top slot (320x50, same key as v1.7.2); Social Bar stays removed. v1.7.6 (no ad scripts) restored the site on the owner's phone. After pushing v1.7.7, check the Vercel URL on the phone immediately: POS visible + ad under header = banner is safe; blank page again = banner loader is the culprit on the live domain in desktop view — remove it permanently next patch.
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.7`.


## v1.7.8 note
- Adsterra banner script REMOVED permanently. A/B proof: v1.7.6 (no ad scripts) worked on owner's Android phone; v1.7.7 (banner only) blanked the content again (header visible, white page). The bauval.org/22 loader mounts overlay/styles into the page on the live domain in desktop view — incompatible with this POS layout. No Adsterra scripts ship in v1.7.8; top slot kept hidden/empty for a possible future sandboxed-iframe test (only if requested).
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.8`.


## v1.7.9 note
- Careful Adsterra retest (user-approved "subukan natin iyon ng maingat"): raw bauval loaders blanked the live page (v1.7.2/v1.7.5/v1.7.7; v1.7.6 zero-ads worked). v1.7.9 runs the 320x50 banner code ONLY inside a sandboxed srcdoc iframe in #adsterraTopCtn (sandbox="allow-scripts allow-popups allow-same-origin", srcdoc set by a tiny inline script). The loader can only affect its own iframe document. Preview-verified: nested ad iframe + creative (img/link) load inside the frame; parent POS intact; no bauval script tags in the parent document. Social Bar stays permanently out.
- LIVE TEST after deploy: open the Vercel URL on the phone. POS visible + ad under header = success (this banner format earns per CLICK). Blank white again = screenshot + report; rollback in v1.7.10 = empty the slot (remove iframe+script, keep the div).
- No new files in this release (modified: `app.js`, `index.html`, `README.md`). Commit message: `v1.7.9`.


## v1.8.0 note
- Social Bar retest, isolated like the banner (v1.7.9 sandboxed banner WORKS live - user screenshot confirmed POS + ad). The Social Bar script runs ONLY inside a sandboxed srcdoc iframe in a fixed bottom strip (#adsterraSocialCtn, 86px, z-index 45, pointer-events off on the frame until the widget injects; auto-hides after 12s if nothing loads). No bauval script tags in the parent document. Top banner unchanged. If the strip blocks POS buttons or looks broken on the phone, report it - rollback = delete the #adsterraSocialCtn block (v1.8.1).
- Preview limitation: Social Bar renders nothing on the Perchance origin (neither raw nor framed - verified), so a blank/absent strip there is expected; the live phone is the real test. Social Bar is CPM (earnings per 1000 views) - best earner of the formats, hence worth this careful retest. Never click your own ads (invalid-click risk).
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.0`.


## v1.8.1 note
- Owner test of v1.8.0: POS works, NO social bar at bottom. Diagnosis: (1) my 12s auto-hide likely killed the strip before the deliberately-delayed widget injected, or (2) the Social Bar loader refuses to run inside an iframe (it is a top-level-page format; the banner iframe format has no such restriction and works). v1.8.1 fix: strip never hides (transparent + pointer-events none while empty = harmless), detection polls 60s then enables frame touches, height 100px, sandbox adds allow-popups-to-escape-sandbox.
- User test: push v1.8.1, open the POS on the phone and WAIT ~60 seconds (scroll/tap around normally). Bar appears = success (CPM earnings). Still nothing after a minute = iframe refusal confirmed; then choose: keep banner-only (recommended, safe) OR one raw Social Bar test in the parent page with immediate rollback (risk: blank page until rollback push). Never click own ads.
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.1`.


## v1.8.2 note
- Social Bar CONFIRMED unusable: v1.8.0 (12s window) and v1.8.1 (60s window) sandboxed tests on the owner phone both showed the POS working with NO bar at the bottom. The loader refuses to serve inside an iframe (top-level format only). Owner chose to replace it with his new 468x60 banner unit (bauval.org/22 key 31d021b4...0285b).
- v1.8.2: bottom Social Bar iframe REMOVED (no bauval.org/14 anywhere in the deploy files now). Same bottom strip now holds the 468x60 banner running sandboxed like the proven top banner (v1.7.9): fixed bottom 60px, .76 scale on <=480px screens so the creative fits phones. Preview-verified: nested creative (img) loads inside BOTH banner frames; Social Bar gone; POS intact.
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.2`. Both banners earn per CLICK - never click your own ads.


## v1.8.3 note
- Owner added his 728x90 leaderboard unit (bauval.org/22 key 9d803352...85b4) as the BOTTOMMOST banner. The fixed bottom strip is now a stack: 468x60 on top, 728x90 below it (both sandboxed srcdoc iframes, one container #adsterraBottomCtn.adsterra-bottom-stack). Phone scaling: 728 frame .85 at <=760px, .5 at <=480px; 468 frame .76 at <=480px; negative margins keep the stack compact with no visual gap (verified in preview: rects contiguous, 728 bottom = viewport bottom).
- Preview-verified: all three banner frames (top 320x50, bottom 468x60, bottom 728x90) inject creatives with images; no bauval script tags in the parent document; POS intact. If the two-row bottom stack feels too tall on the phone, say so - easy to drop the 468 row and keep only the 728 (or vice versa).
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.3`. All banners per-click - never click your own ads.


## v1.8.4 note
- Owner asked: can the two bottom banners sit side by side? 468+728 = 1196px wide, so side-by-side only works on wide screens. v1.8.4: at >=1240px viewport the bottom stack becomes a row (468x60 left, 728x90 right, bottoms aligned, 8px gap); below 1240px it stays the v1.8.3 column stack with phone scaling. Preview-verified at 1280x800: f468 x38-506, f728 x514-1242, both bottoms = viewport bottom, both creatives load, POS intact.
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.4`.


## v1.8.5 note
- Owner-requested Social Bar iframe RETRY (previous sandboxed attempts v1.8.0/v1.8.1: POS fine, no bar). Changes this time: broader sandbox (allow-top-navigation-by-user-activation, allow-forms, allow-modals), taller 150px fixed bottom frame (#adsterraSocialCtn over the banner stack, z46), detection every 500ms for 90s, touches enabled only after widget injects; transparent + touch-through while empty.
- ROLLBACK (owner asked to be able to return to the last newer version): re-extract the v1.8.4 ZIP (the attachment just above this release in chat) over the repo root and push - that restores v1.8.4 exactly (top 320x50 + bottom 468/728 stack, no social code). Alternatively delete the #adsterraSocialCtn block in the next patch. POS cannot be blanked by this block (sandboxed srcdoc iframe); worst case is a useless/no-op strip once detection enables touches.
- User test: push v1.8.5, open POS on phone, wait up to ~90 seconds using the POS normally. Bar appears at bottom = success (CPM). Still nothing after 90s = loader refuses iframes definitively; rollback to v1.8.4 zip.
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.5`.


## v1.8.6 note
- Rollback executed: owner phone screenshot of v1.8.5 showed POS + top/bottom banners working but STILL no social bar (third sandboxed attempt: v1.8.0 12s, v1.8.1 60s, v1.8.5 broader-sandbox/150px/90s). Definitive conclusion: the Social Bar loader refuses to serve inside an iframe. v1.8.6 deletes the #adsterraSocialCtn block and its CSS; layout is exactly v1.8.4 (top 320x50 banner + bottom 468/728 stack, side-by-side >=1240px).
- Push v1.8.6 to make the live site match the clean v1.8.4 layout (v1.8.5 live is harmless - transparent touch-through strip - but this removes it). The only untried Social Bar path left is raw placement in the parent page, which blanked the site in v1.7.3-era tests; do NOT do it without explicit owner go-ahead knowing the rollback-push cost.
- Modified files: `app.js`, `index.html`, `styles.css`, `README.md`. No new files. Commit message: `v1.8.6`.


## v1.8.7 note
- Adsterra rules audit (owner supplied the rules; verdicts): (1) Banner code in <body>, copied exactly - PASS with nuance (code sits byte-exact inside sandboxed srcdoc iframes in body; raw paste broke the site in v1.7.x). (2) Not in a global shared layout - PARTIAL: this is a single-page app, one index.html serves checkout/inventory/reports/dashboard; cannot split pages. Mitigated by auth+modal gating below. (3) No ad scripts on authenticated routes - FIXED: controller window.setAdsEnabled loads ads ONLY when signed out (initial check fm_cloudtoken_v1; syncAccountUI re-syncs on login/logout/token-clear); frames unload (srcdoc cleared + containers hidden) when signed in. (4) Not inside checkout/payment forms - FIXED for modals: MutationObserver adds body.ads-paused whenever any .overlay.open (payment/settings/scanner/account...) exists, hiding both ad containers; ads were never inside the form DOM anyway. Bottom strip still shows on the checkout SCREEN outside the form - judgment call, say the word if you want it hidden on the checkout view too. (5) No API tokens/credentials in frontend - PASS (only public ad-unit keys; backend secrets are Worker-side). (6) No click encouragement - PASS.
- Trade-off to know: signed-in stores now see NO ads, so ad impressions only come from signed-out sessions. That is the cost of rule (3) compliance; registration/login is required to sell, so expect ad revenue to be minimal - subscription remains the real monetization path.
- Preview-verified: signed-out ads load (3 nested creatives); setAdsEnabled(false) hides containers + clears srcdocs; opening Account modal via UI pauses ads (body.ads-paused, top display none) and closing restores; POS intact. Modified: `app.js`, `index.html`, `styles.css`, `README.md`. Commit message: `v1.8.7`.


## v1.9.0 note
- Cashier nickname popup after login (owner request): on a signed-out -> signed-in transition (login, signup, Google return, restored session), if no nickname is saved yet, `#overlayNicknameModal` asks for the cashier nickname once per page load (Skip available). Save stores `settings.cashierNickname`, prepends it to the cashiers list and selects it, so new sales are stamped with it and receipts print `Cashier: <nickname>`. It syncs with the account via settings. Editable anytime in Settings -> Cashier nickname field (always present). Signed-out users never see the popup.
- Preview-verified end-to-end (popup opened manually): Save wrote cashierNickname + cashier to fm_settings_v1, list became [nickname, ...], cashierSelect selected the nickname, Settings field reflected it and could clear it. Auto-trigger verified by code path (syncAccountUI transition hook, same hook as the v1.8.7 ads gate).
- Modified files: `app.js`, `index.html`, `README.md` (styles unchanged). No new files. Commit message: `v1.9.0`.


## v1.10.0 note
- Developer tab + broadcast pop-up (owner request). Top tab 🧪 Developer shows only for the developer/owner account (server ADMIN_EMAIL -> user.admin in /api/auth/me|login|register via _lib.getAuthUser) or with ?dev=1. Inside: 🎛 Controls (backend health, registered/online users, current broadcast status + Clear/stop) and 📢 Push Pop-up Message (Title, Message, Button 1, Button 2 optional, checkboxes One time / Every open ng website (mutually exclusive, every-open default) / Non-cancelable, Deploy button).
- NEW BACKEND FILE: `functions/api/broadcast.js` (+ routes in `worker.js`, + admin flag in `_lib.js`/`login.js`/`register.js`). GET /api/broadcast is public; POST/DELETE require owner JWT. Storage key broadcast:current (sanitized: title 80, message 1000, buttons 40). E2E tested locally 14/14 (mock R2: 401/403 guards, truncation, mode normalization, delete). Frontend fetches on every load: one-time -> localStorage fm_broadcast_seen_<id> after dismiss; every-open -> each load; non-cancelable hides the ✕ (buttons still close + record seen). Texts render via textContent.
- IMPORTANT for MGit push: commit the NEW file `functions/api/broadcast.js` (untracked files are the usual miss). Push triggers both Vercel (frontend) and Cloudflare (worker) deploys; until the worker deploy lands, Deploy shows a graceful failure message. Owner test: login as developer -> Developer tab -> Push Pop-up Message -> fill + Deploy -> open the site logged-out/incognito -> pop-up appears; Controls -> Clear/stop removes it.
- Modified: `app.js`, `index.html`, `worker.js`, `functions/_lib.js`, `functions/api/auth/login.js`, `functions/api/auth/register.js`, `README.md`. New: `functions/api/broadcast.js` (33 files in ZIP now). Commit message: `v1.10.0`.


## v1.10.1 note
- Broadcast deploy bug fix: `deployBroadcast` sent `body: JSON.stringify(payload)` but `apiFetch` already JSON-stringifies bodies (all other callers pass objects - data PUT, register, login, upload). The server therefore received a JSON *string*, `body.title`/`body.message` were undefined, and it replied 400 "Title or Message is required" even with fields filled (owner phone screenshot, v1.10.0; backend itself was live and correct). Fix: pass the payload object (`body: payload`).
- Verified in preview by capturing the outgoing fetch body: now parses to an object with the typed title/message/mode; the preview (signed-out) then correctly reaches the owner-auth check (401 Not logged in), while the owner's logged-in phone passes it and deploys (backend E2E 14/14 from v1.10.0).
- Modified: `app.js`, `index.html` (version), `README.md`. No new files (33 files). Commit message: `v1.10.1`. Retry the same Deploy on the phone after pushing - same Title/Message/checkboxes as in the screenshot will go through.


## v1.10.2 (patch) — Push Pop-up Message single-choice mode
- Show-mode checkboxes are now a single-choice group: exactly one of
  One time / Every open / Non-cancelable stays checked (ticking one
  unticks the others; unticking the selected one falls back to
  Every open). Mapping: One time -> mode one-time; Every open ->
  every-open; Non-cancelable -> every-open + nonCancelable:true.
- Popup behavior fixes: one-time seen-flag recorded when shown;
  popup waits while another dialog is open (payment/scanner/etc.);
  Deploy button guarded against double-clicks.
- Carries the v1.10.1 broadcast double-encode fix if v1.10.1 was
  not pushed. Backend unchanged in v1.10.2 (no new files).
  Commit message: v1.10.2.


## v1.10.3 (patch) — Non-cancelable pop-up has NO buttons
- Owner request: “Kapag Non Cancelable dapat walang button”. The
  pop-up now hides the ✕ and both action buttons when
  nonCancelable is true — it cannot be dismissed by the user and
  disappears only via Developer → Controls → Clear / stop pop-up.
- Safety: non-cancelable pop-ups are never shown to the developer
  account (isDeveloper/isAdminAccount skip), so the owner cannot
  lock himself out of the Controls needed to clear it. Preview
  non-cancelable pop-ups logged-out/incognito. Cancelable pop-ups
  unchanged. Carries v1.10.2 + v1.10.1 if not pushed yet.
  Backend unchanged (no new files). Commit message: v1.10.3.


## v1.10.4 (patch) — Non-cancelable pop-up buttons actually hidden
- Owner screenshot on live v1.10.3 showed Close/OK buttons on a
  Non-cancelable pop-up. Cause: v1.10.3 only set the hidden
  property; .btn{display:inline-flex} overrides the UA [hidden]
  rule (no [hidden] rule in styles.css), so the buttons stayed
  visible (default HTML labels, dead clicks). The ✕ hid fine via
  inline style.display. Fix: showBroadcastPopup toggles
  style.display on Button 1/2 as well (also fixes the empty-
  Button-2 case). The deployed message itself was already
  correct (nonCancelable:true) — no redeploy needed.
  Backend unchanged. Commit message: v1.10.4.


## v1.11.0 (feature) — Developer Users tab with per-user POS preview
- New Users button/panel in Developer view (users list moved
  out of Controls): email + cashier nickname + store name +
  online/last-seen. Click a user to preview setup (settings)
  and data summary (products, sales totals + recent, holds,
  shifts) via new owner-only GET /api/admin/user-detail.
- NEW FILE functions/api/admin/user-detail.js — add it in MGit
  when pushing (untracked-file pitfall). Worker route added in
  worker.js; /api/admin/users gained nickname/storeName.
- Credentials never exposed: whitelisted fields only (no
  password hash/salt; settings strip pin/pass/token/secret keys
  incl. voidPin; sales summaries exclude customer names and
  payment references). Backend E2E 16/16. Commit: v1.11.0.


## v1.12.0 (feature) — Developer Users preview is the full POS UI
- Owner correction: preview should look like being logged in as
  the user (Checkout / Inventory / Barcodes / Dashboard /
  Reports on their real data), superseding the v1.11.0 summary
  card. user-detail gained ?full=1 (full products/latest 500
  sales/holds/shifts; settings still whitelisted, no voidPin;
  sales still exclude customer names + payment refs).
- Frontend swaps state to the user's data behind a red preview
  banner with Exit. READ-ONLY by construction: saveAll() is
  frozen in preview (no local/kv/cloud writes) and sale/product/
  settings/void actions are guarded. Exit restores the
  developer's own backed-up state. Backend E2E 24/24.
  Commit message: v1.12.0.


## v1.13.0 (feature) — Controls USER # registration cap
- Developer → Controls now has a USER # section: set the max
  number of regular registered users (default 20). Stored
  server-side (config:userlimit) via new owner-only
  GET|POST /api/admin/user-limit; health/register/Google
  callback read it dynamically (getUserLimit). 0 closes new
  regular registrations; developer account exempt + uncounted;
  existing users unaffected. NEW FILE user-limit.js — add in
  MGit. Backend E2E 16/16. Commit message: v1.13.0.


## v1.13.1 (patch) — Registration-closed pop-up dialog
- When registration hits the USER # cap (or is set to 0), trying
  to register now opens a professional English dialog
  (Registration Currently Closed, #overlayRegClosedModal)
  instead of a toast: max accounts reached, please wait for
  the developer to open more slots, watch for announcements
  on this page; single I Understand button.
- Wired into: email-register health pre-check, register POST
  403 race, and Google sign-up return (#cloudloginerror).
  Frontend-only change (app.js + index.html); no backend
  change and no new files. Commit message: v1.13.1.


## v1.13.2 (patch) — Registration-closed dialog also on Google sign-in
- The Continue/Google button now pre-checks /api/health: when
  registration is closed it shows the Registration Currently
  Closed dialog up front (with a Continue with Google button)
  instead of silently redirecting. Server still decides on
  return: existing + developer accounts sign in; brand-new
  Google accounts get the closed redirect (dialog again).
  Health failure falls back to direct Google redirect.
- Frontend-only (app.js + index.html); backend unchanged
  (already live with user-limit/user-detail routes).
  No new files. Commit message: v1.13.2.


## v1.13.3 (patch) — Google-variant dialog now tells existing users to continue
- Live health had USER # left at 0 (registration closed) after
  dialog tests, so the Google button stopped at the dialog —
  owner read it as 'Google sign-in broken'. Endpoint + code
  verified healthy; only guidance was unclear.
- The Google-variant dialog now also shows: 'If you already
  have an account, please tap Continue with Google below to
  sign in. Only new registrations are closed.' (hidden on the
  email path). Frontend-only; no new files. Commit: v1.13.3.


## v1.13.4 (patch) — Google/Register pre-check timeout (no more silent hang)
- Owner: clicking Sign in with Google did nothing at all.
  Cause: the v1.13.2 pre-check awaited /api/health with no
  timeout — on a slow mobile connection the click hung
  silently (no dialog, no redirect).
- fetchHealthQuick() races health against a 3s timer: timeout
  or failure => proceed (Google redirect / Register POST) and
  the server decides. Fast closed answers still show the
  dialog. Google button dims while checking. Frontend-only;
  no new files. Commit message: v1.13.4.


## v1.13.5 (patch) — developer-device Google skip + prominent Continue button
- Live health showed USER # still 0 (registration closed):
  new Google accounts are blocked by the server by design,
  and the owner kept hitting the dialog. Immediate unblock:
  email/password login (existing account) -> Developer ->
  Controls -> USER # -> raise (e.g. 20) -> Save.
- Once the developer account signs in on a device, it is
  remembered (fm_devdevice_v1): the Google button then skips
  the dialog + health await and goes straight to Google
  (server still decides). Continue with Google is now the
  solid primary button. Frontend-only; no new files.
  Commit message: v1.13.5.


## v1.14.0 (removal) — USER # method deleted entirely
- Owner request after sign-in trouble at limit 0: the whole
  USER # cap is GONE. Registration unlimited/always open.
- Removed: Controls USER # section + frontend code, the
  Registration Closed dialog + all pre-checks, the
  /api/admin/user-limit endpoint (file deleted from zip;
  delete it in MGit too if present - harmless if left,
  it is no longer imported), getUserLimit/setUserLimit/
  USER_LIMIT, and the register/Google-callback gates.
- Health now returns limit:null, registerOpen:true. The
  orphaned config:userlimit value is ignored. 34 zip files.
  Commit message: v1.14.0. After pushing, wait for the
  Cloudflare backend deploy (few minutes), then hard-refresh.


## v1.15.0 (feature) — per-user access: Pending/Testing, PAID, END, REMOVE
- Developer -> Users: each account shows an access pill
  (Pending/Testing default, Paid, Ended, Revoked) with
  PAID / END / REMOVE buttons (owner-only POST
  /api/admin/user-access; NEW FILE user-access.js -
  add in MGit). Status stored on the user record, read
  fresh via /api/auth/me.
- User side: pending = free testing; ended/revoked =
  non-cancelable NO-button pop-ups (pay the developer /
  reach out + pay) on next app open; paid = one-time
  'Payment Successfully Received' pop-up. Developer
  account never blocked. Commit message: v1.15.0.

## v1.16.0 (feature) — automatic access lifecycle (24h testing -> auto-End -> +60min auto-Revoke)
- NEW DEFAULT: a non-paid account (Pending/Testing) auto-ends 24 hours
  after its pending clock starts (registration / Google sign-up / set
  back to pending) and is auto-revoked 60 minutes after that end,
  unless the developer marks it PAID (paid never auto-ends, no expiry).
- Server-side lazy transitions (functions/_lib.js effectiveAccess):
  endedAt is pinned to pending-start + 24h, so a user returning after
  25h lands directly on Revoked. Applied + persisted on /api/auth/me,
  login, and Developer -> Users list rows. Manual END also auto-revokes
  after 60 min unless PAID (endedAt stamped by user-access.js).
- Legacy pre-v1.15.0 accounts (no access/accessAt) are stamped pending
  on first read -> full 24h window, never an instant end. The
  developer/admin account is exempt.
- No new/deleted files (35 zip files). Backend files changed:
  functions/_lib.js, functions/api/admin/users.js,
  functions/api/admin/user-access.js, functions/api/auth/login.js.
  NOTE: v1.15.0 user-access.js is included here — if v1.15.0 was never
  pushed, add/commit it together with this push.
- Commit message: v1.16.0. After pushing, wait a few minutes for the
  Cloudflare backend deploy, then open Developer -> Users (pills show
  the true current status).

## v1.17.0 (feature) — live HH:MM:SS countdown per account in Developer -> Users
- Pending/Testing accounts show 'Ends in HH:MM:SS' (countdown to the
  24h auto-End); Ended accounts show 'Revokes in HH:MM:SS' (countdown
  to the 60-minute auto-Revoke); Paid shows 'No expiry'; Revoked none.
- Targets come from /api/admin/users: accessAt + 24h (pending) and
  endedAt + 60min (ended). A 1-second ticker updates all visible
  countdowns; at zero the list reloads once so the pill flips status.
- Frontend-only change (src/app.js). No new/deleted files (35 zip
  files). Backend unchanged from v1.16.0 - still make sure
  functions/api/admin/user-access.js is committed if v1.15.0/v1.16.0
  were never pushed.
- Commit message: v1.17.0.

## v1.17.1 (fix) — countdown now shows for legacy accounts without accessAt
- Owner report: live Pending accounts showed no countdown. Those
  accounts predate the access feature and have no server accessAt
  until the v1.16.0 backend stamps them (lazy, on first read).
- Countdown base fallback (src/app.js cdBaseMs): accessAt ->
  createdAt (accounts <24h old) -> device-local first-seen stamp
  (fm_cd_firstseen_v1), mirroring the backend legacy rule. Once the
  backend returns a real accessAt, it takes over automatically.
- Frontend-only. No new/deleted files (35 zip files). Backend
  unchanged from v1.16.0 - make sure ALL changed functions/ files
  are committed in MGit (functions/_lib.js, functions/api/admin/
  users.js, functions/api/admin/user-access.js, functions/api/auth/
  login.js) or Cloudflare keeps serving the old worker. After
  pushing, wait a few minutes for the backend deploy.
- Commit message: v1.17.1.

## v1.17.2 (fix) — developer account excluded from countdowns
- Owner report: his own developer row showed 'Ends in ...'. The
  developer/admin account is exempt from the access lifecycle, so
  its Users-list row now shows NO countdown. Other rows unchanged
  (Ends in / Revokes in HH:MM:SS, Paid = No expiry).
- Frontend: skip countdown when row is admin-flagged or is the
  signed-in developer account. Backend: /api/admin/users now
  includes a whitelisted boolean admin field per row
  (functions/api/admin/users.js). Commit that file too.
- No new/deleted files (35 zip files). Commit message: v1.17.2.

## v1.18.0 (feature) — Badge: No badge option + automatic black text on light colors
- Add/Edit product modal gains a Badge select: No badge / NEW badge /
  Custom text (text field enabled only for Custom; NEW remains the
  default for new products). Stored as explicit noBadge flag;
  legacy products keep current behavior. CSV gains a trailing
  noBadge column (1/0); old CSVs still import.
- Badge font color auto-computed from badge color luminance:
  black (#111827) on light colors, white on dark (POS grid).
- Frontend-only (index.html + src/app.js). No new/deleted files
  (35 zip files). Commit message: v1.18.0.

## v1.18.1 (fix) — POS product cards now perfectly uniform
- Owner report: a card (Magic Sarap) was shorter than its row
  neighbors. Cause: portrait photos stretched the flex image box
  (min-height:auto) beyond its aspect-ratio height.
- CSS fixes (src/styles.css): .pImg min-height:0 + flex:none;
  .phImg absolute inset:0 object-fit:cover; .prodGrid
  align-items:stretch; .pRow margin-top:auto (price row pinned
  to card bottom). All cards in a row now share identical image
  height, card height and price/meta alignment — existing and
  newly added products alike.
- CSS-only change. No new/deleted files (35 zip files).
  Commit message: v1.18.1. After pushing, hard-refresh the phone
  browser once so the new stylesheet is loaded.

## v1.19.0 (feature) — customizable QR PH payment image per account
- The generated demo QR is retired. settings.qrImage drives the QR PH
  tab: no image yet (new users) shows a dashed '+ Add QR Image' box
  (tap -> picker -> saved immediately); with an image set, the
  store's own QR is shown with a Change button. Settings gains a
  QR PH payment image row (upload/remove, applies on Save).
- Images kept sharp: max 1000px, PNG stays PNG, white background;
  uploaded to cloud storage when signed in (URL in settings),
  local data URL when offline. Ref + Confirm flow unchanged.
- Frontend-only (index.html + src/app.js + src/styles.css).
  No new/deleted files (35 zip files). Commit message: v1.19.0.
