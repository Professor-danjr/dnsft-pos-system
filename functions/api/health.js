import { kv, json, onRequestOptions, countUsers, USER_LIMIT, kvMissing } from "../../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { env } = context;
  if (!kv(env)) return kvMissing();
  let users = null;
  try { users = await countUsers(env); } catch (e) {}
  return json({
    ok: true,
    users,
    limit: USER_LIMIT,
    registerOpen: users === null ? null : users < USER_LIMIT,
  });
}
