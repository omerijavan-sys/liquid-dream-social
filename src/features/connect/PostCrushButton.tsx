/** Drops a Secret Crush on a post's author, without leaving the feed. */
import { useState } from "react";
import { HeartHandshake } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { CRUSH_REVEAL_PRICE } from "@/lib/extreme";

type State = "checking" | "none" | "sent" | "saving";

const PostCrushButton = ({ me, authorId, username }: { me: string; authorId: string; username: string }) => {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>("checking");

  const mine = () => supabase.from("crushes").select("id").eq("sender_id", me).eq("target_id", authorId).maybeSingle();

  const show = async () => {
    setOpen(true);
    setState("checking");
    const { data, error } = await mine();
    if (error) {
      setOpen(false);
      toast.error("Couldn't check your crushes. Try again.");
      return;
    }
    setState(data ? "sent" : "none");
  };

  const send = async () => {
    setState("saving");
    const { error } = await supabase.from("crushes").insert({ target_id: authorId } as never);
    // 23505: it is already there, which is what was wanted
    if (error && error.code !== "23505") {
      setState("none");
      toast.error(error.message);
      return;
    }
    setOpen(false);
    toast.success(`Secret crush sent to ${username} 💘`);
  };

  const takeBack = async () => {
    setState("saving");
    const { error } = await supabase.from("crushes").delete().eq("sender_id", me).eq("target_id", authorId);
    if (error) {
      setState("sent");
      toast.error(error.message);
      return;
    }
    setOpen(false);
    toast.success("Crush taken back");
  };

  return (
    <>
      <button type="button" onClick={() => void show()} className="depth-press" aria-label={`Send ${username} a secret crush`} title="Secret crush">
        <HeartHandshake className="h-6 w-6 text-rose-400" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogTitle>{state === "sent" ? `You have a crush on ${username}` : `Secret crush on ${username}?`}</DialogTitle>
          <DialogDescription>
            {state === "sent"
              ? "Taking it back removes it from their list."
              : `They see that someone has a crush on them. Your name stays hidden unless they pay ${CRUSH_REVEAL_PRICE} KES to reveal it.`}
          </DialogDescription>
          {state === "sent" ? (
            <Button variant="outline" onClick={() => void takeBack()}>Take it back</Button>
          ) : (
            <Button onClick={() => void send()} disabled={state !== "none"}>{state === "checking" ? "Checking…" : state === "saving" ? "Sending…" : "Send secret crush"}</Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default PostCrushButton;
