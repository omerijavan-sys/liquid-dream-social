/** Hands a video to Aurora Studio for editing. */
import { inAndroidApp, ShareInbox, shareInboxAvailable } from "./native";

export type StudioResult = "sent" | "shared" | "cancelled" | "missing" | "update" | "unsupported";

/** A multiple of 3, so every piece turns into base64 on its own. */
const PIECE = 3 * 512 * 1024;

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the video"));
    reader.readAsDataURL(blob);
  });

export async function editInStudio(file: File, progress?: (percent: number) => void): Promise<StudioResult> {
  if (inAndroidApp()) {
    if (!shareInboxAvailable()) return "update";
    await ShareInbox.stageStart({ name: file.name || "video.mp4" });
    for (let at = 0; at < file.size; at += PIECE) {
      await ShareInbox.stageAppend({ data: await base64(file.slice(at, at + PIECE)) });
      progress?.(Math.min(100, Math.round(((at + PIECE) / file.size) * 100)));
    }
    const { opened } = await ShareInbox.openStudio();
    return opened ? "sent" : "missing";
  }
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (error) {
      if ((error as Error).name === "AbortError") return "cancelled";
    }
  }
  return "unsupported";
}
