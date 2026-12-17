import { kv, json, onRequestOptions, normalizeEmail, randomHex, hashPassword, countUsers, isAdminEmail, tokenForUser, getUserLimit, kvMissing, secretMissing } from "../../_lib.js";

export { onRequestOptions };

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();

  let body = {};
  try { body = await request.json(); } catch (e) {}
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Please enter a valid email address" }, 400);
  if (password.length < 6) return json({ error: "Password must be at least 6 characters" }, 400);

  const existing = await kv(env).get("user:" + email);
  if (existing) return json({ error: "This email is already registered. Please login." }, 409);

  const count = await countUsers(env);
  const limit = await getUserLimit(env);
  if (!isAdminEmail(env, email) && count >= limit) {
    return json({ error: "Registration closed — pilot limit of " + limit + " users reached" }, 403);
  }

  const salt = randomHex(16);
  const passHash = await hashPassword(env.AUTH_SECRET, salt, password);
  const user = {
    id: crypto.randomUUID(),
    email,
    passHash,
    salt,
    provider: "email",
    createdAt: new Date().toISOString(),
  };
  await kv(env).put("user:" + email, JSON.stringify(user));
  await kv(env).put("userid:" + user.id, email);
  try { await kv(env).put("seen:" + user.id, String(Date.now())); } catch (e) {}

  const token = await tokenForUser(env.AUTH_SECRET, user);
  return json({ token, user: { id: user.id, email: user.email, admin: isAdminEmail(env, user.email) } }, 201);
}
