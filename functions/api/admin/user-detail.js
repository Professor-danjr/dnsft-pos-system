// Developer-only preview of one user's POS setup + data summary.
// Access: signed-in user whose email matches env ADMIN_EMAIL (owner account).
// NEVER returns credentials: the user record is whitelisted to
// email/provider/createdAt, settings are whitelisted (voidPin and any
// pin/pass/token/secret-like keys are stripped), sales are summarized
// (no per-receipt customer names or payment references), and product
// photos pass through only as http(s) URLs (data URLs become a flag).
import { kv, json, onRequestOptions, normalizeEmail, getAuthUser, kvMissing } from "../../_lib.js";

export { onRequestOptions };

const SAFE_SETTINGS = ["storeName", "address", "phone", "taxRate", "currency", "footer", "cashier", "cashierNickname"];
const SENSITIVE_KEY = /pin|pass|token|secret|auth/i;

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function str(v, max) { return String(v == null ? "" : v).slice(0, max || 200); }

function safeSettings(st) {
  const out = {};
  if (!st || typeof st !== "object") return out;
  for (const k of SAFE_SETTINGS) {
    if (st[k] === undefined) continue;
    if (Array.isArray(st[k])) out[k] = st[k].slice(0, 50).map((x) => str(x, 80));
    else if (typeof st[k] === "string") out[k] = str(st[k], 2000);
    else out[k] = st[k];
  }
  if (Array.isArray(st.cashiers)) out.cashiers = st.cashiers.slice(0, 50).map((x) => str(x, 80));
  for (const k of Object.keys(st)) {
    if (SAFE_SETTINGS.includes(k) || k === "cashiers") continue;
    if (SENSITIVE_KEY.test(k)) continue; // voidPin and future credential-like keys stay out
    const v = st[k];
    if (typeof v === "string") out[k] = str(v, 500);
    else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number")) out[k] = v.slice(0, 50);
  }
  return out;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const store = kv(env);
  if (!store) return kvMissing();
  if (!env.ADMIN_EMAIL) {
    return json({ error: "Developer user preview is not configured (ADMIN_EMAIL missing on server)" }, 500);
  }
  const me = await getAuthUser(request, env);
  if (!me) return json({ error: "Not logged in" }, 401);
  if (normalizeEmail(me.email) !== normalizeEmail(env.ADMIN_EMAIL)) {
    return json({ error: "Developer (owner) account only" }, 403);
  }

  const email = normalizeEmail(new URL(request.url).searchParams.get("email") || "");
  if (!email) return json({ error: "Missing email" }, 400);

  let u = null;
  try { const raw = await store.get("user:" + email); if (raw) u = JSON.parse(raw); } catch (e) {}
  if (!u || !u.id) return json({ error: "User not found" }, 404);

  let lastSeen = null;
  try { const seenRaw = await store.get("seen:" + u.id); lastSeen = seenRaw ? Number(seenRaw) || null : null; } catch (e) {}

  let data = {};
  let updatedAt = null;
  try {
    const rawD = await store.get("data:" + u.id);
    if (rawD) {
      const env2 = JSON.parse(rawD);
      data = (env2 && env2.data) || {};
      updatedAt = (env2 && env2.updated_at) || null;
    }
  } catch (e) {}

  const productsAll = Array.isArray(data.products) ? data.products : [];
  const products = productsAll.slice(0, 300).map((p) => {
    const photo = typeof (p && p.photo) === "string" ? p.photo : "";
    return {
      sku: str(p && p.sku, 40),
      name: str(p && p.name, 120),
      cat: str(p && p.cat, 60),
      price: num(p && p.price),
      cost: num(p && p.cost),
      stock: num(p && p.stock),
      unit: str(p && p.unit, 20),
      low: num(p && p.low),
      emoji: str(p && p.emoji, 8),
      badgeText: str(p && p.badgeText, 20),
      badgeColor: str(p && p.badgeColor, 20),
      hasPhoto: !!photo,
      photoUrl: /^https?:\/\//i.test(photo) ? photo.slice(0, 500) : null,
    };
  });

  const salesAll = Array.isArray(data.sales) ? data.sales : [];
  let collected = 0;
  for (const s of salesAll) if (s && !s.voided) collected += num(s.total);
  const recentSales = salesAll.slice(0, 25).map((s) => ({
    id: str(s && s.id, 30),
    ts: num(s && s.ts) || null,
    total: num(s && s.total),
    payMethod: str(s && s.payMethod, 30),
    cashier: str(s && s.cashier, 60),
    items: Array.isArray(s && s.items) ? s.items.length : 0,
    voided: !!(s && s.voided),
  }));

  const holdsAll = Array.isArray(data.holds) ? data.holds : [];
  const holds = holdsAll.slice(0, 10).map((h) => ({
    time: num(h && h.time) || null,
    items: Array.isArray(h && h.cart) ? h.cart.length : 0,
  }));

  const sh = data.shifts && typeof data.shifts === "object" ? data.shifts : {};
  const shiftCurrent = sh.current ? {
    openedAt: num(sh.current.openedAt) || null,
    opening: num(sh.current.opening),
    cashier: str(sh.current.cashier, 60),
  } : null;
  const shiftHistory = (Array.isArray(sh.history) ? sh.history : []).slice(0, 10).map((r) => ({
    id: str(r && r.id, 30),
    cashier: str(r && r.cashier, 60),
    openedAt: num(r && r.openedAt) || null,
    closedAt: num(r && r.closedAt) || null,
    opening: num(r && r.opening),
    cashSales: num(r && r.cashSales),
    expected: num(r && r.expected),
    counted: num(r && r.counted),
    diff: num(r && r.diff),
  }));

  const fullMode = new URL(request.url).searchParams.get("full") === "1";
  if (fullMode) {
    /* Full POS data for the developer UI preview (renders the real
       Checkout/Inventory/Barcodes/Dashboard/Reports views). Settings are
       still whitelisted (no voidPin); sales keep items/totals for reports
       but drop customer names and payment references; photos pass as
       http(s) URLs or small data: URLs (<=200KB) only. */
    const photoOf = (p) => {
      const ph = typeof (p && p.photo) === "string" ? p.photo : "";
      if (!ph) return null;
      if (/^https?:\/\//i.test(ph)) return ph.slice(0, 500);
      if (ph.startsWith("data:image/") && ph.length <= 200000) return ph;
      return null;
    };
    const fullProducts = productsAll.map((p) => ({
      id: str(p && p.id, 40), sku: str(p && p.sku, 40), name: str(p && p.name, 200),
      cat: str(p && p.cat, 60), price: num(p && p.price), cost: num(p && p.cost),
      stock: num(p && p.stock), unit: str(p && p.unit, 20), low: num(p && p.low),
      emoji: str(p && p.emoji, 8), photo: photoOf(p),
      badgeText: str(p && p.badgeText, 20), badgeColor: str(p && p.badgeColor, 20),
    }));
    const fullSales = salesAll.slice(0, 500).map((s) => ({
      id: str(s && s.id, 30), ts: num(s && s.ts) || null,
      subtotal: num(s && s.subtotal), discount: num(s && s.discount), discType: str(s && s.discType, 20),
      tax: num(s && s.tax), total: num(s && s.total), payMethod: str(s && s.payMethod, 30),
      tendered: num(s && s.tendered), change: num(s && s.change),
      cashier: str(s && s.cashier, 60), shiftId: str(s && s.shiftId, 40), voided: !!(s && s.voided),
      items: (Array.isArray(s && s.items) ? s.items : []).slice(0, 100).map((it) => ({
        sku: str(it && it.sku, 40), name: str(it && it.name, 120), price: num(it && it.price),
        cost: num(it && it.cost), qty: num(it && it.qty), emoji: str(it && it.emoji, 8),
      })),
    }));
    const fullHolds = holdsAll.map((h) => ({
      id: str(h && h.id, 40), time: num(h && h.time) || null,
      cart: (Array.isArray(h && h.cart) ? h.cart : []).slice(0, 100).map((c) => ({ sku: str(c && c.sku, 40), qty: num(c && c.qty) })),
      discount: (h && h.discount && typeof h.discount === "object") ? { type: str(h.discount.type, 10), value: num(h.discount.value) } : { type: "pct", value: 0 },
    }));
    return json({
      ok: true,
      fullMode: true,
      user: {
        email: u.email,
        provider: u.provider || (u.googleSub ? "google" : "email"),
        createdAt: u.createdAt || null,
        lastSeen,
        online: !!(lastSeen && Date.now() - lastSeen < 90000),
      },
      settings: safeSettings(data.settings || {}),
      full: {
        settings: safeSettings(data.settings || {}),
        products: fullProducts,
        sales: fullSales,
        salesTruncated: salesAll.length > 500,
        holds: fullHolds,
        shifts: (data.shifts && typeof data.shifts === "object") ? data.shifts : { current: null, history: [] },
        seq: (data.seq === undefined ? null : data.seq),
      },
      updatedAt,
    });
  }

  return json({
    ok: true,
    user: {
      email: u.email,
      provider: u.provider || (u.googleSub ? "google" : "email"),
      createdAt: u.createdAt || null,
      lastSeen,
      online: !!(lastSeen && Date.now() - lastSeen < 90000),
    },
    settings: safeSettings(data.settings || {}),
    productsTotal: productsAll.length,
    products,
    salesTotal: salesAll.length,
    salesCollected: Math.round(collected * 100) / 100,
    recentSales,
    holdsCount: holdsAll.length,
    holds,
    shiftCurrent,
    shiftHistory,
    seq: (data.seq === undefined ? null : data.seq),
    updatedAt,
  });
}
