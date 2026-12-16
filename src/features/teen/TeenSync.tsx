import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { clearTeenState, refreshTeenState, setMyDateOfBirth } from "./teen";

const ASKED = "primegram-dob-asked";

/** Birth date form: used for the one-time prompt and the Supervision screen. The date can't be changed once saved. */
export const BirthDateForm = ({ onSaved }: { onSaved: () => void }) => {
  const [dob, setDob] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await setMyDateOfBirth(dob); onSaved(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save your date of birth"); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <label className="block text-xs text-muted-foreground">Date of birth
        <input type="date" value={dob} max={new Date().toISOString().slice(0, 10)} onChange={e => setDob(e.target.value)} aria-label="Date of birth" className="mt-1 w-full rounded-xl bg-secondary/60 px-3 py-2 text-sm text-foreground outline-none" />
      </label>
      <p className="text-xs text-muted-foreground">You can't change this later. It is only used to keep younger people safe and is never shown to anyone.</p>
      <Button className="w-full" disabled={!dob || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button>
    </div>
  );
};

/** Keeps this device's teen settings fresh, and asks once per visit for a missing date of birth. */
const TeenSync = () => {
  const { user } = useAuth();
  const [askDob, setAskDob] = useState(false);
  useEffect(() => {
    if (!user) { clearTeenState(); setAskDob(false); return; }
    let dead = false;
    void refreshTeenState(user.id).then(status => {
      if (!dead && status && !status.has_dob && !sessionStorage.getItem(ASKED)) setAskDob(true);
    });
    const again = () => { void refreshTeenState(user.id); };
    window.addEventListener("focus", again);
    return () => { dead = true; window.removeEventListener("focus", again); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { sessionStorage.setItem(ASKED, "1"); setAskDob(false); };
  return (
    <Dialog open={askDob} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add your date of birth</DialogTitle>
          <DialogDescription>Primegram uses it to give younger people extra protection.</DialogDescription>
        </DialogHeader>
        <BirthDateForm onSaved={() => { close(); if (user) void refreshTeenState(user.id); toast.success("Saved"); }} />
        <Button variant="ghost" onClick={close}>Not now</Button>
      </DialogContent>
    </Dialog>
  );
};

export default TeenSync;
