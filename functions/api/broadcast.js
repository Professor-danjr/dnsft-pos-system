// Developer broadcast pop-up: owner deploys a popup shown to site visitors.
// GET  /api/broadcast (public)  -> current message or {active:false}
// POST /api/broadcast (owner)   -> deploy/update the message
// DELETE /api/broadcast (owner) -> clear the message
// Stored under key "broadcast:current" as JSON.
import { kv, json, onRequestOptions, getAuthUser, isAdminEmail, adminEmail, randomHex, kvMissing } from "../_lib.js";

export { onRequestOptions };

const KEY = "broadcast:current";

function cleanStr(v, max) {
  return String(v == null ? "" : v).slice(0, max);
}

function publicView(b) {
  if (!b || !b.active) return { active: false };
  return {
    active: true,
    id: b.id || "",
    title: b.title || "",
    message: b.message || "",
    btn1: b.btn1 || "",
    btn2: b.btn2 || "",
    mode: b.mode === "one-time" ? "one-time" : "every-open",
    nonCancelable: !!b.nonCancelable,
    updatedAt: b.updatedAt || null,
  };
}

async function readBroadcast(env) {
  const store = kv(env);
  if (!store) return null;
  try {
    const raw = await store.get(KEY);
    if (!raw) return { active: false };
    return publicView(JSON.parse(raw));
  } catch (e) {
    return { active: false };
  }
}

async function requireDeveloper(request, env) {
  if (!adminEmail(env)) return { error: json({ error: "Developer account is not configured (ADMIN_EMAIL missing on server)" }, 500) };
  const me = await getAuthUser(request, env);
  if (!me) return { error: json({ error: "Not logged in" }, 401) };
  if (!isAdminEmail(env, me.email)) return { error: json({ error: "Developer (owner) account only" }, 403) };
  return { me };
}

export async function onRequestGet(context) {
  const { env } = context;
  if (!kv(env)) return kvMissing();
  const b = await readBroadcast(env);
  return json(b && b.active ? b : { active: false });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const store = kv(env);
  if (!store) return kvMissing();
  const dev = await requireDeveloper(request, env);
  if (dev.error) return dev.error;

  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: "Invalid JSON body" }, 400); }

  const title = cleanStr(body.title, 80);
  const message = cleanStr(body.message, 1000);
  if (!title && !message) return json({ error: "Title or Message is required" }, 400);

  const rec = {
    active: true,
    id: randomHex(6) + "-" + Date.now().toString(36),
    title,
    message,
    btn1: cleanStr(body.btn1, 40),
    btn2: cleanStr(body.btn2, 40),
    mode: body.mode === "one-time" ? "one-time" : "every-open",
    nonCancelable: !!body.nonCancelable,
    updatedAt: Date.now(),
  };
  await store.put(KEY, JSON.stringify(rec));
  return json(publicView(rec));
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  const store = kv(env);
  if (!store) return kvMissing();
  const dev = await requireDeveloper(request, env);
  if (dev.error) return dev.error;
  await store.put(KEY, JSON.stringify({ active: false }));
  return json({ active: false });
}
