// Shared helpers for Cloudflare Pages Functions backend.
// Pilot limit: only the first USER_LIMIT accounts may register. The
// developer/owner account (env.ADMIN_EMAIL) is never counted toward the
// limit and is never blocked by it, so USER_LIMIT regular users always fit.
export const USER_LIMIT = 20;

export function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

export const onRequestOptions = async () =>
  new Response(null, { status: 204, headers: corsHeaders() });

export function normalizeEmail(e) {
  return String(e || "").trim().toLowerCase();
}

export function adminEmail(env) {
  return env && env.ADMIN_EMAIL ? normalizeEmail(env.ADMIN_EMAIL) : "";
}

export function isAdminEmail(env, email) {
  const a = adminEmail(env);
  return !!a && normalizeEmail(email) === a;
}

export function randomHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64urlEncode(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

// HS256 JWT sign/verify (stateless session token, sent as Authorization: Bearer)
export async function signToken(secret, payload) {
  const head = b64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64urlEncode(JSON.stringify(payload));
  const data = head + "." + body;
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return data + "." + b64urlEncode(sig);
}

export async function verifyToken(secret, token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const data = parts[0] + "." + parts[1];
    const key = await hmacKey(secret);
    const expected = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
    if (b64urlEncode(expected) !== parts[2]) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
    if (!payload.exp || Date.now() > payload.exp * 1000) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

export function tokenForUser(secret, user) {
  const now = Math.floor(Date.now() / 1000);
  return signToken(secret, { sub: user.id, email: user.email, iat: now, exp: now + 7 * 24 * 3600 });
}

// Password hash: HMAC-SHA256 with the server secret as pepper + per-user random salt.
export async function hashPassword(secret, salt, password) {
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(salt + ":" + password));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Storage adapter: prefer KV when bound (Cloudflare Pages), else fall back to
// the R2 bucket (Worker deployment) with a KV-compatible interface.
export function kv(env) {
  if (!env) return null;
  if (env.POS_KV) return env.POS_KV;
  if (env.POS_IMAGES) {
    const b = env.POS_IMAGES;
    return {
      async get(key) { const o = await b.get(key); return o ? await o.text() : null; },
      async put(key, value) { await b.put(key, value); },
      async delete(key) { await b.delete(key); },
      async list(opts = {}) {
        const r = await b.list({ prefix: opts.prefix, cursor: opts.cursor });
        return {
          keys: (r.objects || []).map((o) => ({ name: o.key })),
          list_complete: !r.truncated,
          cursor: r.cursor,
        };
      },
    };
  }
  return null;
}

export function hasStore(env) {
  return !!(env && (env.POS_KV || env.POS_IMAGES));
}

export async function countUsers(env) {
  const store = kv(env);
  if (!store) return 0;
  const adminKey = adminEmail(env) ? "user:" + adminEmail(env) : null; /* developer/owner account is not counted */
  let count = 0;
  let cursor = undefined;
  do {
    const r = await store.list({ prefix: "user:", cursor });
    count += r.keys.filter((k) => k.name !== adminKey).length;
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return count;
}

/* Pilot cap is developer-configurable (Developer → Controls → USER #):
   the stored "config:userlimit" override wins over the USER_LIMIT
   default; the developer account is never counted or blocked. */
export async function getUserLimit(env) {
  try {
    const st = kv(env);
    if (st) {
      const raw = await st.get("config:userlimit");
      const n = Number(raw);
      if (raw !== null && raw !== undefined && raw !== "" && Number.isInteger(n) && n >= 0 && n <= 100000) return n;
    }
  } catch (e) {}
  return USER_LIMIT;
}

export async function setUserLimit(env, n) {
  const st = kv(env);
  if (!st) return false;
  await st.put("config:userlimit", String(n));
  return true;
}

export async function getAuthUser(request, env) {
  if (!hasStore(env) || !env.AUTH_SECRET) return null;
  const m = String(request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const payload = await verifyToken(env.AUTH_SECRET, m[1].trim());
  if (!payload || !payload.sub) return null;
  try { var st = kv(env); if (st) await st.put("seen:" + payload.sub, String(Date.now())); } catch (e) {}
  return { id: payload.sub, email: payload.email || "", admin: isAdminEmail(env, payload.email || "") };
}

export function kvMissing() {
  return json({ error: "Backend storage not configured (bind POS_KV or POS_IMAGES)" }, 500);
}

export function secretMissing() {
  return json({ error: "Server secret not configured (AUTH_SECRET missing)" }, 500);
}
