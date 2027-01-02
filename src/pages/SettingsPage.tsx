import { isPlayBuild } from "@/utils/playStore";
import { useCallback, useEffect, useState } from "react";
import SupervisionPanel from "@/features/teen/SupervisionPanel";
import { ShieldCheck, MapPin, Blend, HeartHandshake, Languages } from "lucide-react";
import { getAppLanguage } from "@/features/i18n/appLanguage";
import { languageByCode } from "@/features/i18n/languages";
import { readTeenState } from "@/features/teen/teen";
import { ProfileLinksEditor, asLinks, cleanLinks, type ProfileLink } from "@/components/ProfileLinks";
import { motion, AnimatePresence } from "framer-motion";
import { BarChart3, ArrowLeft, BadgeCheck, Moon, Lock, Bell, HelpCircle, LogOut, ChevronRight, User, Shield, Palette, Sun, Users, WalletCards, Heart, Music2, Fingerprint, Disc3, Sparkles, Search, Ban, Bookmark, Archive, Activity, Clock, Star, BellOff, MessageCircle, AtSign, MessageSquareWarning, EyeOff, HeartOff, Download, Accessibility, Signal, Info, FileText, UserPlus, Rocket, CircleUserRound } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import NotificationPrefsPanel from "@/features/notifications/NotificationPrefsPanel";
import { ArchivePanel, DownloadDataPanel, HiddenWordsPanel, LikeCountsPanel, PeopleListPanel, TagsPanel, TimeManagementPanel, YourActivityPanel } from "@/features/settings/InstagramPanels";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useRoles } from "@/hooks/useRole";
import { readPreference, savePreference, ColorTheme, Theme } from "@/utils/preferences";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import AndroidDownloadCard from "@/components/AndroidDownloadCard";
import PcConnectCard from "@/components/PcConnectCard";
import ShareListeningToggle from "@/components/ShareListeningToggle";
import DataSaverToggle from "@/components/DataSaverToggle";
import AiBioHelper from "@/components/AiBioHelper";
import AssistantSetupCard from "@/components/AssistantSetupCard";
import AuroraVoicePicker from "@/components/AuroraVoicePicker";
import AuroraPersonaCard from "@/components/AuroraPersonaCard";
import PhoneCallsCard from "@/components/calls/PhoneCallsCard";
import VerificationCenter from "@/components/VerificationCenter";
import DownloadAppsCard from "@/components/DownloadAppsCard";
import AccountManagement from "@/components/AccountManagement";
import { Capacitor } from "@capacitor/core";
import AppIconPicker from "@/components/AppIconPicker";
import PayoutSetup from "@/components/PayoutSetup";
import { CreatorEligibilityList, useCreatorEligibility } from "@/components/CreatorEligibility";
import { enablePush, disablePush, pushStatus, sendNativeTest } from "@/utils/pushSubscribe";
import { PrivacyPanel, BlockedPanel, SecurityExtras, HelpPanel, WalletShortcut, ContentPanel, PrimeMembershipCard } from "@/components/SettingsExtras";

type Panel = null | "profile" | "notifications" | "privacy" | "security" | "appearance" | "darkmode" | "help" | "accounts" | "creator" | "subscriptions" | "blocked" | "content" | "appicon"
  | "aurora" | "music" | "verification" | "apps" | "activity" | "archive" | "time" | "close_friends" | "restricted" | "muted" | "favorites" | "hidden_words" | "tags" | "messages" | "like_counts" | "download" | "accessibility" | "data" | "supervision";

/** Settings rows left out of the Google Play copy (purchases, payouts, APK downloads). */
const NOT_ON_PLAY = ["earnings", "fundraisers", "appicon", "apps", "premium", "wallet", "extreme"];

const PANEL_TITLE: Record<Exclude<Panel, null>, string> = {
  profile: "Edit profile", notifications: "Notifications", privacy: "Account privacy", security: "Password and security", appearance: "Appearance",
  darkmode: "Dark mode", help: "Help", accounts: "Accounts", creator: "Creator dashboard", subscriptions: "Subscriptions", blocked: "Blocked",
  content: "Content preferences", appicon: "App icon", activity: "Your activity", archive: "Archive", time: "Time management",
  close_friends: "Close friends", restricted: "Restricted accounts", muted: "Muted accounts", favorites: "Favorites", hidden_words: "Hidden words",
  tags: "Tags and mentions", messages: "Messages and activity status", like_counts: "Like counts", download: "Download your information",
  accessibility: "Accessibility", data: "Data usage and media quality", supervision: "Supervision",
  aurora: "Aurora", music: "Music", verification: "Verification", apps: "Download Primegram",
};
const PANELS = Object.keys(PANEL_TITLE) as Exclude<Panel, null>[];

type CreatorSubscription = {
  id: string;
  subscriber_id: string;
  creator_id: string;
  amount: number;
  status: string;
  started_at: string;
  expires_at: string;
  canceled_at: string | null;
};

type AccountProfile = { user_id: string; username: string | null; display_name: string | null };

const Toggle = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => (
  <Switch checked={on} onCheckedChange={onToggle} aria-label="Toggle setting" />
);

const AuroraOrb = ({ className }: { className?: string }) => <img src="/aurora/orb-core.webp" alt="" className={`${className ?? ""} rounded-full`} />;

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="relative z-10">
    <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">{title}</p>
    <div className="divide-y divide-white/[0.06] overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04] shadow-[0_8px_30px_rgba(0,0,0,.25)] backdrop-blur-xl">{children}</div>
  </div>
);

