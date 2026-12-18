import { kv, json, onRequestOptions, normalizeEmail, hashPassword, tokenForUser, isAdminEmail, kvMissing, secretMissing, applyAccessTransition } from "../../_lib.js";

export { onRequestOptions };

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();

  let body = {};
  try { body = await request.json(); } catch (e) {}
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  if (!email || !password) return json({ error: "Enter email and password" }, 400);

  const raw = await kv(env).get("user:" + email);
  if (!raw) return json({ error: "Account not found. Please register first." }, 401);
  const user = JSON.parse(raw);
  if (!user.passHash || !user.salt) return json({ error: "This account uses Google sign-in. Use Continue with Google." }, 401);

  const attempt = await hashPassword(env.AUTH_SECRET, user.salt, password);
  if (attempt !== user.passHash) return json({ error: "Incorrect password" }, 401);

  try { await kv(env).put("seen:" + user.id, String(Date.now())); } catch (e) {}
  /* surface the effective (auto-transitioned) access in the login payload too */
  const eff = await applyAccessTransition(env, user);
  const token = await tokenForUser(env.AUTH_SECRET, user);
  return json({ token, user: { id: user.id, email: user.email, admin: isAdminEmail(env, user.email), access: eff.access, accessAt: eff.accessAt } });
}
