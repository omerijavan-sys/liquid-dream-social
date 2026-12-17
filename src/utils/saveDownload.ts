import { Capacitor, registerPlugin } from "@capacitor/core";

interface GalleryPublish { publish(o: { path: string; name: string; mime: string }): Promise<{ saved: boolean }> }
const GallerySave = registerPlugin<GalleryPublish>("Gallery");

const toBase64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

/**
 * Saves a download. In the Android app (whose built-in browser can't download files) it goes to the phone's
 * gallery, in Pictures/Primegram or Movies/Primegram; elsewhere it's a normal browser download.
 */
export async function saveDownload(blob: Blob, name: string): Promise<"gallery" | "documents" | "browser"> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    // Written in pieces, so a big video never has to cross into the app in one go.
    const CHUNK = 3 * 1024 * 1024; // a multiple of 3 bytes, so each piece is whole base64
    for (let at = 0; at < blob.size; at += CHUNK) {
      const data = await toBase64(blob.slice(at, at + CHUNK));
      if (at === 0) await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
      else await Filesystem.appendFile({ path: name, data, directory: Directory.Cache });
    }
    const { uri } = await Filesystem.getUri({ path: name, directory: Directory.Cache });
    try {
      await GallerySave.publish({ path: uri, name, mime: blob.type || (name.endsWith(".mp4") ? "video/mp4" : "image/jpeg") });
      return "gallery";
    } catch {
      // Older app versions have no gallery saver: keep a copy in Documents/Primegram instead.
      const { data } = await Filesystem.readFile({ path: name, directory: Directory.Cache });
      await Filesystem.writeFile({ path: `Primegram/${name}`, data, directory: Directory.Documents, recursive: true });
      return "documents";
    } finally {
      void Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => undefined);
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "browser";
}

export const savedWhere = (w: "gallery" | "documents" | "browser") =>
  w === "gallery" ? "Saved to your gallery (Primegram album)" : w === "documents" ? "Saved to Documents/Primegram" : "Saved to your downloads";
