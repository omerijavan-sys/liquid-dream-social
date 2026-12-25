import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ReelSubtitles } from "@/features/reels/ReelBits";
import type { Caption } from "@/features/reels/captions";
import { attachDub, fetchDub, findVoice, type DubKind } from "./dub";
import { languageByCode } from "./languages";
import { trackEvent } from "@/utils/telemetry";

/** While on: speaks the video in `lang` and shows the translated lines. Renders the subtitles (or a loading note). */
export default function VideoDub({ kind, id, video, lang, onOff }: { kind: DubKind; id: string; video: HTMLVideoElement | null; lang: string; onOff: () => void }) {
  const [captions, setCaptions] = useState<Caption[] | null>(null);

  useEffect(() => {
    let dead = false;
    setCaptions(null);
    fetchDub(kind, id, lang).then((c) => {
      if (dead) return;
      if (!c.length) { toast.info("No speech to translate in this video"); onOff(); return; }
      setCaptions(c);
    }).catch((e: Error) => { if (!dead) { toast.error(e.message); onOff(); } });
    return () => { dead = true; };
  }, [kind, id, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!video || !captions) return;
    let detach: (() => void) | null = null, dead = false;
    void findVoice(lang).then((voice) => {
      if (dead) return;
      if (!voice) toast.info(`Your phone has no ${languageByCode(lang)?.name ?? lang} voice, so you'll see subtitles only`, { id: `novoice-${lang}` });
      trackEvent("video_dub_play");
      detach = attachDub(video, captions, lang, voice);
    });
    return () => { dead = true; detach?.(); };
  }, [video, captions, lang]);

  if (!captions) {
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-40 z-10 flex justify-center">
        <span className="flex items-center gap-2 rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold text-white"><Loader2 className="h-3.5 w-3.5 animate-spin" />Translating the voice…</span>
      </div>
    );
  }
  return <ReelSubtitles video={video} captions={captions} />;
}
