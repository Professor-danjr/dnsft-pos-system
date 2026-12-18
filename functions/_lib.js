// Shared helpers for Cloudflare Pages Functions backend.
// Registration is unlimited (the USER # cap method was removed in v1.14.0);
// env.ADMIN_EMAIL marks the developer/owner account (Developer tab access).
// Access lifecycle (v1.16.0): a non-paid account starts Pending/Testing,
// auto-ends 24h after its pending clock starts, and is auto-revoked 60
// minutes after that end — unless the developer marks it paid (paid never
// auto-ends). Transitions are applied lazily on reads (no cron).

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

export function normalizeAccess(a) {
  const v = String(a || "pending").trim().toLowerCase();
  return v === "paid" || v === "ended" || v === "revoked" ? v : "pending";
}

export const ACCESS_PENDING_MS = 24 * 3600 * 1000; /* testing window for non-paid accounts */
export const ACCESS_ENDED_GRACE_MS = 60 * 60 * 1000; /* ended -> auto-revoked after 60 min */

/* Compute the effective access status at `nowMs` (pure, no writes).
   - paid / revoked: never changes on its own.
   - pending: ends ACCESS_PENDING_MS after accessAt; endedAt is pinned to that
     deadline (not detection time), so a user returning after 25h lands
     directly on revoked.
   - ended: revoked ACCESS_ENDED_GRACE_MS after endedAt (manual END included).
   - legacy records (no access field) and pending records without accessAt
     are stamped pending starting now — they get a full testing window from
     first post-upgrade read instead of ending instantly.
   - the developer/admin account is exempt. */
export function effectiveAccess(user, env, nowMs) {
  const now = typeof nowMs === "number" ? nowMs : Date.now();
  const u = user || {};
  let access = normalizeAccess(u.access);
  let accessAt = typeof u.accessAt === "number" && u.accessAt > 0 ? u.accessAt : null;
  let endedAt = typeof u.endedAt === "number" && u.endedAt > 0 ? u.endedAt : null;
  if (isAdminEmail(env, u.email || "")) return { access, accessAt, endedAt, changed: false };
  let changed = false;
  if (u.access === undefined || u.access === null) {
    if (!accessAt) { accessAt = now; changed = true; }
    return { access: "pending", accessAt, endedAt: null, changed };
  }
  if (access === "pending") {
    if (!accessAt) { accessAt = now; changed = true; }
    else if (now >= accessAt + ACCESS_PENDING_MS) {
      endedAt = accessAt + ACCESS_PENDING_MS;
      access = "ended";
      accessAt = endedAt;
      changed = true;
      if (now >= endedAt + ACCESS_ENDED_GRACE_MS) {
        access = "revoked";
        accessAt = endedAt + ACCESS_ENDED_GRACE_MS;
      }
    }
  } else if (access === "ended") {
    if (!endedAt) endedAt = accessAt;
    if (endedAt && now >= endedAt + ACCESS_ENDED_GRACE_MS) {
      access = "revoked";
      accessAt = endedAt + ACCESS_ENDED_GRACE_MS;
      changed = true;
    } else if (!endedAt) {
      endedAt = now;
      accessAt = now;
      changed = true;
    }
  }
  return { access, accessAt, endedAt, changed };
}

/* Apply (and best-effort persist) any due auto-transition on a user record.
   Mutates the record when a transition is persisted. Returns the effective
   status either way, so reads stay truthful even if the write fails. */
export async function applyAccessTransition(env, user) {
  const eff = effectiveAccess(user, env);
  if (eff.changed && user && user.email) {
    try {
      const store = kv(env);
      if (store) {
        user.access = eff.access;
        user.accessAt = eff.accessAt;
        if (eff.endedAt) user.endedAt = eff.endedAt; else delete user.endedAt;
        await store.put("user:" + normalizeEmail(user.email), JSON.stringify(user));
      }
    } catch (e) {}
  }
  return eff;
}

export async function getAuthUser(request, env) {
  if (!hasStore(env) || !env.AUTH_SECRET) return null;
  const m = String(request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const payload = await verifyToken(env.AUTH_SECRET, m[1].trim());
  if (!payload || !payload.sub) return null;
  try { var st = kv(env); if (st) await st.put("seen:" + payload.sub, String(Date.now())); } catch (e) {}
  /* fresh access status from the user record (developer tab: PAID/END/REMOVE),
     with due auto-transitions applied: pending --24h--> ended --60min--> revoked */
  let access = "pending", accessAt = null, endedAt = null;
  try {
    const st2 = kv(env);
    const raw = st2 && payload.email ? await st2.get("user:" + payload.email) : null;
    if (raw) {
      const u = JSON.parse(raw);
      const eff = await applyAccessTransition(env, u);
      access = eff.access;
      accessAt = eff.accessAt;
      endedAt = eff.endedAt;
    }
  } catch (e) {}
  return { id: payload.sub, email: payload.email || "", admin: isAdminEmail(env, payload.email || ""), access, accessAt, endedAt };
}

export function kvMissing() {
  return json({ error: "Backend storage not configured (bind POS_KV or POS_IMAGES)" }, 500);
}

export function secretMissing() {
  return json({ error: "Server secret not configured (AUTH_SECRET missing)" }, 500);
}
