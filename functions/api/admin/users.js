// Developer-only user list: registered accounts + last-seen (online) status.
// Access: signed-in user whose email matches env ADMIN_EMAIL (owner account).
// Last-seen is recorded in _lib.getAuthUser (every authenticated request) and
// at login/register/Google sign-in, under key "seen:<uid>" (epoch ms).
import { kv, json, onRequestOptions, normalizeEmail, getAuthUser, kvMissing, applyAccessTransition, isAdminEmail } from "../../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { request, env } = context;
  const store = kv(env);
  if (!store) return kvMissing();
  if (!env.ADMIN_EMAIL) {
    return json({ error: "Developer user list is not configured (ADMIN_EMAIL missing on server)" }, 500);
  }
  const me = await getAuthUser(request, env);
  if (!me) return json({ error: "Not logged in" }, 401);
  if (normalizeEmail(me.email) !== normalizeEmail(env.ADMIN_EMAIL)) {
    return json({ error: "Developer (owner) account only" }, 403);
  }

  const users = [];
  let cursor = undefined;
  let pages = 0;
  do {
    const r = await store.list({ prefix: "user:", cursor });
    for (const k of r.keys || []) {
      try {
        const raw = await store.get(k.name);
        if (!raw) continue;
        const u = JSON.parse(raw);
        /* apply due auto-transitions so the pill shows the true current status
           (pending --24h--> ended --60min--> revoked; paid never auto-ends) */
        const eff = await applyAccessTransition(env, u);
        const seenRaw = await store.get("seen:" + u.id);
        const lastSeen = seenRaw ? Number(seenRaw) || null : null;
        /* nickname + store name live in the user's POS settings (data:<uid>) — whitelisted fields only, never credentials */
        let nickname = "", storeName = "";
        try {
          const rawD = await store.get("data:" + u.id);
          if (rawD) {
            const st = (JSON.parse(rawD).data || {}).settings || {};
            nickname = String(st.cashierNickname || "");
            storeName = String(st.storeName || "");
          }
        } catch (e) {}
        users.push({
          email: u.email,
          /* boolean only — lets the frontend exempt the developer row from countdowns */
          admin: isAdminEmail(env, u.email),
          provider: u.provider || (u.googleSub ? "google" : "email"),
          createdAt: u.createdAt || null,
          lastSeen,
          online: !!(lastSeen && Date.now() - lastSeen < 90000),
          nickname,
          storeName,
          access: eff.access,
          accessAt: eff.accessAt,
          endedAt: eff.endedAt,
        });
      } catch (e) {}
    }
    cursor = r.list_complete ? null : r.cursor;
    pages++;
  } while (cursor && pages < 25);

  users.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  return json({ ok: true, count: users.length, serverNow: Date.now(), users });
}
