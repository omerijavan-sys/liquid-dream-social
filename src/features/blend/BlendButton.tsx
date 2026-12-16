import { useCallback, useEffect, useState } from "react";
import { Blend as BlendIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { blendError, blendLabel, blendStatus, getBlendWith, inviteBlend, type BlendRow } from "./blend";

/** In a chat header: start a Blend with this person, or jump to the one you already have. */
const BlendButton = ({ otherId }: { otherId: string }) => {
  const { user } = useAuth();
  const me = user?.id;
  const navigate = useNavigate();
  const [row, setRow] = useState<BlendRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { if (me) setRow(await getBlendWith(me, otherId)); }, [me, otherId]);
  useEffect(() => { setRow(null); void load(); }, [load]);

  if (!me) return null;
  const status = blendStatus(row, me);
  const label = blendLabel(status);
  const click = async () => {
    if (status === "active") return navigate(`/blend/${row!.id}`);
    if (status === "incoming") return navigate("/blend");
    if (status === "sent") return toast.message("Waiting for them to accept your Blend invite");
    setBusy(true);
    try { await inviteBlend(otherId); toast.success("Blend invite sent"); await load(); } catch (e) { toast.error(blendError(e)); } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={() => void click()} disabled={busy} aria-label={label} title={label}
      className={`depth-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${status === "active" ? "bg-gradient-to-br from-fuchsia-500 to-amber-400 text-white" : "liquid-glass-subtle text-foreground"}`}>
      <BlendIcon className="h-4 w-4" />
    </button>
  );
};

export default BlendButton;
