import { kv, json, onRequestOptions, countUsers, kvMissing } from "../_lib.js";

export { onRequestOptions };

export async function onRequestGet(context) {
  const { env } = context;
  if (!kv(env)) return kvMissing();
  let users = null;
  try { users = await countUsers(env); } catch (e) {}
  /* Registration is unlimited (USER # method removed in v1.14.0):
     limit is null and registerOpen is always true. */
  return json({
    ok: true,
    users,
    limit: null,
    registerOpen: true,
  });
}
