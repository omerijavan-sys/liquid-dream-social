import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

/**
 * POST /api/migrate-media  { url }  (Authorization: Bearer <Supabase access token of an admin>)
 * Copies one file from the old, locked Supabase storage into Cloudflare R2 and returns its new public address.
 * Netlify twin of api/migrate-media.ts. The admin page calls this file by file, then repoints the rows with the admin_move_media database function.
 */
const SB_URL = Netlify.env.get("VITE_SUPABASE_URL") || "https://nrtvvddlnreqskzqksss.supabase.co";
const SB_KEY = Netlify.env.get("VITE_SUPABASE_PUBLISHABLE_KEY") || "";
const OLD = "https://kfvoqwbfgptqrrkyhorj.supabase.co/storage/v1/object/public/";
const R2_PUBLIC = (Netlify.env.get("VITE_R2_PUBLIC_URL") || "https://pub-37993350e1d74ff0a8ffbf394fc68e1b.r2.dev").replace(/\/$/, "");
const MAX_BYTES = 300 * 1024 * 1024;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const env = (k: string) => Netlify.env.get(k); const R2_ACCOUNT_ID = env("R2_ACCOUNT_ID"), R2_ACCESS_KEY_ID = env("R2_ACCESS_KEY_ID"), R2_SECRET_ACCESS_KEY = env("R2_SECRET_ACCESS_KEY"), R2_BUCKET = env("R2_BUCKET");
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) return json({ error: "Storage is not configured" }, 503);

  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in required" }, 401);
  const headers = { apikey: SB_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const who = await fetch(`${SB_URL}/auth/v1/user`, { headers }).catch(() => null);
  if (!who || !who.ok) return json({ error: "Invalid session" }, 401);
  const user = (await who.json()) as { id?: string };
  if (!user.id) return json({ error: "Sign in required" }, 401);
  const role = await fetch(`${SB_URL}/rest/v1/rpc/has_role`, { method: "POST", headers, body: JSON.stringify({ _user_id: user.id, _role: "admin" }) }).catch(() => null);
  if (!role || !role.ok || (await role.json()) !== true) return json({ error: "Admins only" }, 403);

  let url = "";
  try { url = String(((await request.json()) as { url?: string }).url || ""); } catch { return json({ error: "Bad request" }, 400); }
  if (!url.startsWith(OLD)) return json({ error: "Not an old-storage file" }, 400);
  const rest = decodeURIComponent(url.slice(OLD.length).split("?")[0]);
  if (rest.includes("..") || !/^[A-Za-z0-9._\-/ ]{3,400}$/.test(rest)) return json({ error: "Invalid path" }, 400);
  const key = `old/${rest}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) }).catch((e) => e as Error);
  if (res instanceof Error) return json({ error: `Old storage didn't answer (${res.name})` }, 504);
  if (!res.ok) return json({ error: `Old storage answered ${res.status}` }, res.status === 404 ? 404 : 502);
  const body = new Uint8Array(await res.arrayBuffer());
  if (!body.byteLength || body.byteLength > MAX_BYTES) return json({ error: "Empty or too large" }, 413);

  const s3 = new S3Client({ region: "auto", endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
  await s3.send(new PutObjectCommand({
    Bucket: R2_BUCKET, Key: key, Body: body,
    ContentType: res.headers.get("content-type") || "application/octet-stream",
    CacheControl: "public, max-age=31536000",
  }));
  return json({ url: `${R2_PUBLIC}/${key.split("/").map(encodeURIComponent).join("/")}`, bytes: body.byteLength });
}
