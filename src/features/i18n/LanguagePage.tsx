import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Languages, Search, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { deviceLanguage, languageByCode, searchLanguages, type Language } from "./languages";
import { getAppLanguage, getVideoLanguage, setAppLanguage, setVideoLanguage } from "./appLanguage";
import { trackEvent } from "@/utils/telemetry";

/** Settings > Language: the language the app is shown in, and the language videos are spoken in. */
export default function LanguagePage() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [app, setApp] = useState(getAppLanguage);
  const [video, setVideo] = useState(getVideoLanguage);
  const [tab, setTab] = useState<"app" | "video">("app");
  const list = useMemo(() => searchLanguages(q), [q]);
  const phone = deviceLanguage();
  const current = tab === "app" ? app : video;

  const pick = (l: Language) => {
    if (tab === "app") {
      const videoFollowedApp = video === app;
      setAppLanguage(l.code); setApp(l.code);
      if (videoFollowedApp) { setVideoLanguage(null); setVideo(l.code); }
      trackEvent("app_language_set");
      toast.success(l.code === "en" ? "PrimeGram is in English" : `PrimeGram is now in ${l.native}. Screens translate the first time you open them.`);
    } else {
      setVideoLanguage(l.code === app ? null : l.code); setVideo(l.code);
      trackEvent("video_language_set");
      toast.success(`Videos will be spoken in ${l.native}`);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24 text-foreground">
      <div className="sticky top-0 z-20 border-b border-white/10 bg-background/90 backdrop-blur safe-area-top">
        <div className="flex items-center gap-3 px-3 py-3">
          <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
          <h1 className="flex items-center gap-2 text-base font-bold"><Languages className="h-5 w-5" />Language</h1>
        </div>
        <div className="flex gap-2 px-3 pb-2">
          {(["app", "video"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t}
              className={`flex-1 rounded-full py-1.5 text-sm font-semibold ${tab === t ? "bg-primary text-primary-foreground" : "bg-white/10"}`}>
              {t === "app" ? "App language" : "Video voice"}
            </button>
          ))}
        </div>
        <label className="mx-3 mb-3 flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2">
          <Search className="h-4 w-4 opacity-60" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search languages" aria-label="Search languages" className="w-full bg-transparent text-sm outline-none" />
        </label>
      </div>

      <p className="px-4 pt-3 text-xs text-muted-foreground">
        {tab === "app"
          ? "Menus, buttons and messages from PrimeGram appear in this language. Posts, comments and messages stay as people wrote them; tap Translate under any of them."
          : "Tap the translate button on a reel or video to hear it spoken in this language, with subtitles. It uses your phone's own voice; if your phone has no voice for the language, you get subtitles only."}
      </p>
      <p className="px-4 pt-1 text-xs font-semibold" translate="no">Now: {languageByCode(current)?.native ?? current}</p>

      {phone && phone !== current && !q && (
        <button onClick={() => { const l = languageByCode(phone); if (l) pick(l); }} className="mx-3 mt-3 flex w-[calc(100%-1.5rem)] items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-left">
          <Smartphone className="h-5 w-5 text-primary" />
          <span className="flex-1 text-sm">Use your phone's language: <b translate="no">{languageByCode(phone)?.native}</b></span>
        </button>
      )}

      <ul className="mt-2" role="listbox" aria-label={tab === "app" ? "App language" : "Video voice language"}>
        {list.map((l) => (
          <li key={l.code}>
            <button role="option" aria-selected={l.code === current} onClick={() => pick(l)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/5">
              <span className="flex-1" translate="no">
                <span className="block text-sm font-semibold">{l.native}</span>
                {l.native !== l.name && <span className="block text-xs text-muted-foreground">{l.name}</span>}
              </span>
              {l.code === current && <Check className="h-5 w-5 text-primary" />}
            </button>
          </li>
        ))}
        {!list.length && <li className="px-4 py-8 text-center text-sm text-muted-foreground">No language matches "{q}"</li>}
      </ul>
    </div>
  );
}
