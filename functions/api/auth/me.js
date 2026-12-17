import { kv, json, onRequestOptions, getAuthUser, kvMissing, secretMissing } from "../../../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();
  const user = await getAuthUser(request, env);
  if (!user) return json({ error: "Not logged in" }, 401);
  return json({ user });
}
