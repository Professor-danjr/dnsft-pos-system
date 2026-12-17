import { kv, json, onRequestOptions, randomHex, kvMissing } from "../../../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.GOOGLE_CLIENT_ID) {
    return json({ error: "Google sign-in is not configured yet (GOOGLE_CLIENT_ID missing)" }, 500);
  }
  const url = new URL(request.url);
  const originParam = url.searchParams.get("origin") || url.origin;
  let origin = url.origin;
  try {
    const o = new URL(originParam);
    origin = o.origin + o.pathname.replace(/\/$/, "");
  } catch (e) {}

  const state = randomHex(16);
  await kv(env).put("gstate:" + state, origin, { expirationTtl: 600 });

  const redirectUri = url.origin + "/api/auth/google/callback";
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });
  return Response.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString(), 302);
}
