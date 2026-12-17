// Cloudflare Worker entry point (git-backed Worker deployment).
// Routes /api/* to the same handlers used by Pages Functions (functions/api/*),
// everything else is served from static assets. Storage: POS_IMAGES (R2) is
// used via the kv() adapter in functions/_lib.js when no KV binding exists.
import { json, onRequestOptions } from "./functions/_lib.js";
import { onRequestGet as healthGet } from "./functions/api/health.js";
import { onRequestPost as registerPost } from "./functions/api/auth/register.js";
import { onRequestPost as loginPost } from "./functions/api/auth/login.js";
import { onRequestGet as meGet } from "./functions/api/auth/me.js";
import { onRequestGet as googleGet } from "./functions/api/auth/google.js";
import { onRequestGet as googleCallbackGet } from "./functions/api/auth/google/callback.js";
import { onRequestGet as dataGet, onRequestPut as dataPut } from "./functions/api/data.js";
import { onRequestPost as uploadPost } from "./functions/api/upload.js";
import { onRequestGet as imgGet } from "./functions/api/img.js";
import { onRequestGet as adminUsersGet } from "./functions/api/admin/users.js";
import { onRequestGet as adminUserDetailGet } from "./functions/api/admin/user-detail.js";
import { onRequestGet as adminUserLimitGet, onRequestPost as adminUserLimitPost } from "./functions/api/admin/user-limit.js";
import { onRequestGet as broadcastGet, onRequestPost as broadcastPost, onRequestDelete as broadcastDelete } from "./functions/api/broadcast.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    const C = { request, env, ctx, params: {}, passThroughOnException: () => {} };
    if (p.startsWith("/api/")) {
      if (request.method === "OPTIONS") return onRequestOptions(new Request(request.url, { method: "OPTIONS" }), C);
      try {
        if (p === "/api/health" && request.method === "GET") return await healthGet(C);
        if (p === "/api/auth/register" && request.method === "POST") return await registerPost(C);
        if (p === "/api/auth/login" && request.method === "POST") return await loginPost(C);
        if (p === "/api/auth/me" && request.method === "GET") return await meGet(C);
        if (p === "/api/auth/google" && request.method === "GET") return await googleGet(C);
        if (p === "/api/auth/google/callback" && request.method === "GET") return await googleCallbackGet(C);
        if (p === "/api/data" && request.method === "GET") return await dataGet(C);
        if (p === "/api/data" && request.method === "PUT") return await dataPut(C);
        if (p === "/api/upload" && request.method === "POST") return await uploadPost(C);
        if (p === "/api/img" && request.method === "GET") return await imgGet(C);
        if (p === "/api/admin/users" && request.method === "GET") return await adminUsersGet(C);
        if (p === "/api/admin/user-detail" && request.method === "GET") return await adminUserDetailGet(C);
        if (p === "/api/admin/user-limit" && request.method === "GET") return await adminUserLimitGet(C);
        if (p === "/api/admin/user-limit" && request.method === "POST") return await adminUserLimitPost(C);
        if (p === "/api/broadcast" && request.method === "GET") return await broadcastGet(C);
        if (p === "/api/broadcast" && request.method === "POST") return await broadcastPost(C);
        if (p === "/api/broadcast" && request.method === "DELETE") return await broadcastDelete(C);
      } catch (e) {
        return json({ error: "Server error: " + (e && e.message ? e.message : "unknown") }, 500);
      }
      return json({ error: "Unknown API route: " + p }, 404);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
};
