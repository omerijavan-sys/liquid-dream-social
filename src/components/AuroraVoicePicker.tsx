import { useState } from "react";
import { Check, Loader2, Play, Volume2 } from "lucide-react";
import { AURORA_VOICES, setAuroraVoice, speakAurora, stopSpeaking } from "@/lib/auroraSpeech";

const read = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

/** Settings: pick the natural voice Aurora speaks with, hear a sample, and set how fast she talks. */
const AuroraVoicePicker = () => {
  const [picked, setPicked] = useState(() => read("aurora_voice_style", "natural") === "device" ? "device" : read("aurora_voice_name", "ava"));
  const [speed, setSpeed] = useState(() => Number(read("aurora_voice_speed", "6")) || 0);
  const [playing, setPlaying] = useState<string | null>(null);

  const choose = (id: string) => {
    setPicked(id);
    if (id === "device") { try { localStorage.setItem("aurora_voice_style", "device"); } catch { /* ignore */ } }
    else setAuroraVoice(id, speed);
  };
  const preview = async (id: string) => {
    stopSpeaking(); choose(id); setPlaying(id);
    await speakAurora("Hi, I'm Aurora. What can I do for you today?").catch(() => undefined);
    setPlaying(null);
  };

  const row = "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors";
  return (
    <section className="rounded-2xl border border-white/10 bg-black/35 p-4 backdrop-blur-xl">
      <div className="mb-1 flex items-center gap-2"><Volume2 className="h-4 w-4 text-violet-300" /><h2 className="text-xs font-semibold text-foreground">Aurora's voice</h2></div>
      <p className="mb-3 text-[11px] text-white/60">Tap a voice to hear it. Ava is the closest to Siri.</p>
      <div className="space-y-1">
        {[...AURORA_VOICES, { id: "device", name: "Phone voice", note: "Your phone's built-in voice · works offline" }].map((v) => (
          <button key={v.id} onClick={() => void preview(v.id)} className={`${row} ${picked === v.id ? "bg-violet-500/20" : "hover:bg-white/5"}`}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
              {playing === v.id ? <Loader2 className="h-4 w-4 animate-spin" /> : picked === v.id ? <Check className="h-4 w-4 text-violet-300" /> : <Play className="h-3.5 w-3.5" />}
            </span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-foreground">{v.name}</span><span className="block truncate text-[11px] text-white/60">{v.note}</span></span>
          </button>
        ))}
      </div>
      {picked !== "device" && (
        <label className="mt-3 block text-[11px] text-white/70">
          Speaking speed
          <input type="range" min={-15} max={20} step={1} value={speed} onChange={(e) => setSpeed(Number(e.target.value))}
            onPointerUp={() => { setAuroraVoice(picked, speed); void preview(picked); }} className="mt-1 w-full accent-violet-400" />
        </label>
      )}
    </section>
  );
};
export default AuroraVoicePicker;
