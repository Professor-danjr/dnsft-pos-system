# Resto Bar (POS-SYSTEM) — project notes

## What this is
Full grocery point-of-sale generator:
- **Checkout (POS)**: product grid + search + barcode entry, cart, discounts
  (incl. % / fixed / SC-PWD 20% senior/PWD with VAT exemption), tax, payment
  dialog (Cash / Card / QR PH / Credit Card) with tendered/change, on-duty
  cashier select, hold & resume, USB-wedge + camera scanning.
- **Shifts**: open/close with opening cash, expected drawer (opening + cash
  sales of the shift), counted cash and over/short difference. Sales are
  stamped with cashier + shift.
- **Staff & security**: cashier list in Settings, optional manager PIN gate
  for voids/refunds.
- **Backup**: one-file JSON backup (products, sales, shifts, settings, prefs)
  and restore in Settings.
- **Scan tape**: one line per item (repeated scans merge into `×qty`),
  auto total updates; per-scan checkout popup (Add more / Pay) with optional quick-scan mode.
- **Inventory**: CRUD products, stock adjust, low-stock alerts, CSV import/export,
  per-product barcode labels. Rows reorder by dragging the ⋮⋮ handle
  (starts immediately; the row floats with the pointer/finger), with ▲▼
  tap buttons on phones (≤640px, larger touch targets); order
  persists and the POS grid follows it.
- **Barcodes**: generator (CODE128 / EAN-13 / UPC-A) with SVG + PNG download and
  label-sheet printing; camera scanner with product lookup.
- **Receipts**: sale history, receipt reprint (80mm layout), void/refund with restock.
- **Reports**: payment-method breakdown (Cash / Card / QR PH / Credit Card) —
  collected total, transaction count, avg ticket, top method, share bars and a
  per-method table, with Today / 7 days / All-time filter and CSV export.
  Plus gross profit + margin KPIs, profit-by-product and by-cashier tables.
  Cost is stamped on each sale item (older sales fall back to current cost).
  Voided receipts are excluded.
- **Dashboard**: KPIs, 7-day sales chart, top sellers, low-stock list.
- **Settings**: store name/address/phone, tax rate, currency, receipt footer.
- **Account & cloud (optional Cloudflare backend)**: register/login with
  email+password or Google via Cloudflare Pages Functions (`functions/api/*`).
  Sessions are JWT bearer tokens; accounts + per-user POS data (products incl.
  photo URLs, sales, settings in KV) are stored server-side (registration
  unlimited since v1.14.0); new product photos upload to an R2 bucket (per-user folders) and
  are served back via `/api/img?key=...`. Without a reachable backend the POS runs
  fully local/offline. Setup (bindings + secrets in Cloudflare dashboard): see DEPLOY.md.

## Versioning (bump on EVERY release)
- Current version lives in ONE place: `APP_VERSION` at the top of `src/app.js`.
  It is shown in the header under the store name (`POS-SYSTEM vX.Y.Z`, `#appVersionEl`
  in `index.html` — keep that fallback text in sync when bumping) and exposed as
  `FreshMart.version`. The deploy ZIP is named `dansoft-pos-vX.Y.Z.zip` and the
  GitHub commit message uses the same version.
- Bump rules: small fix/tweak → patch (`v1.1.0` → `v1.1.1`); new feature → minor
  (`v1.1.0` → `v1.2.0`); breaking data change → major (`v2.0.0`).
  (The backup-file `version:1` in the JSON export is a *format* version — leave it
  alone unless the backup format itself changes.)

### Changelog
- **v1.19.0** — **Customizable QR PH payment image**
  (owner request): the generated demo QR is retired. Per
  account, `settings.qrImage` now drives the QR PH tab of
  the payment dialog — when no QR image is set up yet
  (e.g. new users), a dashed **“＋ Add QR Image”** box is
  shown instead (tap → file picker → saved immediately);
  when set, the store’s own GCash/bank/QR Ph image is
  displayed for the customer to scan, with a small
  “Change QR image” button. The same upload/remove lives
  in Settings (**QR PH payment image** row, applies on
  Save). Images are kept sharp (max 1000px, PNG stays
  PNG, white background) and uploaded to cloud storage
  when signed in (URL stored in settings; local data URL
  when offline). The per-sale Ref (`FM-<seq>-QR`) and the
  Confirm flow are unchanged.
- **v1.18.1** — POS grid cards now perfectly uniform
  (owner report: “Magic Sarap hindi pantay ang layout —
  dapat lahat pantay-pantay pati newly added”): a portrait
  photo used to stretch its image box taller than
  neighboring cards (flex item `min-height:auto`). Fixes:
  `.pImg` gets `min-height:0;flex:none` (aspect-ratio box
  is now exact), the photo fills it absolutely
  (`position:absolute;inset:0;object-fit:cover`), the grid
  stretches row items, and the price row is pinned to the
  card bottom (`margin-top:auto`) so name/price/meta lines
  align across every card in a row — for existing and
  newly added products alike. CSS-only layout fix.
