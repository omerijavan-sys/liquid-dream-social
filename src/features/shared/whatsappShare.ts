import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/utils/telemetry";
import { inviteLink, INVITE_ORIGIN } from "@/features/referrals/referral";
import { AuroraDevice, deviceAvailable } from "@/services/AuroraDevice";

/**
 * Share real media (not just a link) to WhatsApp, so it can go straight onto WhatsApp Status.
 * Images get a small "Primegram" watermark; every share carries the sharer's invite link, so each Status is an ad.
 */

let myCode: string | null | undefined;
const myInvite = async (): Promise<string> => {
  if (myCode === undefined) {
    try {
      const { data: u } = await supabase.auth.getUser();
      if (u.user) {
        const { data } = await supabase.from("profiles").select("referral_code").eq("user_id", u.user.id).maybeSingle();
        myCode = (data as { referral_code?: string } | null)?.referral_code ?? null;
      } else myCode = null;
    } catch { myCode = null; }
  }
  return myCode ? inviteLink(myCode) : INVITE_ORIGIN;
};

export const shareCaption = async (caption: string | null | undefined, link?: string) => {
  const invite = await myInvite();
  const lines = [caption?.trim(), link ? `👀 ${link}` : "", `✨ Join me on Primegram: ${invite}`].filter(Boolean);
  return lines.join("\n\n");
};

const blobToBase64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

/** Draws the image with a Primegram badge in the corner. Returns null if the image can't be read (cross-origin). */
export const watermark = async (src: Blob | string): Promise<Blob | null> => {
  try {
    const blob = typeof src === "string" ? await (await fetch(src, { mode: "cors" })).blob() : src;
    const bmp = await createImageBitmap(blob);
    const max = 1600, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); if (!g) return null;
    g.drawImage(bmp, 0, 0, w, h);
    const fs = Math.max(14, Math.round(w * 0.032));
    g.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    const label = "▶ Primegram";
    const tw = g.measureText(label).width, pad = fs * 0.55, bh = fs * 1.7, bw = tw + pad * 2;
    const x = w - bw - fs * 0.6, y = h - bh - fs * 0.6;
    g.fillStyle = "rgba(10,8,30,0.55)";
    g.beginPath(); g.roundRect(x, y, bw, bh, bh / 2); g.fill();
    const grad = g.createLinearGradient(x, 0, x + bw, 0); grad.addColorStop(0, "#fcd34d"); grad.addColorStop(1, "#c084fc");
    g.fillStyle = grad; g.textBaseline = "middle"; g.fillText(label, x + pad, y + bh / 2 + 1);
    return await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
  } catch { return null; }
};

export type ShareKind = "image" | "video" | "audio";

/**
 * Shares to WhatsApp. In the Android app the file goes straight to WhatsApp (pick Status or a chat); in a phone
 * browser the system share sheet gets the file; anywhere else it falls back to a WhatsApp link message.
 */
export async function shareToWhatsApp(o: { kind: ShareKind; url?: string | null; blob?: Blob | null; caption?: string | null; link?: string; source?: string }) {
  trackEvent(`share_wa_${o.source ?? o.kind}`);
  const text = await shareCaption(o.caption, o.link);
  try {
    let blob: Blob | null = o.blob ?? null;
    if (o.kind === "image") blob = (await watermark(blob ?? o.url ?? "")) ?? blob;
    const mime = blob?.type || (o.kind === "video" ? "video/mp4" : o.kind === "audio" ? "audio/mpeg" : "image/jpeg");
    const ext = mime.includes("png") ? "png" : mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webm") ? "webm" : mime.includes("wav") ? "wav" : mime.includes("mp4") ? "mp4" : mime.includes("mpeg") ? "mp3" : "bin";
    const name = `primegram-${Date.now()}.${ext}`;

    if (deviceAvailable()) {
      if (!blob && !o.url) throw new Error("nothing");
      // big videos are downloaded natively from their URL instead of crossing the bridge as text
      const viaUrl = !blob && !!o.url && o.url.startsWith("https://");
      if (blob && blob.size > 25 * 1024 * 1024) throw new Error("too big");
      const r = await AuroraDevice.shareFile(viaUrl ? { url: o.url!, name, mime, text, app: "whatsapp" } : { data: await blobToBase64(blob!), name, mime, text, app: "whatsapp" });
      if (r.ok) return;
      throw new Error(r.message);
    }
    if (!blob && o.url) blob = await (await fetch(o.url)).blob();
    const file = blob ? new File([blob], name, { type: mime }) : null;
    if (file && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return; // user closed the share sheet
  }
  // last resort: a WhatsApp message with the link
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  if (!o.link) toast("Shared as a link. Save the media first to post it on your Status.");
}
