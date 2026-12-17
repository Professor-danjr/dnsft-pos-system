import { kv, json, onRequestOptions, getAuthUser, randomHex, kvMissing, secretMissing } from "../../_lib.js";

export { onRequestOptions };

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!kv(env)) return kvMissing();
  if (!env.AUTH_SECRET) return secretMissing();
  const user = await getAuthUser(request, env);
  if (!user) return json({ error: "Not logged in" }, 401);
  if (!env.POS_IMAGES) {
    return json({ error: "Image storage not configured (R2 binding POS_IMAGES missing)" }, 500);
  }

  let bytes = null;
  let contentType = "image/jpeg";
  const ct = String(request.headers.get("Content-Type") || "");
  try {
    if (ct.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!file) return json({ error: "Missing file" }, 400);
      contentType = file.type || "image/jpeg";
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const body = await request.json();
      const du = String((body && body.dataUrl) || "");
      const m = du.match(/^data:([^;]+);base64,(.*)$/);
      if (!m) return json({ error: "Send a base64 image (dataUrl)" }, 400);
      contentType = m[1] || "image/jpeg";
      const bin = atob(m[2]);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    }
  } catch (e) {
    return json({ error: "Could not read uploaded image" }, 400);
  }
  if (!bytes || !bytes.length) return json({ error: "Empty image" }, 400);
  if (bytes.length > 10 * 1024 * 1024) return json({ error: "Image too large (over 10MB)" }, 413);

  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const key = user.id + "/" + Date.now() + "-" + randomHex(3) + "." + ext;
  await env.POS_IMAGES.put(key, bytes, { httpMetadata: { contentType } });

  const url = new URL(request.url).origin + "/api/img?key=" + encodeURIComponent(key);
  return json({ ok: true, url, key }, 201);
}
