// Developer-only pilot registration cap control (Developer → Controls → USER #).
// GET returns the current cap + registered regular-user count;
// POST {limit} sets it (0 = closed to new regular registrations).
// The developer/owner account is never counted and never blocked.
import { kv, json, onRequestOptions, normalizeEmail, getAuthUser, kvMissing, countUsers, getUserLimit, setUserLimit, USER_LIMIT } from "../../_lib.js";

export { onRequestOptions };

async function guard(request, env) {
  const store = kv(env);
  if (!store) return { err: kvMissing() };
  if (!env.ADMIN_EMAIL) return { err: json({ error: "USER # control is not configured (ADMIN_EMAIL missing on server)" }, 500) };
  const me = await getAuthUser(request, env);
  if (!me) return { err: json({ error: "Not logged in" }, 401) };
  if (normalizeEmail(me.email) !== normalizeEmail(env.ADMIN_EMAIL)) return { err: json({ error: "Developer (owner) account only" }, 403) };
  return { store };
}

async function snapshot(env) {
  const limit = await getUserLimit(env);
  let users = null;
  try { users = await countUsers(env); } catch (e) {}
  return { ok: true, limit, defaultLimit: USER_LIMIT, users, registerOpen: users === null ? null : users < limit };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const g = await guard(request, env);
  if (g.err) return g.err;
  return json(await snapshot(env));
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const g = await guard(request, env);
  if (g.err) return g.err;
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const limit = Number(body && body.limit);
  if (!Number.isInteger(limit) || limit < 0 || limit > 100000) {
    return json({ error: "Limit must be a whole number between 0 and 100000" }, 400);
  }
  await setUserLimit(env, limit);
  return json(await snapshot(env));
}
