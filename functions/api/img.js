import { corsHeaders } from "../_lib.js";

export async function onRequestGet(context) {
  const { env, request } = context;
  if (!env.POS_IMAGES) return new Response("Image storage not configured", { status: 500 });
  const key = new URL(request.url).searchParams.get("key") || "";
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9-]+\.(jpg|png|webp)$/.test(key)) {
    return new Response("Not found", { status: 404, headers: corsHeaders() });
  }
  const obj = await env.POS_IMAGES.get(key);
  if (!obj) return new Response("Not found", { status: 404, headers: corsHeaders() });
  const headers = new Headers(corsHeaders());
  headers.set("Content-Type", (obj.httpMetadata && obj.httpMetadata.contentType) || "image/jpeg");
  headers.set("Cache-Control", "public, max-age=86400");
  return new Response(obj.body, { headers });
}
