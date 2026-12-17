import { kv, json, onRequestOptions, countUsers, getUserLimit, kvMissing } from "../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { env } = context;
  if (!kv(env)) return kvMissing();
  let users = null;
  try { users = await countUsers(env); } catch (e) {}
  const limit = await getUserLimit(env);
  return json({
    ok: true,
    users,
    limit,
    registerOpen: users === null ? null : users < limit,
  });
}
