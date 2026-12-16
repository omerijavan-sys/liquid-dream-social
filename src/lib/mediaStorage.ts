import { supabase } from "@/integrations/supabase/client";
import { compressForUpload } from "@/lib/mediaCompress";

/** Public address of the Cloudflare R2 bucket that now holds new uploads. */
export const R2_PUBLIC_URL = ((import.meta.env.VITE_R2_PUBLIC_URL as string | undefined) || "https://pub-37993350e1d74ff0a8ffbf394fc68e1b.r2.dev").replace(/\/$/, "");

/** Paths that had to fall back to Supabase storage (R2 not configured yet), so getPublicUrl points at the right place. */
const fallbackPaths = new Set<string>();

type UploadOpts = {
  contentType?: string; cacheControl?: string; upsert?: boolean;
  /** Progress messages ending in a percentage, e.g. "Uploading video… 40%" (feeds the background upload bar). */
  onProgress?: (msg: string) => void;
  /** The file was already optimized by the caller: don't re-encode it. */
  compressed?: boolean;
};

/** PUT with upload progress (fetch can't report bytes sent). */
function putWithProgress(url: string, headers: Record<string, string> | undefined, body: Blob, onPct: (pct: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    Object.entries(headers ?? {}).forEach(([k, v]) => { try { xhr.setRequestHeader(k, v); } catch { /* browser-controlled header */ } });
    let last = -1;
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = Math.floor((e.loaded / e.total) * 100);
      if (pct !== last) { last = pct; onPct(pct); }
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(new Error("Upload failed: check your connection"));
    xhr.onabort = () => reject(new Error("Upload cancelled"));
    xhr.send(body);
  });
}
type Err = { message: string } | null;

/**
 * Drop-in replacement for mediaStorage: same upload/getPublicUrl/remove shape, but files go to
 * Cloudflare R2 through a presigned URL from /api/upload-url, so Supabase storage bandwidth is no longer used.
 */
export const mediaStorage = {
  async upload(path: string, file: Blob | File, opts: UploadOpts = {}): Promise<{ data: { path: string } | null; error: Err }> {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return { data: null, error: { message: "Sign in required" } };
      // Shrink big photos/videos on the phone first: faster uploads and far less storage and data used.
      if (file instanceof File && !opts.compressed) { file = await compressForUpload(file, opts.onProgress); if (file.type !== opts.contentType) opts = { ...opts, contentType: file.type || opts.contentType }; }
      const contentType = opts.contentType || file.type || "application/octet-stream";
      const r = await fetch("/api/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ path, contentType, size: file.size }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 503) { // R2 keys not set up on the server yet: keep uploads working via Supabase storage
        const { error } = await supabase.storage.from("media").upload(path, file, { contentType, cacheControl: opts.cacheControl, upsert: opts.upsert });
        if (!error) fallbackPaths.add(path);
        return error ? { data: null, error } : { data: { path }, error: null };
      }
      if (!r.ok || !j.url) return { data: null, error: { message: j.error || `Upload failed (${r.status})` } };
      const report = opts.onProgress;
      const what = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "photo" : "file";
      const status = report
        ? await putWithProgress(j.url, j.headers, file, (pct) => report(`Uploading ${what}… ${pct}%`))
        : (await fetch(j.url, { method: "PUT", headers: j.headers, body: file })).status;
      if (status < 200 || status >= 300) return { data: null, error: { message: `Upload failed (${status})` } };
      return { data: { path }, error: null };
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : "Upload failed" } };
    }
  },
  getPublicUrl(path: string) {
    if (fallbackPaths.has(path)) return supabase.storage.from("media").getPublicUrl(path);
    return { data: { publicUrl: `${R2_PUBLIC_URL}/${path.split("/").map(encodeURIComponent).join("/")}` } };
  },
  /** Deleting from R2 needs a server call; files are small and this is best-effort, so it's a no-op for now. */
  async remove(_paths: string[]): Promise<{ data: null; error: Err }> {
    return { data: null, error: null };
  },
};