- **v1.18.0** — Product badge options (owner request):
  the Add/Edit product modal gains a **Badge** select —
  **No badge** / **NEW badge** / **Custom text** (text field
  enables only for Custom; NEW preset remains the default
  for new products). “No badge” is stored as an explicit
  `noBadge` flag so the product never shows a badge, while
  legacy products keep their current behavior (empty text
  still shows NEW while unsold). CSV export/import carry
  the flag in a new trailing `noBadge` column (old CSVs
  without it still import). **Light badge colors now get
  black text**: badge font color is computed from the
  badge color’s luminance (black `#111827` on light
  colors, white on dark) in the POS grid.
- **v1.17.2** — Developer account excluded from countdowns
  (owner report: “bakit kasama sa countdown ang developer
  account”): the developer/admin row in Developer → Users
  now shows NO countdown at all — the admin account is
  exempt from the access lifecycle (never auto-ends, never
  blocked). Frontend skips the countdown when the row is
  the signed-in developer (`cloudUser.admin` + email match)
  or flagged `admin:true`; backend `/api/admin/users` now
  includes that whitelisted boolean per row.
- **v1.17.1** — Countdown visibility fix (owner report:
  “walang countdown” on live accounts): rows whose account
  predates the access feature have no server `accessAt`
  until the v1.16.0 backend stamps them, so v1.17.0 showed
  no countdown for them. The countdown base now falls back
  `accessAt` → `createdAt` (accounts <24h old) → device-local
  first-seen stamp (`fm_cd_firstseen_v1`, mirrors the
  backend legacy rule: full 24h from first post-upgrade
  read), so every Pending account shows “Ends in HH:MM:SS”.
  As soon as the backend returns a real `accessAt` it takes
  over. Frontend-only.
- **v1.17.0** — Developer → Users now shows a **live
  HH:MM:SS countdown per account** (owner request): Pending
  / Testing accounts count down “⏳ Ends in HH:MM:SS” to the
  24h auto-End, Ended accounts count down “⏳ Revokes in
  HH:MM:SS” to the 60-minute auto-Revoke, Paid shows “⏳ No
  expiry”, Revoked shows nothing. A 1-second ticker updates
  every visible countdown; when one reaches zero the list
  reloads once so the pill flips to the new status (the
  server-side lifecycle from v1.16.0 stays authoritative —
  targets are `accessAt + 24h` and `endedAt + 60min` from
  `/api/admin/users`). Frontend-only change.
- **v1.16.0** — **Automatic access lifecycle for non-paid
  accounts** (owner request: this is now the default): every
  account starts **Pending / Testing**, and if the developer
  does **not** mark it **PAID**, it **auto-ends 24 hours**
  after the pending clock starts (registration/Google
  sign-up, or when status is set back to pending) and is
  **auto-revoked (removed) 60 minutes after that end**.
  Implemented server-side as lazy transitions in
  `_lib.effectiveAccess` (no cron): the ended moment is
  pinned to pending-start + 24h, so a user who returns after
  25h lands directly on Revoked; transitions are applied and
  persisted on every authenticated read (`/api/auth/me`,
  login, and each row of the Developer → Users list), so the
  pills and pop-ups always show the true current status.
  PAID at any point stops the chain (paid never auto-ends
  and has no expiry), and all states stay reversible via
  PAID. A manual **END** also auto-revokes 60 minutes later
  unless PAID first (`endedAt` stamped by PAID/END/REMOVE).
  Legacy pre-v1.15.0 accounts (no `access`/`accessAt`) are
  stamped pending on first post-upgrade read, giving them a
  full 24h testing window instead of an instant end; the
  developer/admin account is exempt. Supersedes the
  unpushed v1.13.5/v1.14.0/v1.15.0 builds (live backend
  already had the v1.14.0 unlimited registration; the
  v1.15.0 `user-access` route was not yet live).
- **v1.15.0** — Developer → Users gains per-account **access
  control** (owner request): every account carries a server-side
  `access` status shown as a pill in the Users list — **🧪
  Pending / Testing** (default for new and existing accounts;
  full app use), **✅ Paid**, **⏸ Ended**, **🚫 Revoked** —
  with **PAID / END / REMOVE** buttons per user (owner-only
  `POST /api/admin/user-access`; REMOVE asks to confirm).
  On the affected user's next app open (login/register/Google
  return or reload): `ended` shows a **no-button,
  non-cancelable** “Subscription Ended” pop-up (pay the
  developer to restore), `revoked` shows a no-button
  “Your Account Has Been Revoked” pop-up (reach out to the
  developer and pay to regain access), and `paid` shows a
  one-time dismissible “Payment Successfully Received” pop-up.
  Status is read fresh from `/api/auth/me`; the developer
  account is never blocked. All three states are reversible
  any time by clicking PAID.
