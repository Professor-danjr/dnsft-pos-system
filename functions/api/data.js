import { kv, json, onRequestOptions, getAuthUser, kvMissing, secretMissing } from "../../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();
  const user = await getAuthUser(request, env);
  if (!user) return json({ error: "Not logged in" }, 401);
  const raw = await kv(env).get("data:" + user.id);
  if (!raw) return json({ data: null, updated_at: null });
  try {
    const env2 = JSON.parse(raw);
    return json({ data: env2.data, updated_at: env2.updated_at || null });
  } catch (e) {
    return json({ data: null, updated_at: null });
  }
}

export async function onRequestPut(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();
  const user = await getAuthUser(request, env);
  if (!user) return json({ error: "Not logged in" }, 401);

  let body = {};
  try { body = await request.json(); } catch (e) {}
  if (!body || typeof body !== "object" || !("data" in body)) {
    return json({ error: "Missing data" }, 400);
  }
  const payload = JSON.stringify({ data: body.data, updated_at: new Date().toISOString() });
  if (payload.length > 20 * 1024 * 1024) {
    return json({ error: "Data too large for cloud storage (over 20MB). Use Backup data (JSON) instead." }, 413);
  }
  await kv(env).put("data:" + user.id, payload);
  const saved = JSON.parse(payload);
  return json({ ok: true, updated_at: saved.updated_at });
}
