import { useEffect, useState } from "react";
import { ArrowLeft, BadgeCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useFlag } from "@/features/measure/flags";
import { readTeenState } from "@/features/teen/teen";
import { inviteLink, useReferral } from "@/features/referrals/referral";
import { nativeShare } from "@/features/shared/share";
import { contactError, findContacts, loadStatus, setDiscoverable, type Match, type Status } from "./contacts";
import { contactPicker, fromPicker, hashContacts, parseContacts } from "./hash";

const FindFriendsPage = () => {
  const navigate = useNavigate();
  const teen = !!readTeenState()?.isTeen;
  const flagOn = useFlag("find_friends");
  const [status, setStatus] = useState<Status | null>(null);
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = contactPicker();
  const { code } = useReferral();

  useEffect(() => {
    if (teen) return;
    void loadStatus().then(setStatus).catch(e => { toast.error(contactError(e)); setStatus({ adult: false, phone: false, email: false, on: false }); });
  }, [teen]);

  const toggle = async (on: boolean) => {
    if (!status) return;
    setBusy(true);
    try { await setDiscoverable(on); setStatus({ ...status, on }); if (!on) setMatches(null); toast.success(on ? "Friends can find you" : "You can't be found now"); }
    catch (e) { toast.error(contactError(e)); }
    finally { setBusy(false); }
  };

  const search = async (items: string[]) => {
    if (!items.length) { toast.error("Add some phone numbers or emails first"); return; }
    setBusy(true);
    try { setMatches(await findContacts(await hashContacts(items))); }
    catch (e) { toast.error(contactError(e)); }
    finally { setBusy(false); }
  };

  const pick = async () => {
    if (!picker) return;
    try { await search(fromPicker(await picker.select(["tel", "email"], { multiple: true }))); }
    catch { /* closed the picker */ }
  };

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Find friends</h1>
      </div>
      <div className="mx-auto max-w-md space-y-3 p-4">
        {!flagOn ? <p className="rounded-2xl border border-border/40 bg-card/40 p-4 text-sm text-muted-foreground">Find friends is not available right now.</p>
          : teen ? <p className="rounded-2xl border border-border/40 bg-card/40 p-4 text-sm text-muted-foreground">Finding friends from contacts isn't available for teen accounts.</p>
          : !status ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
          : !status.adult ? <p className="rounded-2xl border border-border/40 bg-card/40 p-4 text-sm text-muted-foreground">Finding friends from contacts is for adults. Add your birthday in your profile settings to use it.</p>
          : (
            <>
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/40 bg-card/40 p-4">
                <span>
                  <span className="block text-sm font-semibold text-foreground">Let friends find me</span>
                  <span className="block text-xs text-muted-foreground">
                    {status.phone || status.email
                      ? `People who have your verified ${status.phone && status.email ? "phone number or email" : status.phone ? "phone number" : "email"} in their contacts can find you. Off by default. We keep only a scrambled code, never the number.`
                      : "Verify your phone number or email in Settings first."}
                  </span>
                </span>
                <Switch checked={status.on} disabled={busy || (!status.on && !status.phone && !status.email)} onCheckedChange={v => void toggle(v)} aria-label="Let friends find me" />
              </div>

              {status.on ? (
                <div className="space-y-3 rounded-2xl border border-border/40 bg-card/40 p-4">
                  <p className="text-xs text-muted-foreground">Contacts are scrambled on your phone before they are sent and are not kept. Only people who turned on "Let friends find me" can show up. You can search 5 times a day.</p>
                  {picker && <button disabled={busy} onClick={() => void pick()} className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Choose from my contacts</button>}
                  <textarea value={text} onChange={e => setText(e.target.value)} rows={4} placeholder={"Paste phone numbers or emails, one per line\n0712 345 678\nfriend@example.com"} aria-label="Phone numbers or emails" className="w-full rounded-xl bg-secondary/50 p-3 text-sm outline-none" />
                  <button disabled={busy} onClick={() => void search(parseContacts(text))} className="w-full rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold disabled:opacity-50">Search</button>
                </div>
              ) : <p className="text-xs text-muted-foreground">Turn this on to search your contacts. To keep people's numbers safe, you can only search if you can be found too.</p>}

              {code && <button onClick={() => void nativeShare("Join me on Primegram X", inviteLink(code), "find_friends")} className="w-full rounded-xl border border-border/40 px-4 py-2.5 text-sm font-semibold text-foreground">Invite friends with my link</button>}

              {matches && (matches.length === 0
                ? <p className="py-6 text-center text-sm text-muted-foreground">No one from that list is on Primegram yet, or they haven't turned on finding.</p>
                : <div className="space-y-2">
                    {matches.map(m => (
                      <button key={m.user_id} onClick={() => navigate(`/profile/${m.user_id}`)} className="flex w-full items-center gap-3 rounded-2xl border border-border/40 bg-card/40 p-3 text-left">
                        {m.avatar_url ? <img src={m.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="h-10 w-10 rounded-full bg-secondary" />}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1 text-sm font-semibold text-foreground">{m.display_name || m.username}{m.is_verified && <BadgeCheck className="h-3.5 w-3.5 text-sky-400" />}</span>
                          <span className="block truncate text-xs text-muted-foreground">@{m.username}</span>
                        </span>
                        <span className="text-xs font-semibold text-primary">View</span>
                      </button>
                    ))}
                  </div>)}
            </>
          )}
      </div>
    </div>
  );
};

export default FindFriendsPage;