type RowProps = { icon: React.ComponentType<{ className?: string }>; tint: string; label: string; desc?: string; onClick?: () => void; right?: React.ReactNode };
const Row = ({ icon: Icon, tint, label, desc, onClick, right }: RowProps) => {
  const body = (
    <>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium leading-tight text-foreground">{label}</span>{desc && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{desc}</span>}</span>
      {right ?? <ChevronRight className="h-4 w-4 shrink-0 text-white/30" />}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-2.5 text-left";
  return onClick ? <button onClick={onClick} className={`${cls} transition-colors active:bg-white/[0.06]`}>{body}</button> : <div className={cls}>{body}</div>;
};

const SettingsPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { signOut, user, savedAccounts, switchAccount, removeSavedAccount, saveCurrentAccount } = useAuth();
  const currentUserId = user?.id;
  const { isAdmin, isModerator } = useRoles();
  // ?panel=archive (from the profile menu) opens a screen directly.
  const [activePanel, setActivePanel] = useState<Panel>(() => {
    const p = new URLSearchParams(location.search).get("panel") as Panel;
    return p && PANELS.includes(p as Exclude<Panel, null>) ? p : null;
  });
  const [pushState, setPushState] = useState("checking…");
  useEffect(() => { if (activePanel !== "notifications") return; const r = () => void pushStatus().then(setPushState); r(); window.addEventListener("prime:push-enable", r); window.addEventListener("focus", r); return () => { window.removeEventListener("prime:push-enable", r); window.removeEventListener("focus", r); }; }, [activePanel]);
  const [q, setQ] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [saving, setSaving] = useState(false);

  // Toggle states
  const [notifToggles, setNotifToggles] = useState(() => ({
    push: false,
    messages: true,
    calls: true,
    updates: true,
    ...readPreference("notifications", {}),
  }));
  const [reduceAnimations, setReduceAnimations] = useState(() => readPreference("reduce-motion", false));
  const [theme, setThemeState] = useState<Theme>(() => readPreference("theme", "dark"));
  const [colorTheme, setColorTheme] = useState<ColorTheme>(() => readPreference("color-theme", "obsidian"));
  const darkMode = theme !== "light";
  const setTheme = (value: Theme) => { setThemeState(value); savePreference("theme", value); };
  const setDarkMode = (value: boolean) => setTheme(value ? "dark" : "light");
  const updateColorTheme = (value: ColorTheme) => { setColorTheme(value); savePreference("color-theme", value); };
  const [changingPassword, setChangingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [creatorPrice, setCreatorPrice] = useState("50");
  const [creatorActive, setCreatorActive] = useState(false);
  const eligibility = useCreatorEligibility(activePanel === "creator");
  const [creatorSubscribers, setCreatorSubscribers] = useState<Array<CreatorSubscription & { profile?: AccountProfile }>>([]);
  const [mySubscriptions, setMySubscriptions] = useState<Array<CreatorSubscription & { profile?: AccountProfile }>>([]);
  const [monetizationLoading, setMonetizationLoading] = useState(false);
  const [monetizationSaving, setMonetizationSaving] = useState(false);
  const [settingsProfile, setSettingsProfile] = useState<{ display_name: string | null; username: string | null; avatar_url: string | null } | null>(null);
  const [storageUse, setStorageUse] = useState<{ used: string; total: string; percent: number } | null>(null);
  const [crushPreferences, setCrushPreferences] = useState(() => readPreference("crush-match-preferences", {
    facePrivacy: true,
    matchHistory: false,
    crushHistory: true,
    miniDemoPlayer: false,
  }));
  const [musicPreferences, setMusicPreferences] = useState(() => readPreference("global-music-preferences", {
    autoplay: false,
    favoriteGenres: [] as string[],
  }));

  const handleSignOut = async () => { await signOut(); toast.success("Signed out"); navigate("/auth"); };

  const loadProfile = async () => {
    if (!user) return;
    const { data } = await supabase.from("profiles").select("display_name, username, bio, links" as "display_name, username, bio").eq("user_id", user.id).single();
    if (data) { setDisplayName(data.display_name || ""); setUsername(data.username || ""); setBio(data.bio || ""); setLinks(asLinks((data as { links?: unknown }).links)); }
  };

  const saveProfile = async () => {
    if (!user) return;
    setSaving(true);
    const good = cleanLinks(links);
    if (good.length < links.filter((l) => l.url.trim()).length) { setSaving(false); toast.error("One of your links isn't a valid web address"); return; }
    const { error } = await supabase.from("profiles").update({ display_name: displayName, username, bio, links: good } as never).eq("user_id", user.id);
    if (!error) setLinks(good);
    setSaving(false);
    if (error) toast.error("Failed to save"); else toast.success("Profile updated!");
  };

  const changePassword = async () => {
    if (newPassword.length < 6) { toast.error("Password must be at least 6 characters"); return; }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setSaving(false);
    if (error) toast.error(error.message); else { toast.success("Password changed!"); setNewPassword(""); setChangingPassword(false); }
  };

  const loadCreatorData = useCallback(async () => {
    if (!currentUserId) return;
    setMonetizationLoading(true);
    try {
      const [creator, subscriptions] = await Promise.all([
        supabase.from("creator_profiles").select("monthly_price").eq("user_id", currentUserId).maybeSingle(),
        supabase.from("creator_subscriptions").select("*").eq("creator_id", currentUserId).order("started_at", { ascending: false }),
      ]);
      if (creator.error) throw creator.error;
      if (subscriptions.error) throw subscriptions.error;
      setCreatorActive(!!creator.data);
      setCreatorPrice(String(creator.data?.monthly_price ?? 50));
      const ids = [...new Set((subscriptions.data ?? []).map(item => item.subscriber_id))];
      const { data: profiles, error } = ids.length
        ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids)
        : { data: [], error: null };
      if (error) throw error;
      const byId = new Map((profiles ?? []).map(profile => [profile.user_id, profile]));
      setCreatorSubscribers((subscriptions.data ?? []).map(item => ({ ...item, profile: byId.get(item.subscriber_id) })));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't load the creator dashboard");
    } finally {
      setMonetizationLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    const loadSettingsSummary = async () => {
      const { data, error } = await supabase.from("profiles")
        .select("display_name, username, avatar_url")
        .eq("user_id", currentUserId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        toast.error("Couldn't load your account summary");
      } else {
        setSettingsProfile(data);
      }
      if (navigator.storage?.estimate) {
        try {
          const estimate = await navigator.storage.estimate();
          if (cancelled) return;
          const usage = estimate.usage ?? 0;
          const quota = estimate.quota ?? 0;
          const format = (bytes: number) => bytes >= 1024 ** 3
            ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
            : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
          setStorageUse({
            used: format(usage),
            total: quota ? format(quota) : "—",
            percent: quota ? Math.min(100, Math.round((usage / quota) * 100)) : 0,
          });
        } catch {
          if (!cancelled) toast.error("Couldn't read browser storage usage");
        }
      }
    };
    void loadSettingsSummary();
    return () => { cancelled = true; };
  }, [currentUserId]);

  useEffect(() => {
    void loadCreatorData();
  }, [loadCreatorData]);

  const updateCrushPreference = (key: keyof typeof crushPreferences, value: boolean) => {
    const next = { ...crushPreferences, [key]: value };
    setCrushPreferences(next);
    savePreference("crush-match-preferences", next);
  };

  const toggleFavoriteGenre = (genre: string) => {
    const favoriteGenres = musicPreferences.favoriteGenres.includes(genre)
      ? musicPreferences.favoriteGenres.filter(item => item !== genre)
      : [...musicPreferences.favoriteGenres, genre];
    const next = { ...musicPreferences, favoriteGenres };
    setMusicPreferences(next);
    savePreference("global-music-preferences", next);
  };

  const loadMySubscriptions = async () => {
    if (!user) return;
    setMonetizationLoading(true);
    try {
      const { data, error } = await supabase.from("creator_subscriptions").select("*")
        .eq("subscriber_id", user.id).order("started_at", { ascending: false });
      if (error) throw error;
      const ids = [...new Set((data ?? []).map(item => item.creator_id))];
      const { data: profiles, error: profileError } = ids.length
        ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const byId = new Map((profiles ?? []).map(profile => [profile.user_id, profile]));
      setMySubscriptions((data ?? []).map(item => ({ ...item, profile: byId.get(item.creator_id) })));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't load subscriptions");
    } finally {
      setMonetizationLoading(false);
    }
  };

  const saveCreatorProfile = async () => {
    if (!user) return;
    const price = Number(creatorPrice);
    if (!Number.isInteger(price) || price < 50 || price > 5000) {
      toast.error("Set a monthly price from 50 to 5,000 KES");
      return;
    }
    setMonetizationSaving(true);
    try {
      const { error } = await supabase.from("creator_profiles").upsert({ user_id: user.id, monthly_price: price });
      if (error) throw error;
      setCreatorActive(true);
      toast.success("Creator profile saved");
      await loadCreatorData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the creator profile");
    } finally {
      setMonetizationSaving(false);
    }
  };

  const cancelSubscription = async (creatorId: string) => {
    try {
      const { error } = await supabase.rpc("creator_cancel_subscription", { _creator_id: creatorId });
      if (error) throw error;
      toast.success("Subscription canceled. Access ends immediately; there is no refund.");
      await loadMySubscriptions();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't cancel subscription");
    }
  };


  const renderPanel = () => {
    switch (activePanel) {
      case "profile":
        return (
          <div className="space-y-4">
            <div>
              <label className="text-caption text-muted-foreground block mb-1.5">Display Name</label>
              <input value={displayName} onChange={e => setDisplayName(e.target.value)} className="w-full px-4 py-3 rounded-2xl bg-secondary/50 text-foreground text-sm outline-none" />
            </div>
            <div>
              <label className="text-caption text-muted-foreground block mb-1.5">Username</label>
              <input value={username} onChange={e => setUsername(e.target.value)} className="w-full px-4 py-3 rounded-2xl bg-secondary/50 text-foreground text-sm outline-none" />
            </div>
            <div>
              <label className="text-caption text-muted-foreground block mb-1.5">Bio</label>
              <textarea value={bio} onChange={e => setBio(e.target.value)} className="w-full px-4 py-3 rounded-2xl bg-secondary/50 text-foreground text-sm outline-none resize-none h-20" />
              <AiBioHelper name={displayName || username} current={bio} onPick={setBio} />
            </div>
            <div>
              <label className="text-caption text-muted-foreground block mb-1.5">Links</label>
              <ProfileLinksEditor links={links} onChange={setLinks} />
            </div>
            <button onClick={saveProfile} disabled={saving} className="depth-press w-full py-3 rounded-2xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        );
      case "notifications":
        return (
          <div className="space-y-3">
            <div className="liquid-glass rounded-2xl p-4 relative z-10 space-y-2">
              <p className="text-sm font-semibold text-foreground">Push notifications</p>
              <p className="text-xs text-muted-foreground">
                Get messages, calls, tips and payments as phone alerts even when Primegram is closed.
                Status: <span className="text-foreground">{pushState}</span>
              </p>
              <div className="flex gap-2">
                <button
                  className="depth-press rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                  onClick={async () => {
                    try {
                      await enablePush(user!.id);
                      const next = { ...notifToggles, push: true };
                      setNotifToggles(next); savePreference("notifications", next);
                      toast.success("Push notifications enabled on this device");
                    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't enable push"); }
                  }}
                >Enable on this device</button>
                <button
                  className="depth-press rounded-xl liquid-glass-subtle px-4 py-2 text-xs font-semibold text-foreground"
                  onClick={async () => {
                    try {
                      if (Capacitor.isNativePlatform()) { await sendNativeTest(); toast.success("Test notification sent"); return; }
                      if (typeof Notification === "undefined" || Notification.permission !== "granted") throw new Error("Enable notifications first.");
                      const { error } = await supabase.rpc("send_test_push" as never);
                      if (error) throw error;
                      toast.success("Test sent. It should arrive in a few seconds.");
                    } catch (e) { toast.error(e instanceof Error ? e.message : "Test failed"); }
                  }}
                >Send test</button>
              </div>
            </div>
            <NotificationPrefsPanel />
            {Object.entries(notifToggles).map(([key, val]) => (
              <div key={key} className="liquid-glass rounded-2xl p-4 flex items-center justify-between relative z-10">
                <span className="text-sm text-foreground capitalize">{key.replace(/([A-Z])/g, " $1")} Notifications</span>
                <Toggle on={val} onToggle={async () => {
                  if (key === "push" && !val) {
                    try { await enablePush(user!.id); toast.success("Push notifications enabled on this device"); }
                    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't enable push"); return; }
                  }
                  if (key === "push" && val) { void disablePush(); }
                  const next = { ...notifToggles, [key]: !val };
                  setNotifToggles(next); savePreference("notifications", next);
                }} />
              </div>
            ))}
          </div>
        );
      case "appicon":
        return <div className="space-y-3">{Capacitor.isNativePlatform() ? <AppIconPicker /> : <p className="liquid-glass relative z-10 rounded-2xl p-4 text-sm text-muted-foreground">Custom app icons are available in the Android app.</p>}</div>;
      case "privacy":
        return <PrivacyPanel only={["is_private"]} />;
      case "messages":
        return <PrivacyPanel only={["allow_dms", "show_activity"]} />;
      case "activity": return <YourActivityPanel />;
      case "archive": return <ArchivePanel />;
      case "time": return <TimeManagementPanel />;
      case "close_friends": return <PeopleListPanel list="close_friends" />;
      case "restricted": return <PeopleListPanel list="user_restricts" />;
      case "muted": return <PeopleListPanel list="user_mutes" />;
      case "favorites": return <PeopleListPanel list="user_favorites" />;
      case "hidden_words": return <HiddenWordsPanel />;
      case "tags": return <TagsPanel />;
      case "like_counts": return <LikeCountsPanel />;
      case "download": return <DownloadDataPanel />;
      case "aurora":
        return (
          <div className="space-y-3">
            <div className="relative z-10 flex items-center gap-3 rounded-2xl border border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/15 via-white/[0.04] to-cyan-500/15 p-4">
              <img src="/aurora/orb-core.webp" alt="" className="h-12 w-12 rounded-full" />
              <div><p className="text-sm font-semibold text-foreground">Aurora</p><p className="text-xs text-muted-foreground">Your assistant: voice, personality, hands-free, your PC, calls and Aurora Crush.</p></div>
            </div>
            {!isPlayBuild() && <AssistantSetupCard />}
            <AuroraVoicePicker />
            <AuroraPersonaCard />
            <PcConnectCard />
            <PhoneCallsCard />
            <section className="liquid-glass relative z-10 rounded-2xl p-4">
              <div className="mb-3 flex items-center gap-2"><Heart className="h-4 w-4 text-rose-300" /><h2 className="text-xs font-semibold text-foreground">Aurora Crush &amp; Match</h2></div>
              <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {[
                  { key: "facePrivacy" as const, label: "Facial Recognition Privacy", icon: Fingerprint },
                  { key: "matchHistory" as const, label: "Match History", icon: Heart },
                  { key: "crushHistory" as const, label: "Crush History", icon: Heart },
                  { key: "miniDemoPlayer" as const, label: "Mini Demo Player", icon: Music2 },
                ].map(item => (
                  <div key={item.key} className="flex items-center gap-2">
                    <item.icon className="h-4 w-4 text-rose-300/75" />
                    <span className="flex-1 text-[11px] text-foreground">{item.label}</span>
                    <Switch checked={crushPreferences[item.key]} onCheckedChange={value => updateCrushPreference(item.key, value)} aria-label={item.label} />
                  </div>
                ))}
              </div>
            </section>
            <button onClick={() => navigate("/forge")} className="relative z-10 w-full rounded-2xl border border-amber-300/25 bg-amber-300/10 px-4 py-3 text-left text-sm font-medium text-amber-100">Aurora Forge · Laboratory</button>
          </div>
        );
      case "music":
        return (
          <div className="space-y-3">
            <ShareListeningToggle />
            <section className="liquid-glass relative z-10 rounded-2xl p-4">
              <div className="mb-3 flex items-center gap-2"><Music2 className="h-4 w-4 text-pink-300" /><h2 className="text-xs font-semibold text-foreground">Global Music Preferences</h2></div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-3">
                  <div className="flex items-center gap-2"><Disc3 className="h-4 w-4 text-pink-300/75" /><span className="flex-1 text-[11px] text-foreground">Autoplay Background Tracks</span><Switch checked={musicPreferences.autoplay} onCheckedChange={value => {
                    const next = { ...musicPreferences, autoplay: value };
                    setMusicPreferences(next);
                    savePreference("global-music-preferences", next);
                  }} aria-label="Autoplay background tracks" /></div>
                  <div className="space-y-2">
                    <p className="text-[10px] text-muted-foreground">Favorite Genres</p>
                    <div className="flex flex-wrap gap-1.5">
                      {["Afrobeats", "Hip-hop", "R&B", "Pop"].map(genre => (
                        <button key={genre} onClick={() => toggleFavoriteGenre(genre)} className={`rounded-full border px-2 py-1 text-[9px] ${musicPreferences.favoriteGenres.includes(genre) ? "border-pink-400/40 bg-pink-500/15 text-pink-200" : "border-white/10 bg-white/5 text-white/55"}`}>{genre}</button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500/50 to-pink-500/40"><Music2 className="h-4 w-4 text-white" /></span>
                  <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold text-foreground">Primegram mini demo</p><p className="text-[9px] text-muted-foreground">Preference preview · playback not started</p></div>
                  <div className="flex h-7 items-center gap-0.5" aria-hidden="true">{[8, 15, 11, 20, 12, 17, 7, 14].map((height, index) => <span key={index} className="w-0.5 rounded-full bg-fuchsia-300/70" style={{ height }} />)}</div>
                </div>
              </div>
            </section>
          </div>
        );
      case "verification": return <div className="space-y-3"><VerificationCenter /></div>;
      case "apps": return <div className="space-y-3">{Capacitor.isNativePlatform() ? <AndroidDownloadCard /> : <DownloadAppsCard />}</div>;
      case "data": return <div className="space-y-3"><DataSaverToggle /></div>;
      case "accessibility":
        return (
          <div className="space-y-3">
            <div className="liquid-glass rounded-2xl p-4 flex items-center justify-between gap-3 relative z-10">
              <span><span className="block text-sm text-foreground">Reduce animations</span><span className="block text-xs text-muted-foreground">Fewer moving effects across the app.</span></span>
              <Toggle on={reduceAnimations} onToggle={() => { setReduceAnimations(!reduceAnimations); savePreference("reduce-motion", !reduceAnimations); }} />
            </div>
            <p className="liquid-glass rounded-2xl p-4 text-xs text-muted-foreground relative z-10">Alt text: add a description to your photos from the post's ⋯ menu › Edit, so screen readers can describe them. Auto captions for reels are in Content preferences.</p>
          </div>
        );
      case "blocked":
        return <BlockedPanel />;
      case "security":
        return (
          <div className="space-y-3">
            <button onClick={() => setChangingPassword(!changingPassword)} className="depth-press liquid-glass rounded-2xl p-4 w-full text-left relative z-10">
              <p className="text-sm font-semibold text-foreground mb-1">Change Password</p>
              <p className="text-caption text-muted-foreground">Update your password regularly</p>
            </button>
            {changingPassword && (
              <div className="space-y-3 px-1">
                <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password (min 6 chars)" className="w-full px-4 py-3 rounded-2xl bg-secondary/50 text-foreground text-sm outline-none" />
                <button onClick={changePassword} disabled={saving} className="depth-press w-full py-3 rounded-2xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
                  {saving ? "..." : "Update Password"}
                </button>
              </div>
            )}
            <SecurityExtras />
          </div>
        );
      case "appearance":
        return (
          <div className="space-y-3">
            <div className="liquid-glass rounded-2xl p-4 relative z-10">
              <p className="text-sm font-semibold text-foreground mb-2">App Theme</p>
              <div className="flex gap-2">
                {(["dark", "light", "auto"] as const).map(t => (
                  <Button key={t} variant={theme === t ? "default" : "secondary"} onClick={() => setTheme(t)} className="flex-1 capitalize">
                    {t}
                  </Button>
                ))}
              </div>
              <div className="mt-5 border-t border-white/10 pt-4">
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Accent palette</p>
                    <p className="text-[11px] text-muted-foreground">Choose a color mood for your liquid-glass interface.</p>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/[0.06] px-2 py-1 text-[10px] capitalize text-white/70">{colorTheme}</span>
                </div>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                  {([
                    ["obsidian", "Obsidian", "from-slate-400 to-slate-700"],
                    ["sapphire", "Sapphire", "from-blue-300 to-blue-700"],
                    ["emerald", "Emerald", "from-emerald-300 to-emerald-700"],
                    ["amethyst", "Amethyst", "from-violet-300 to-violet-700"],
                    ["sunset", "Sunset", "from-orange-300 to-pink-600"],
                    ["ruby", "Ruby", "from-red-300 to-red-700"],
                    ["ocean", "Ocean", "from-cyan-300 to-teal-700"],
                    ["rose", "Rose", "from-pink-300 to-fuchsia-700"],
                    ["amber", "Amber", "from-yellow-200 to-amber-600"],
                    ["lime", "Lime", "from-lime-200 to-green-600"],
                  ] as const).map(([value, label, gradient]) => (
                    <button key={value} type="button" onClick={() => updateColorTheme(value)} aria-label={`${label} color theme`} className={`group flex flex-col items-center gap-1.5 rounded-xl border p-1.5 transition hover:-translate-y-0.5 hover:bg-white/[0.08] ${colorTheme === value ? "border-white/70 bg-white/[0.12] shadow-[0_0_16px_rgba(255,255,255,.16)]" : "border-white/10 bg-white/[0.035]"}`}>
                      <span className={`h-7 w-7 rounded-full bg-gradient-to-br ${gradient} shadow-inner shadow-white/30`} />
                      <span className="text-[8px] text-white/65">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="liquid-glass rounded-2xl p-4 flex items-center justify-between relative z-10">
              <span className="text-sm text-foreground">Reduce Animations</span>
              <Toggle on={reduceAnimations} onToggle={() => { setReduceAnimations(!reduceAnimations); savePreference("reduce-motion", !reduceAnimations); }} />
            </div>
          </div>
        );
      case "darkmode":
        return (
          <div className="space-y-3">
            <div className="liquid-glass rounded-2xl p-4 flex items-center gap-3 relative z-10">
              {darkMode ? <Moon className="w-5 h-5 text-primary" /> : <Sun className="w-5 h-5 text-primary" />}
              <div className="flex-1">
                <p className="text-sm font-semibold text-foreground">Dark Mode {darkMode ? "Active" : "Off"}</p>
                <p className="text-caption text-muted-foreground">Easier on the eyes in low light</p>
              </div>
              <Toggle on={darkMode} onToggle={() => setDarkMode(!darkMode)} />
            </div>
          </div>
        );
      case "help":
        return <HelpPanel />;
      case "accounts":
        return (
          <div className="space-y-4">
            <AccountManagement
              user={user}
              savedAccounts={savedAccounts}
              switchAccount={switchAccount}
              onManageProfiles={() => undefined}
              onSwitched={label => toast.success(`Switched to ${label}`)}
              onSwitchError={error => toast.error(error instanceof Error ? error.message : "Couldn't switch accounts")}
            />
            <p className="text-sm text-muted-foreground">Saved sessions stay on this device for one-tap switching. Passwords are never saved.</p>
            <div className="space-y-2">
              {savedAccounts.map(account => (
                <div key={account.userId} className="liquid-glass rounded-2xl p-4 flex items-center gap-3 relative z-10">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">{account.label}</p>
                    <p className="text-caption text-muted-foreground">{account.userId === user?.id ? "Currently active" : "Saved on this device"}</p>
                  </div>
                  {account.userId !== user?.id && (
                    <>
                      <Button variant="secondary" onClick={async () => {
                        try { await switchAccount(account.userId); toast.success(`Switched to ${account.label}`); }
                        catch (error) { toast.error(error instanceof Error ? error.message : "Couldn't switch accounts"); }
                      }}>Switch</Button>
                      <Button variant="ghost" onClick={() => removeSavedAccount(account.userId)} aria-label={`Remove ${account.label}`}>Remove</Button>
                    </>
                  )}
                </div>
              ))}
            </div>
            <Button className="w-full" disabled={savedAccounts.length >= 10} onClick={async () => {
              try {
                await saveCurrentAccount();
                navigate("/auth?addAccount=1&next=%2Fsettings");
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Couldn't prepare another account");
              }
            }}>
              {savedAccounts.length >= 10 ? "Remove an account before adding another" : "Add another account"}
            </Button>
            <p className="text-xs text-muted-foreground">Account sessions are stored locally in this browser. Removing an account forgets its saved session on this device.</p>
          </div>
        );
      case "creator":
        return (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Set a monthly subscription price between 50 and 5,000 KES. Each purchase covers one prepaid month and does not auto-renew. Fans pay by card or M-Pesa and you get 85%, settled straight to your payout account (set it up below).</p>
            <label className="block text-sm text-foreground">
              Monthly price (KES)
              <input type="number" min="50" max="5000" step="1" value={creatorPrice} onChange={event => setCreatorPrice(event.target.value)} className="mt-2 w-full rounded-2xl bg-secondary/50 px-4 py-3 outline-none" />
            </label>
            {!creatorActive && <CreatorEligibilityList data={eligibility.data} loading={eligibility.loading} />}
            <Button className="w-full" disabled={monetizationSaving || (!creatorActive && !eligibility.data?.eligible)} onClick={() => void saveCreatorProfile()}>
              {monetizationSaving ? "Saving..." : creatorActive ? "Save Creator Plan" : eligibility.data?.eligible ? "Register as a Creator" : "Not eligible yet"}
            </Button>
            <PayoutSetup />
            {monetizationLoading ? <p className="text-sm text-muted-foreground">Loading dashboard...</p> : creatorActive && (
              <section className="liquid-glass rounded-2xl p-4 relative z-10">
                <h3 className="font-semibold text-foreground">Subscribers ({creatorSubscribers.filter(item => item.status === "active" && new Date(item.expires_at) > new Date()).length})</h3>
                <div className="mt-3 space-y-3">
                  {creatorSubscribers.length === 0 ? <p className="text-sm text-muted-foreground">Your subscribers will appear here.</p> : creatorSubscribers.map(item => (
                    <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="truncate text-foreground">{item.profile?.display_name || item.profile?.username || "Primegram member"}</span>
                      <span className="shrink-0 text-muted-foreground">{item.status === "active" && new Date(item.expires_at) > new Date() ? `Until ${new Date(item.expires_at).toLocaleDateString()}` : "Expired"}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        );
      case "content":
        return <ContentPanel />;
      case "supervision":
        return <SupervisionPanel />;
      case "subscriptions":
        return (
          <div className="space-y-3">
            {!isPlayBuild() && <PrimeMembershipCard />}
            <p className="text-sm text-muted-foreground">Purchases are prepaid for one month and do not auto-renew. Cancellation is immediate and does not issue a refund.</p>
            {monetizationLoading ? <p className="text-sm text-muted-foreground">Loading subscriptions...</p> : mySubscriptions.length === 0 ? (
              <p className="liquid-glass rounded-2xl p-4 text-sm text-muted-foreground relative z-10">You have no creator subscriptions.</p>
            ) : mySubscriptions.map(item => {
              const isActive = item.status === "active" && new Date(item.expires_at) > new Date();
              return (
                <div key={item.id} className="liquid-glass rounded-2xl p-4 flex items-center gap-3 relative z-10">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">{item.profile?.display_name || item.profile?.username || "Creator"}</p>
                    <p className="text-caption text-muted-foreground">{item.amount.toLocaleString()} KES · {isActive ? `ends ${new Date(item.expires_at).toLocaleDateString()}` : "inactive"}</p>
                  </div>
                  {isActive && <Button variant="destructive" onClick={() => void cancelSubscription(item.creator_id)}>Cancel</Button>}
                </div>
              );
            })}
          </div>
        );
      default: return null;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="liquid-glass-elevated safe-area-top">
        <div className="flex items-center gap-3 px-5 py-4 relative z-10">
          <button onClick={() => activePanel ? setActivePanel(null) : navigate(-1)} className="depth-press">
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </button>
          <span className="text-headline text-foreground text-base">
            {activePanel ? PANEL_TITLE[activePanel] : "Settings and activity"}
          </span>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activePanel ? (
          <motion.div key={activePanel} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-5 max-w-2xl mx-auto">
            {renderPanel()}
          </motion.div>
        ) : (
          <motion.div key="main" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mx-auto max-w-3xl space-y-3 px-4 py-4 sm:px-5">
            {/* Hero */}
            <section className="relative z-10 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-fuchsia-500/20 via-white/[0.04] to-cyan-500/15 p-4 backdrop-blur-xl">
              <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-fuchsia-500/25 blur-3xl" />
              <div className="relative flex items-center gap-4">
                <div className="h-16 w-16 shrink-0 rounded-full bg-gradient-to-tr from-fuchsia-400 via-rose-400 to-amber-300 p-[3px] shadow-[0_0_24px_rgba(217,70,239,.45)]">
                  <div className="h-full w-full overflow-hidden rounded-full border-2 border-background bg-secondary">
                    {settingsProfile?.avatar_url
                      ? <img src={settingsProfile.avatar_url} alt="" className="h-full w-full object-cover" />
                      : <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-primary">{(settingsProfile?.display_name || user?.email || "U")[0].toUpperCase()}</div>}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-bold text-foreground">{settingsProfile?.display_name || user?.user_metadata?.nickname || user?.email?.split("@")[0] || "Primegram user"}</p>
                  <p className="truncate text-sm text-muted-foreground">{settingsProfile?.username ? `@${settingsProfile.username}` : user?.email}</p>
                  <button onClick={() => { setActivePanel("profile"); void loadProfile(); }} className="mt-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-foreground active:bg-white/20">Edit profile</button>
                </div>
              </div>
              <div className="relative mt-4">
                <div className="flex justify-between text-[11px] text-muted-foreground"><span>Storage</span><span>{storageUse ? `${storageUse.used} of ${storageUse.total}` : "Unavailable"}</span></div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-fuchsia-400 to-cyan-300" style={{ width: `${storageUse?.percent ?? 0}%` }} /></div>
              </div>
            </section>

            {/* Search */}
            <label className="relative z-10 flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 backdrop-blur-xl">
              <Search className="h-4 w-4 text-white/40" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-white/35" />
            </label>

            {(() => {
              const go = (panel: Panel, open?: () => void) => () => { setActivePanel(panel); open?.(); };
              type Item = RowProps & { key: string };
              const groups: { title: string; items: Item[] }[] = [
                { title: "Your account", items: [
                  { key: "profile", icon: CircleUserRound, tint: "bg-sky-500/20 text-sky-300", label: "Edit profile", desc: "Name, username, bio and links", onClick: go("profile", () => void loadProfile()) },
                  { key: "security", icon: Shield, tint: "bg-amber-500/20 text-amber-300", label: "Password and security", desc: "Password and two-step login", onClick: go("security") },
                  { key: "verification", icon: BadgeCheck, tint: "bg-emerald-500/20 text-emerald-300", label: "Verification", desc: "Email, phone and ID checks", onClick: go("verification") },
                  { key: "insights", icon: BarChart3, tint: "bg-violet-500/20 text-violet-300", label: "Insights", desc: "Reach, best times to post, top posts, audience and your schedule", onClick: () => navigate("/insights") },
                  { key: "earnings", icon: WalletCards, tint: "bg-green-500/20 text-green-300", label: "Earnings", desc: "What you earned from tips, subscriptions, gifts and fundraisers", onClick: () => navigate("/earnings") },
                  { key: "appeals", icon: Shield, tint: "bg-rose-500/20 text-rose-300", label: "Appeals", desc: "See why something of yours was removed and ask for a second look", onClick: () => navigate("/appeals") },
                  { key: "getverified", icon: BadgeCheck, tint: "bg-sky-500/20 text-sky-300", label: "Get the blue tick", desc: "Send your ID. Admins review it and delete it after", onClick: () => navigate("/get-verified") },
                  { key: "findfriends", icon: UserPlus, tint: "bg-indigo-500/20 text-indigo-300", label: "Find friends", desc: readTeenState()?.isTeen ? "Not available for teen accounts" : "Find people from your contacts. Adults only, off by default", onClick: () => navigate("/find-friends") },
                  { key: "fundraisers", icon: HeartHandshake, tint: "bg-emerald-500/20 text-emerald-300", label: "Fundraisers", desc: "Donate to a cause, or start your own (adults with payouts)", onClick: () => navigate("/fundraisers") },
                  { key: "blend", icon: Blend, tint: "bg-fuchsia-500/20 text-fuchsia-300", label: "Blend", desc: "A shared reel feed with a friend. They must accept", onClick: () => navigate("/blend") },
                  { key: "friendmap", icon: MapPin, tint: "bg-rose-500/20 text-rose-300", label: "Friend Map", desc: readTeenState()?.isTeen ? "Not available for teen accounts" : "Share your area with people you pick. Off by default", onClick: () => navigate("/friend-map") },
                  { key: "supervision", icon: ShieldCheck, tint: "bg-teal-500/20 text-teal-300", label: "Supervision", desc: "Teen protections and parent controls", onClick: go("supervision") },
                  { key: "accounts", icon: Users, tint: "bg-indigo-500/20 text-indigo-300", label: "Accounts", desc: "Switch between accounts on this device", onClick: go("accounts") },
                  { key: "accountscenter", icon: Users, tint: "bg-fuchsia-500/20 text-fuchsia-300", label: "Accounts Center", desc: "Link your XORA, PIXEL and Nuron accounts and post to them too", onClick: () => navigate("/accounts-center") },
                ] },
                { title: "Aurora", items: [
                  { key: "aurora", icon: AuroraOrb, tint: "bg-gradient-to-br from-fuchsia-500/30 to-cyan-400/25", label: "Aurora", desc: "Voice, personality, hands-free, PC, calls and Crush", onClick: go("aurora") },
                ] },
                { title: "How you use Primegram", items: [
                  { key: "saved", icon: Bookmark, tint: "bg-white/10 text-foreground", label: "Saved", desc: "Posts and collections only you can see", onClick: () => navigate("/profile?tab=saved") },
                  { key: "archive", icon: Archive, tint: "bg-white/10 text-foreground", label: "Archive", desc: "Archived posts and your stories", onClick: go("archive") },
                  { key: "activity", icon: Activity, tint: "bg-white/10 text-foreground", label: "Your activity", desc: "Time spent, likes and comments", onClick: go("activity") },
                  { key: "notifications", icon: Bell, tint: "bg-red-500/20 text-red-300", label: "Notifications", desc: "Push, messages and calls", onClick: go("notifications") },
                  { key: "time", icon: Clock, tint: "bg-white/10 text-foreground", label: "Time management", desc: "Daily limit, quiet mode and breaks", onClick: go("time") },
                ] },
                { title: "Who can see your content", items: [
                  { key: "privacy", icon: Lock, tint: "bg-emerald-500/20 text-emerald-300", label: "Account privacy", desc: "Public or private", onClick: go("privacy") },
                  { key: "close_friends", icon: Star, tint: "bg-green-500/20 text-green-300", label: "Close friends", desc: "Who sees your Close friends stories", onClick: go("close_friends") },
                  { key: "blocked", icon: Ban, tint: "bg-rose-500/20 text-rose-300", label: "Blocked", desc: "People you've blocked", onClick: go("blocked") },
                ] },
                { title: "How others can interact with you", items: [
                  { key: "messages", icon: MessageCircle, tint: "bg-white/10 text-foreground", label: "Messages and activity status", desc: "Who can message you, and online status", onClick: go("messages") },
                  { key: "tags", icon: AtSign, tint: "bg-white/10 text-foreground", label: "Tags and mentions", desc: "Who can tag you", onClick: go("tags") },
                  { key: "restricted", icon: MessageSquareWarning, tint: "bg-white/10 text-foreground", label: "Restricted", desc: "Their comments only show to them", onClick: go("restricted") },
                  { key: "hidden_words", icon: EyeOff, tint: "bg-white/10 text-foreground", label: "Hidden words", desc: "Hide comments with words you choose", onClick: go("hidden_words") },
                ] },
                { title: "What you see", items: [
                  { key: "favorites", icon: Star, tint: "bg-yellow-500/20 text-yellow-300", label: "Favorites", desc: "People in your Favorites feed", onClick: go("favorites") },
                  { key: "muted", icon: BellOff, tint: "bg-white/10 text-foreground", label: "Muted accounts", desc: "Hidden from your feed and stories", onClick: go("muted") },
                  { key: "like_counts", icon: HeartOff, tint: "bg-white/10 text-foreground", label: "Like counts", desc: "Hide likes on other people's posts", onClick: go("like_counts") },
                  { key: "content", icon: Sparkles, tint: "bg-cyan-500/20 text-cyan-300", label: "Content preferences", desc: "Captions, search and reels", onClick: go("content") },
                ] },
                { title: "Your app and media", items: [
                  { key: "language", icon: Languages, tint: "bg-sky-500/20 text-sky-300", label: "Language", desc: `App: ${languageByCode(getAppLanguage())?.native ?? "English"} · videos and translation`, onClick: () => navigate("/language") },
                  { key: "appearance", icon: Palette, tint: "bg-fuchsia-500/20 text-fuchsia-300", label: "Appearance", desc: "Themes and colors", onClick: go("appearance") },
                  { key: "dark", icon: Moon, tint: "bg-violet-500/20 text-violet-300", label: "Dark mode", desc: darkMode ? "On" : "Off", right: <Switch checked={darkMode} onCheckedChange={setDarkMode} aria-label="Dark Mode" /> },
                  ...(Capacitor.isNativePlatform() ? [{ key: "appicon", icon: Sparkles, tint: "bg-sky-500/20 text-sky-300", label: "App icon", desc: "Premium · choose your home-screen icon", onClick: go("appicon") }] : []),
                  { key: "download", icon: Download, tint: "bg-white/10 text-foreground", label: "Download your information", desc: "A copy of everything you've shared", onClick: go("download") },
                  { key: "accessibility", icon: Accessibility, tint: "bg-white/10 text-foreground", label: "Accessibility", desc: "Animations and alt text", onClick: go("accessibility") },
                  { key: "music", icon: Music2, tint: "bg-pink-500/20 text-pink-300", label: "Music", desc: "Listening activity, autoplay and genres", onClick: go("music") },
                  { key: "apps", icon: Download, tint: "bg-white/10 text-foreground", label: "Download Primegram", desc: "Android, Windows and Mac", onClick: go("apps") },
                  { key: "data", icon: Signal, tint: "bg-white/10 text-foreground", label: "Data usage and media quality", desc: "Data saver", onClick: go("data") },
                ] },
                { title: "Creator and money", items: [
                  ...(isPlayBuild() ? [{ key: "playpremium", icon: BadgeCheck, tint: "bg-[#0866FF]/20 text-[#4A9BFF]", label: "Primegram Premium", desc: "Subscribe with Google Play", onClick: () => navigate("/play-premium") }] : []),
                  { key: "premium", icon: BadgeCheck, tint: "bg-[#0866FF]/20 text-[#4A9BFF]", label: "Primegram Premium", desc: "Perks, app icons and, after an ID check, your tick", onClick: () => navigate("/extreme?tab=verified") },
                  { key: "wallet", icon: WalletCards, tint: "bg-green-500/20 text-green-300", label: "Wallet", desc: "Balance, top up and withdraw", onClick: () => navigate("/wallet") },
                  { key: "extreme", icon: Rocket, tint: "bg-primary/20 text-primary", label: "Prime Extreme", desc: "Boosts and premium tools", onClick: () => navigate("/extreme") },
                  { key: "creator", icon: Users, tint: "bg-pink-500/20 text-pink-300", label: "Creator dashboard", desc: creatorActive ? "Manage plan and subscribers" : "Register as a creator", onClick: go("creator", () => void loadCreatorData()) },
                  { key: "subs", icon: Heart, tint: "bg-orange-500/20 text-orange-300", label: "Subscriptions", desc: "Creators you support", onClick: go("subscriptions", () => void loadMySubscriptions()) },
                ] },
                { title: "More info and support", items: [
                  { key: "help", icon: HelpCircle, tint: "bg-teal-500/20 text-teal-300", label: "Help", desc: "FAQs and contact", onClick: go("help") },
                  { key: "about", icon: Info, tint: "bg-white/10 text-foreground", label: "About", desc: "Primegram, terms and privacy policy", onClick: () => navigate("/about") },
                  { key: "terms", icon: FileText, tint: "bg-white/10 text-foreground", label: "Terms of use", onClick: () => navigate("/terms") },
                  { key: "privacy_policy", icon: FileText, tint: "bg-white/10 text-foreground", label: "Privacy policy", onClick: () => navigate("/privacy") },
                  ...(isAdmin || isModerator ? [{ key: "admin", icon: Shield, tint: "bg-red-500/25 text-red-300", label: "Admin console", desc: "Moderation, users and reports", onClick: () => navigate("/admin") }] : []),
                ] },
              ];
              const needle = q.trim().toLowerCase();
              const shown = groups.map(g => ({ ...g, items: g.items.filter(i => !(isPlayBuild() && NOT_ON_PLAY.includes(i.key)) && (!needle || `${i.label} ${i.desc ?? ""}`.toLowerCase().includes(needle))) })).filter(g => g.items.length);
              return (
                <>
                  {shown.length === 0 && <p className="relative z-10 py-8 text-center text-sm text-muted-foreground">No settings match "{q}".</p>}
                  {shown.map(g => <Group key={g.title} title={g.title}>{g.items.map(({ key, ...r }) => <Row key={key} {...r} />)}</Group>)}
                </>
              );
            })()}

            <p className="relative z-10 -mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">Login</p>
            <button onClick={async () => {
              try { await saveCurrentAccount(); navigate("/auth?addAccount=1&next=%2Fsettings"); }
              catch (error) { toast.error(error instanceof Error ? error.message : "Couldn't prepare another account"); }
            }} className="depth-press relative z-10 flex w-full items-center justify-center gap-2 rounded-3xl border border-white/10 bg-white/[0.04] py-3.5 text-[15px] font-semibold text-primary backdrop-blur-xl">
              <UserPlus className="h-4 w-4" /> Add account
            </button>
            <motion.button initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} onClick={handleSignOut}
              className="depth-press relative z-10 flex w-full items-center justify-center gap-2 rounded-3xl border border-red-400/25 bg-red-500/10 py-3.5 text-[15px] font-semibold text-red-300 backdrop-blur-xl">
              <LogOut className="h-4 w-4" /> Log out{settingsProfile?.username ? ` ${settingsProfile.username}` : ""}
            </motion.button>
            <p className="relative z-10 pb-4 text-center text-[11px] text-white/30">Primegram Extreme · primegramx.co.ke</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default SettingsPage;