- **v1.14.0** — **USER # method REMOVED entirely** (owner
  request after repeated sign-in trouble while the cap sat at
  0): registration is now **unlimited/always open** — no cap,
  no closed state, no dialog. Removed: the Developer →
  Controls USER # section + its frontend load/save code, the
  Registration Currently Closed dialog and all Google/Register
  pre-checks (buttons act immediately), `GET|POST
  /api/admin/user-limit` (+ worker routes, file deleted),
  `getUserLimit`/`setUserLimit`/`USER_LIMIT` in `_lib.js`, and
  the server gates in register/Google-callback; `/api/health`
  now returns `{limit:null, registerOpen:true}`. The orphaned
  `config:userlimit` value in storage is ignored. Supersedes
  the v1.13.0–v1.13.5 cap/dialog work.
- **v1.13.5** — Google sign-in friction fix: once the developer
  account has signed in on a device, that device is remembered
  (`fm_devdevice_v1`) and the Google button **skips the
  registration-closed dialog entirely** (straight to Google, no
  health await — the server still decides: admin/existing sign
  in, brand-new accounts blocked with the dialog on return).
  Also makes “Continue with Google” the dialog’s solid primary
  button (I Understand becomes ghost) so it is not missed.
  Prompted by the owner still unable to sign in while USER #
  sat at 0: the underlying gate was correct (limit 0 = closed);
  this removes the owner-device dead end. NOTE: raising USER #
  back up (email login → Developer → Controls) is still the
  instant unblock while at 0.
- **v1.13.4** — Google/Register pre-checks get a **3-second ceiling**
  (`fetchHealthQuick()`): if `/api/health` is slow or stalls
  (e.g. mobile network), the check times out and the flow
  proceeds — Google redirects straight to sign-in (server
  decides), Register posts to the server (server gate decides).
  Previously the click awaited health with no timeout, so on a
  slow connection it appeared to do nothing. The Google button
  also dims while checking so the tap visibly registers.
  Quick closed-health answers still show the dialog as before.
- **v1.13.3** — Clarity fix for the Google-variant registration
  dialog: when it is shown from the Google button it now also
  shows the hint “If you already have an account, please tap
  ‘Continue with Google’ below to sign in. Only new registrations
  are closed.” (hidden on the email-register path). Prompted by
  the owner thinking Google sign-in was broken while USER # was
  left at 0 during dialog tests — the server gate was working
  exactly as designed; only the guidance was unclear.
- **v1.13.2** — The Registration Currently Closed dialog now also
  appears **up front on Google sign-in**: the Google button first
  checks `/api/health`, and if registration is closed it shows the
  dialog (with a “Continue with Google” button) instead of
  redirecting silently. The server still decides on return —
  existing accounts and the developer account sign in as usual,
  while brand-new Google accounts are redirected back with the
  closed message (dialog again). Health-check failure falls back
  to proceeding straight to Google (server decides).
- **v1.13.1** — When registration is full/at the USER # cap (or set to
  0 = closed), attempting to register now opens a professional English
  pop-up dialog (**Registration Currently Closed**, `#overlayRegClosedModal`)
  instead of a toast: it explains the maximum number of user accounts
  has been reached, asks users to wait for the developer to open
  additional slots, and to watch for announcements on this page —
  with a single “I Understand” button (and the current limit when
  known). Wired into all three gates: the email-register health
  pre-check, the register POST 403 race, and the Google sign-up
  return (`#cloudloginerror=…Registration closed…`). No backend
  change; existing users and the developer account are unaffected.
- **v1.13.0** — Developer → Controls gains a **👥 USER #** section
  (owner request): developer sets how many regular users may
  register (number input + Save/Refresh, showing current limit,
  registered count, and open/closed status). Backed by new
  owner-only `GET|POST /api/admin/user-limit`
  (`functions/api/admin/user-limit.js` + worker routes); the cap
  is stored server-side (`config:userlimit`) and read dynamically
  via `getUserLimit()` in health, email registration, and Google
  callback — replacing the hardcoded `USER_LIMIT=20` (kept as the
  default). Range 0–100000 (400 otherwise); **0 closes**
  registration to new regular users; the developer account stays
  exempt and uncounted; lowering the cap never affects existing
  users, it only gates new registrations. Frontend register
  pre-check message now uses the live health `limit`. Backend E2E
  16/16 (default→1→blocked→admin exempt→0→restore 20). NOTE:
  `user-limit.js` is a NEW repo file (add in MGit).
