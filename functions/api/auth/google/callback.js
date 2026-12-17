import { kv, json, onRequestOptions, normalizeEmail, randomHex, countUsers, isAdminEmail, tokenForUser, getUserLimit, kvMissing, secretMissing } from "../../../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return json({ error: "Google sign-in is not configured yet" }, 500);
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return json({ error: "Missing code or state" }, 400);

  const origin = (await kv(env).get("gstate:" + state)) || env.APP_ORIGIN || "https://dnsft-pos-system.vercel.app";
  await kv(env).delete("gstate:" + state);
  const fail = (msg) => Response.redirect(origin + "/#cloudloginerror=" + encodeURIComponent(msg), 302);

  try {
    const redirectUri = url.origin + "/api/auth/google/callback";
    const tokRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }).toString(),
    });
    const tok = await tokRes.json();
    if (!tok.access_token) return fail("Google token exchange failed");

    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + tok.access_token },
    });
    const info = await infoRes.json();
    const email = normalizeEmail(info.email);
    if (!email || !info.sub) return fail("Google account has no email");

    let user = null;
    const byEmail = await kv(env).get("user:" + email);
    if (byEmail) {
      user = JSON.parse(byEmail);
    } else {
      const count = await countUsers(env);
      const limit = await getUserLimit(env);
      if (!isAdminEmail(env, email) && count >= limit) return fail("Registration closed — pilot limit of " + limit + " users reached");
      user = {
        id: crypto.randomUUID(),
        email,
        googleSub: String(info.sub),
        provider: "google",
        createdAt: new Date().toISOString(),
      };
      await kv(env).put("user:" + email, JSON.stringify(user));
    }
    if (!user.googleSub) {
      user.googleSub = String(info.sub);
      await kv(env).put("user:" + email, JSON.stringify(user));
    }
    await kv(env).put("userid:" + user.id, email);
    try { await kv(env).put("seen:" + user.id, String(Date.now())); } catch (e) {}

    const token = await tokenForUser(env.AUTH_SECRET, user);
    return Response.redirect(origin + "/#cloudtoken=" + token, 302);
  } catch (e) {
    return fail("Google sign-in failed");
  }
}