- **v1.12.0** — Developer Users preview is now the **full POS UI**
  (owner correction: “gusto ko ma preview as ui pa rin ng pos
  natin parang naka log in lang ako sa account ni user makikita ko
  ang checkout tab, inventory, barcode, dashboard, reports” —
  supersedes the v1.11.0 summary card). Clicking a user fetches
  `GET /api/admin/user-detail?full=1&email=…` (full products,
  latest 500 sales with items, holds, shifts, seq; settings still
  whitelisted — no `voidPin`; sales still exclude customer names
  and payment references; photos as http(s) or ≤200KB data URLs),
  swaps state to that user's data, and renders the real app:
  header shows their store name and Checkout / Inventory /
  Barcodes / Dashboard / Reports all work on their data. A red
  👁 banner with Exit preview stays on screen. **Read-only by
  construction**: `saveAll()` returns immediately in preview
  (no local/kv/cloud writes ever), and completeSale / product
  modal / save product / void / save settings are guarded with a
  toast. Exit restores the developer's own backed-up state
  (products/sales/settings/holds/seq/shifts/cart) and saves that.
  Backend E2E 24/24 incl. `?full=1` leak checks.
- **v1.11.0** — Developer → **👥 Users** tab (owner request):
  registered accounts list now shows email + cashier nickname +
  store name + online/last-seen (moved out of Controls into its
  own panel; `/api/admin/users` gained whitelisted `nickname` /
  `storeName` from each account's settings). Clicking a user
  previews their POS setup and data via new owner-only
  `GET /api/admin/user-detail` (`functions/api/admin/user-detail.js`
  + worker route): settings (store info, tax, currency, cashiers,
  nickname, footer), products (name/SKU/price/stock, photo flag;
  http(s) photo URLs only), sales summary (count, collected total
  excluding voided, 25 recent with totals), held sales count, and
  shift current/history. **Credentials are never exposed**: the
  user record is whitelisted (no password hash/salt), settings are
  whitelisted with pin/pass/token/secret-like keys stripped
  (`voidPin` never leaves the server), and sales summaries exclude
  customer names and payment references. All preview text is
  escaped (`esc()`) before rendering. Backend E2E (mock storage,
  real JWTs) 16/16 incl. leak checks — NOTE: `user-detail.js` is a
  NEW repo file (add it in MGit when pushing).
- **v1.10.4** — Non-cancelable pop-up buttons actually hidden now
  (owner screenshot on live v1.10.3: “Non Cancelable ito, pero
  nagkaron pa rin ng button”). Root cause: v1.10.3 set the
  `hidden` property, but `.btn{display:inline-flex}` in styles.css
  overrides the UA `[hidden]{display:none}` rule (no `[hidden]`
  rule in our CSS), so Button 1/2 stayed visible showing their
  default HTML labels (“OK”/“Close” — with empty deployed button
  texts and no onclick bound in the NC branch, i.e. dead buttons);
  the ✕ hid correctly because it uses inline `style.display`.
  Fix: `showBroadcastPopup` now hides/shows Button 1/2 via
  `style.display` too (and restores `display=""` when shown) —
  same fix for the empty-Button-2 case. No `[hidden]` global CSS
  rule added (would override inline `style.display` elsewhere).
  Verified against the exact live payload shape
  (`nonCancelable:true`, btn1/btn2 empty): computed display `none`
  on ✕ + both buttons. The already-deployed message is correct
  server-side — no redeploy needed, just push v1.10.4.
- **v1.10.3** — Non-cancelable pop-ups now show **no buttons at all**
  (owner request: “Kapag Non Cancelable dapat walang button”):
  the ✕ and both Button 1/Button 2 are hidden, so the pop-up cannot
  be dismissed by the user — it disappears only when cleared from
  Developer → Controls → Clear / stop pop-up. Safety: the pop-up is
  never shown to the developer account itself (skip when
  `isDeveloper()`/`isAdminAccount()` — live admin flag or the stored
  `fm_clouduser_v1` when a token is present), so the owner can't lock
  himself out of the Controls needed to clear it; preview it
  logged-out/incognito. Cancelable pop-ups unchanged. Also carries
  v1.10.2 (single-choice show-mode) and v1.10.1 (double-encode fix)
  if those were not pushed yet.
- **v1.10.2** — Push Pop-up Message show-mode is now a single-choice
  group (owner request): exactly one of One time / Every open /
  Non-cancelable stays checked — ticking one unticks the others, and
  unticking the selected one falls back to Every open (previously
  Once/Every were mutually exclusive but Non-cancelable was
  independent, so all three could be checked, or none). Payload
  mapping: One time → `one-time`; Every open → `every-open`;
  Non-cancelable → `every-open` + `nonCancelable`. Other broadcast
  holes fixed: one-time pop-ups now record the device seen-flag when
  actually shown (navigating away without dismissing no longer
  re-shows it next load); the pop-up waits while another dialog
  (payment/scanner/settings) is open instead of interrupting it
  (retries every 2s, shows anyway after ~60s); Deploy is guarded
  against double-clicks (single in-flight request, button disabled).
  No Esc/backdrop close exists in the app, so non-cancelable has no
  UI bypass (✕ hidden with `display:none`). Also carries the v1.10.1
  double-encode deploy fix if v1.10.1 was not pushed yet.
- **v1.10.1** — Broadcast deploy fix: `deployBroadcast` passed
  `JSON.stringify(payload)` but `apiFetch` already stringifies the body
  (all other callers pass objects), so the server received a JSON string
  and reported "Title or Message is required" despite filled fields
  (owner phone, v1.10.0). Now passes the payload object directly.
- **v1.10.0** — Developer tab + broadcast pop-up (owner request):
  a top **🧪 Developer** tab appears only for the developer (owner)
  account (`cloudUser.admin` from `/api/auth/me|login|register`,
  backend `ADMIN_EMAIL`) or with the local `?dev=1` link. Its view has
  two buttons for now: **Controls** (backend health, registered/online
  users, current broadcast status + clear) and **Push Pop-up Message**
  (Title + Message + Button 1 + Button 2, checkboxes One time / Every
  open / Non-cancelable). Deploying stores the message server-side
  (`broadcast:current`, owner-only POST/DELETE, public GET at
  `/api/broadcast` — new `functions/api/broadcast.js` + worker routes,
  E2E-tested 14/14 with mock storage). Every page load fetches it:
  one-time shows once per device (localStorage seen-flag per message
  id), every-open shows each load, non-cancelable hides the ✕ (buttons
  still close and record the seen-flag). All texts render via
  textContent (no HTML injection). Note: until the backend push
  deploys, Deploy fails gracefully with a status message.
- **v1.9.0** — Cashier nickname popup after login (owner request):
  when a signed-out → signed-in transition happens (explicit login,
  signup, Google return, or stored-session restore) and no nickname is
  saved yet, a dialog (`#overlayNicknameModal`) asks for the cashier
  nickname once per page load, with Skip. Saving stores
  `settings.cashierNickname`, prepends it to the cashier list, and
  makes it the selected cashier — so it is stamped on new sales and
  printed on receipts (`Cashier: <nickname>`), and follows the account
  via settings sync. Editable anytime in Settings → “Cashier nickname”.
- **v1.8.7** — Adsterra rule compliance (owner-supplied rules audited):
  all banner code sits in `<body>`; no API tokens/credentials in
  frontend (only public ad-unit keys); nothing encourages ad clicks.
  Fixes: (a) **authenticated sessions now load NO ad scripts** — a
  central controller (`window.setAdsEnabled`, initial state from
  `fm_cloudtoken_v1`, synced from `syncAccountUI`) only sets frame
  srcdocs when signed out, and unloads them on login; (b) **ads hide
  while any modal is open** (MutationObserver toggles `body.ads-paused`
  when a `.overlay.open` exists — covers payment/settings/scanner).
  Residuals: single-page app still uses one shared layout (ads on all
  signed-out views; cannot split pages), and banner code lives inside
  sandboxed srcdoc iframes rather than pasted raw in body (raw broke
  the site in v1.7.x — the iframe units' code itself is byte-exact).
  Trade-off: signed-in stores see no ads, so impressions only come
  from signed-out sessions.
- **v1.8.6** — Rollback of the v1.8.5 Social Bar retry: owner's phone
  screenshot (v1.8.5) shows POS + top/bottom banners working but **still
  no social bar** — third sandboxed attempt (v1.8.0, v1.8.1, v1.8.5 with
  broader sandbox/taller frame/90s detection) with no widget. Definitive:
  the Social Bar loader refuses to serve inside an iframe. Social block
  removed; layout is exactly v1.8.4 (top 320×50 + bottom 468/728 stack).
  Social Bar topic closed — raw-page placement remains the only untried
  path, with blank-page risk, only on explicit owner go-ahead.
- **v1.8.5** — Social Bar iframe RETRY at owner's request ("i try natin
  ulit ... ng maingat na pwede tayo bumalik mamaya sa last newer
  version"): previous sandboxed attempts (v1.8.0/v1.8.1) showed the POS
  fine but no bar on the phone. This retry changes: broader sandbox
  (`allow-top-navigation-by-user-activation`, `allow-forms`,
  `allow-modals` added), taller 150px bottom frame, detection polls
  every 500ms for 90s checking body elements/documentElement growth,
  frame touches enabled only after the widget injects. Strip is
  transparent + touch-through while empty, so a no-show costs nothing.
  **Rollback = re-push the v1.8.4 ZIP** (attached in chat) or delete
  the `#adsterraSocialCtn` block.
- **v1.8.4** — Bottom banners side by side on wide screens: at ≥1240px
  viewport width the bottom stack becomes a row (468×60 + 728×90 sharing
  the bottom edge, 8px gap). Below 1240px (incl. all phones) they stay
  stacked as in v1.8.3 — 468+728=1196px cannot fit a phone at readable
  size, so side-by-side there would shrink both to illegibility.
- **v1.8.3** — Owner's new 728×90 leaderboard unit added as the
  **bottommost** banner: the fixed bottom stack now holds the 468×60 on
  top and the 728×90 below it (both sandboxed srcdoc iframes, same proven
  pattern). Phone scaling: 728 frame scales .85 ≤760px and .5 ≤480px
  (negative margins cancel the layout gap so the stack stays compact).
- **v1.8.2** — Social Bar removed for good: sandboxed tests on the owner's
  phone (v1.8.0 12s window, v1.8.1 60s window) never produced a bar — the
  loader refuses to serve inside an iframe (top-level-page format only).
  Replaced in the bottom strip with the owner's new **468×60 banner**
  unit (bauval.org/22, iframe format), run sandboxed like the proven top
  banner (v1.7.9): fixed bottom strip, scaled .76 on ≤480px screens so the
  full creative fits phones. Both banners are per-click formats. The POS
  was never harmed by the sandboxed Social Bar attempts.
- **v1.8.1** — Social Bar fix attempt: owner's phone (v1.8.0) showed the POS
  working but **no social bar**. Likely cause: the 12s auto-hide fired
  before the (often deliberately delayed) widget injected. Strip now stays
  (transparent + touch-through while empty = harmless), detection polls up
  to 60s, height 100px, sandbox gains `allow-popups-to-escape-sandbox`.
  If still nothing on the phone, the loader is refusing iframe embedding
  by design (Social Bar is a top-level-page format) — then options are
  banner-only (safe, working) or a risky raw-page test with rollback.
- **v1.8.0** — Social Bar retest, isolated the same way as the banner
  (v1.7.9, which works live): the Social Bar script runs inside a sandboxed
  srcdoc iframe in a fixed bottom strip (86px, pointer-events off until the
  widget actually injects; container auto-hides after 12s if nothing loads).
  The loader never enters the parent page, so it cannot blank the POS.
  Preview note: Social Bar does not serve on the Perchance origin (renders
  nothing there, before and after), so the real test is the live phone.
  Rollback = delete the `#adsterraSocialCtn` block. Banner (top) unchanged.
- **v1.7.9** — Careful Adsterra retest (user-approved): banner code now runs
  inside a **sandboxed srcdoc iframe** (320×50, `allow-scripts allow-popups
  allow-same-origin`, srcdoc set via JS) in the top slot, so the loader can
  only affect its own iframe document — never the POS DOM. Raw Adsterra
  scripts are still never placed in the parent page. If the live phone
  blanks again, rollback = empty the slot (v1.7.10). Social Bar stays out.
- **v1.7.8** — Banner ad script removed permanently: A/B confirmed — v1.7.6
  (no ad scripts) worked on the owner's phone; v1.7.7 (banner only) blanked
  the content again. The Adsterra loader (bauval.org/22) evidently mounts an
  overlay/styles into the page on the live domain in desktop view. Top slot
  kept (hidden while empty) for a possible future isolated-iframe test;
  no Adsterra scripts ship anymore.
- **v1.7.7** — Banner ad re-added alone in the top slot (320×50 Adsterra
  iframe code, same key as v1.7.2). Social Bar stays removed. Context:
  v1.7.6 (zero ad scripts) restored the site on the owner's phone; this
  retest isolates whether the banner loader alone is safe on the live
  domain in desktop view. If the page blanks again, remove the banner too.
- **v1.7.6** — Diagnosis build: banner ad script also removed from the top
  slot (slot kept, hidden while empty). Live v1.7.5 (Social Bar removed,
  banner kept) still showed a blank content area on the owner's Android
  phone, while the same code renders fine in the Perchance preview —
  removing all ad JS isolates whether an ad loader (active only on the
  real domain) or the desktop-mode zoom causes it. Re-add ads once isolated.
- **v1.7.5** — Removed the Adsterra Social Bar script: on the owner's phone
  (Vercel domain) its injected widget/styles blanked the POS content area
  (header visible, page white below) right after it was added. The 320×50
  banner in the top slot (v1.7.2) is unchanged and stays.
- **v1.7.4** — Desktop is the default view again: one-time migration resets
  any device stuck on an old stored mobile/auto preference
  (`fm_viewmode_default_v2`) back to desktop mode. Explicit choices in
  Settings (Auto/Mobile/Desktop) or `?view=` links still persist afterwards.
- **v1.7.3** — Adsterra Social Bar script embedded at the end of `index.html`
  (user-provided widget code, bauval.org/14/…). CPM-style widget ads; check
  on a phone that widgets do not cover POS buttons (cart/Charge).
- **v1.7.2** — Adsterra 320×50 banner embedded in the top slot
  (`#adsterraTopCtn` below the header): user-provided `atOptions` iframe
  code (key …bace6) inside the slot div. Ad unit is registered for the
  Vercel domain, so the creative serves on the deployed site.
- **v1.7.1** — Adsterra ad slot below the header: empty `#adsterraTopCtn`
  container inserted between the topbar and the main wrap in `index.html`
  (hidden while empty via `.adsterra-top:empty{display:none}`; centered,
  responsive iframe/img). Paste the Adsterra banner code inside that div
  (marked with an HTML comment) to show ads.
- **v1.7.0** — DANSOFT splash screen on load (user-provided `DNSFT_01_.html`):
  animated mascot + DANSOFT wordmark, rising orbs, caption, tap-to-skip,
  auto-hides after 3.2s (7s safety fallback if app JS fails). CSS scoped
  under `#dansoftSplash` with renamed keyframes; logo optimized to
  `src/splash-logo.png` (640px). Replay anytime via `showDansoftSplash()`.
- **v1.6.2** — Pilot cap fix (backend): the developer/owner account
  (`ADMIN_EMAIL`) no longer counts toward the 20-user limit and is never
  blocked by it (`countUsers` excludes it; register + Google callback exempt
  it). So 20 regular users always fit in addition to the developer account;
  `GET /api/health` reports the regular-user count. Verified end-to-end with
  a bundled Worker + mock R2 (developer-first and developer-last orders).
- **v1.6.1** — After logout, the “＋ Add your first product” button now comes back
  everywhere: POS grid empty state (unchanged) and the **Inventory** empty state
  (previously plain text pointing at the toolbar button — now a real button).
  Logout also resets catalogue/inventory filters and force re-renders the grid
  and inventory so the empty states always return.
- **v1.6.0** — Products are per-account only: added products are saved inside the
  signed-in user's own account (cloud sync + a per-account cache on the device),
  and while signed out the POS shows **no products at all** (empty grid/inventory;
  selling needs a login first). Logging out hides the catalogue immediately;
  switching accounts never shows the previous account's products. The old shared
  on-device catalogue is claimed once by the first account that logs in on that
  device (legacy key removed afterwards). Backup restore also requires login and
  writes products into the current account only. Sales/settings storage unchanged.
- **v1.5.2** — Cleaner login dialog + stricter developer visibility: removed the
  account status line (“Backend ready — …”) from the login popup, and the Backend
  configuration section now shows **only** when the current page URL is the
  developer link (`?dev=1`) — it is no longer saved on the device (legacy sticky
  flag cleared on load; Hide button applies to the current page only).
- **v1.5.1** — Google sign-in button now uses the official “Sign in with Google”
  button image (`signin-google.png`, provided by the user; trimmed + resized to
  874×168). Same `accGoogleBtn` handler/flow, own row under Login/Register.
- **v1.5.0** — Product management requires login: Add/Edit/Delete products, CSV
  import, and Reset catalogue are blocked while signed out (prompt opens the login
  modal). Selling/checkout is unchanged; once signed in, managing products also
  works offline (local save + cloud sync when online). Developer-only backend
  configuration is hidden from the account modal; enable it on a device with the
  developer link `?dev=1` (per page load only, never stored). The developer
  section also lists registered users with online/last-seen status (owner account
  only, gated server-side by the `ADMIN_EMAIL` env; presence updates via a
  once-a-minute heartbeat while signed in).
- **v1.4.4** — Added public `terms.html` and `privacy.html` pages (required for Google
  OAuth Branding/publishing: Terms of Service + Privacy Policy URLs). No app behaviour
  change; point Google Auth Platform Branding → App domain at the Vercel URLs.
- **v1.4.3** — Fix Cloudflare Worker build failure: handlers in `functions/api/**`
  imported `_lib.js` with one extra `../`, so Wrangler/esbuild could not resolve the
  module (8 errors) and the Worker never deployed (Vercel frontend updated fine).
  Import paths corrected; bundled with esbuild and handler-tested end-to-end
  (health/register/login/data/upload/img) before release.
- **v1.4.2** — Cloudflare **Worker** deployment support: repo-root `worker.js`
  routes `/api/*` to the same handlers (storage via R2 adapter), `wrangler.jsonc`
  binds R2 `POS_IMAGES`; baked API base now the `workers.dev` origin. Fixes the
  static-only Worker build (assets-only, no backend) seen in build logs.
- **v1.4.1** — Split deployment configured: frontend stays on **Vercel**, backend
  on **Cloudflare** (`BAKED_API_BASE` = Pages origin; `.vercelignore` excludes
  `functions/` from Vercel). OG tags point back at the Vercel URL.
- **v1.4.0** — Backend switched from Supabase to **Cloudflare** (Pages Functions +
  KV + R2): same account/photo features, no keys in the browser; 20-user pilot cap
  enforced server-side. (v1.3.0’s Supabase layer was never deployed.)
- **v1.3.0** — Optional cloud backend (Supabase): register/login via email+password
  or Google, per-user POS data sync, product-photo cloud storage, 20-user pilot cap.
  Local/offline mode unchanged when not configured.
- **v1.2.1** — Default store name is now uppercase **DANSOFT** (existing installs
  stored as “Dansoft” migrate automatically; custom names untouched).
- **v1.2.0** — Share-preview (OG/Twitter) metadata using the Dansoft POS artwork:
  wide 1200×630 (`og-image.jpg`, desktop) + square 1200×1200 (`og-image-square.jpg`,
  mobile) variants; Perchance `$meta.image` points at the hosted wide image.
- **v1.1.1** — Header fix: Settings button no longer wraps to its own row when the
  version label widened the brand (desktop header is now nowrap; tabs scroll if needed).
- **v1.1.0** — Centered empty-catalogue state (icon removed); removed the redundant
  "Add" button beside Scanner (barcode Enter still adds); tax is OFF by default
  (0% — enable any rate in Settings / Inventory Tax %).
- **v1** — First GitHub/Vercel deployment (Dansoft rebrand, empty deploy catalogue).

## File layout
- `main.pjs` — `$meta` + `kv` import + store defaults.
- `src/logo.png` — header logo (512px wide, transparent bg; Dansoft cat
  artwork, edge-connected white flood-filled so enclosed whites incl. the
  white "DAN" lettering survive on the black header). Rebuilt from the
  user-supplied artwork by flood-filling white connected to the image border;
  re-run that recipe if the artwork changes.
- `src/scan-camera.png`, `src/scan-device.png` — scanner picker photos
  (user uploads, white backgrounds flood-filled to transparent, ~300KB each).
  Camera option shows phone/tablet/webcam scanning; device option shows the
  handheld gun. Interior whites (QR code, barcode label) were enclosed, so
  only the edge-connected background was removed.
- `index.html` — app shell (header, tabs, modals, print area) + local
  `<script>` includes from `src/vendor/` (offline-safe).
- `src/vendor/` — vendored JS: qrcodejs 1.0.0, JsBarcode 3.8.0,
  html5-qrcode 2.3.8 (copies of the pinned CDN builds).
- `src/styles.css` — all styling + print CSS.
- `src/app.js` — all logic (classic script, globals via `root` for kv).

## Persistence
Dual-write storage wrapper in `src/app.js` (`Store` object):
- Primary: `localStorage` keys `fm_products_v1`, `fm_sales_v1`, `fm_settings_v1`,
  `fm_holds_v1`, `fm_seq_v1` (fast, synchronous).
- Backup/sync: `root.kv.store` (`kv-plugin`) when available — loaded on boot,
  written through on every save. Survives IndexedDB-capable browsers with larger quota.

If kv is missing/blocked the app still works on localStorage alone.

## Barcode details
- Product SKUs are 12-digit numeric strings → render as CODE128 by default
  (works for any value). EAN-13/UPC-A offered in the generator with validation
  + auto check-digit computation.
- Rendering via JsBarcode CDN (`JsBarcode.all.min.js`). If CDN blocked, a built-in
  canvas fallback draws pseudo-bars so labels/receipts still print.
- Scanning: Camera Scanner via vendored html5-qrcode (environment camera) OR
  Barcode Device Scanner for USB/Bluetooth handheld (keyboard wedge) with its
  own capture panel, pair-on-first-scan status, and test-scan button. A global
  fast-typing detector also routes wedge scans through the scan pipeline, and
  the checkout/barcode inputs accept typed codes. Scanner choice persists in
  `fm_scanmode_v1`. Camera Scanner defaults to the **front** camera
  (`facingMode:"user"`, mirrored preview) with Front/Rear toggle buttons
  (`camFrontBtn`/`camBackBtn`); the choice persists in `fm_camfacing_v1`
  (`environment` = rear) and auto-falls back to the other camera if the
  requested one is unavailable. All JS libs (qrcode, JsBarcode, html5-qrcode) are vendored
  under `src/vendor/` — no CDN needed, works fully offline.

## Printing
- Receipt: 80mm `.receipt` layout rendered into `#printAreaEl`, printed with
  `@media print` CSS that hides the app and shows only the receipt.
- Labels: 3-column label sheet in `#printAreaEl` with `.label-sheet` grid.
  Exactly **one barcode per item** — ticking an item prints a single label
  for it, regardless of cart quantity or repeated scans.

## Rebuild / maintenance notes
- No build step. Edit `src/*.js/css` + `index.html` directly; preview updates on reload.
- Seed catalogue lives in `seedProducts()` inside `src/app.js` — it now holds
  the store's own products (with photos embedded), so fresh devices open with
  the real catalogue. Bump storage keys (`_v2`) if the schema changes.
- **Deploy zip variant:** the GitHub/Vercel zip is built with an EMPTY seed
  catalogue (`SEED_PHOTOS={}` + `seedProducts()` returns `[]`, parse-checked)
  so each deployer adds their own products; the generator `src/app.js` keeps
  the 9 Resto Bar seeds. Re-apply that transform on every deploy-zip rebuild.
  First-run empty states (POS "Add your first product" CTA, Inventory hint)
  are in the shared app code.
- CDN pins: jsbarcode@3.8.0, html5-qrcode@2.3.8. If swapping versions, re-test
  generator + scanner on desktop and a phone viewport (390x844).
