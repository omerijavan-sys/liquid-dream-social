import { isPlayBuild } from "@/utils/playStore";
import { pickVideoMime, videoExt } from "@/utils/media";
import { BLANK_POSTER } from "@/lib/blankPoster";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { paystackCheckout } from "@/lib/paystackCheckout";
import { ArrowLeft, Gift, Heart, Loader2, Mic, MicOff, RefreshCw, Send, UserMinus, UserPlus, Users, Video, VideoOff, X } from "lucide-react";
import { toast } from "sonner";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { loadRtcConfig } from "@/utils/iceConfig";
import MediaEditor from "@/components/MediaEditor";
import { publishToRelay, relayAvailable, watchRelay } from "@/lib/liveSfu";

type Stream = { id: string; host_id: string; title: string | null; status: "live" | "ended"; started_at: string; likes?: number };
type Sig = { from: string; to: string; kind: "offer" | "answer" | "ice"; data: any };
type Comment = { id: string; user_id: string; content: string; name?: string };
/** Which incoming stream is the host and which is the guest (stream ids survive WebRTC). */
type Layout = { host: string | null; guest: string | null; guestId: string | null };

const viewersPeakText = (n: number) => (n ? `${n} ${n === 1 ? "person" : "people"} watched.` : "No one joined this time.");
const MAX_VIEWERS = 12; // direct connections to the host's phone; more than this watch through the relay (liveSfu)

/** Host (/live/new) and viewer (/live/:id) screen for Primegram Live. */
const LivePage = () => {
  const { id } = useParams();
  const isHost = !id;
  const { user } = useAuth();
  const me = user?.id ?? "";
  const navigate = useNavigate();

  const [stream, setStream] = useState<Stream | null>(null);
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState<"setup" | "starting" | "live" | "ended" | "loading" | "full">(isHost ? "setup" : "loading");
  const [viewers, setViewers] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState("");
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftBusy, setGiftBusy] = useState(false);
  const [hearts, setHearts] = useState<{ k: number; x: number }[]>([]);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [needsTap, setNeedsTap] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [hostName, setHostName] = useState("");

  const videoRef = useRef<HTMLVideoElement>(null);
  const localRef = useRef<MediaStream | null>(null);
  const chRef = useRef<RealtimeChannel | null>(null);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const pendingIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const rtcRef = useRef<RTCConfiguration | null>(null);
  const names = useRef(new Map<string, string>());
  const peakRef = useRef(0);
  const endedRef = useRef(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const recChunks = useRef<Blob[]>([]);
  const [recording, setRecording] = useState<File | null>(null);
  const [editing, setEditing] = useState(false);

  // Live with a guest, like Instagram: a viewer asks to join, the host accepts, and the guest's camera is shown
  // split-screen. The guest sends their camera to the host, who forwards it to every viewer.
  const [requests, setRequests] = useState<string[]>([]);
  const [reqOpen, setReqOpen] = useState(false);
  const [guestId, setGuestId] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [requested, setRequested] = useState(false);
  const [amGuest, setAmGuest] = useState(false);
  const guestVideoRef = useRef<HTMLVideoElement>(null);
  const guestPc = useRef<RTCPeerConnection | null>(null);
  const guestStream = useRef<MediaStream | null>(null); // host: the guest's camera as received; guest: my own camera
  const guestRef = useRef<string | null>(null); // host: the accepted guest
  const guestSenders = useRef(new Map<string, RTCRtpSender[]>());
  const guestIce = useRef<RTCIceCandidateInit[]>([]);
  const requestedRef = useRef(false);
  const amGuestRef = useRef(false);
  const layoutRef = useRef<Layout>({ host: null, guest: null, guestId: null });
  const remoteStreams = useRef(new Map<string, MediaStream>());
  const renegTimer = useRef<number>();
  const [likes, setLikes] = useState(0);
  const [relay, setRelay] = useState(false);
  const unsentLikes = useRef(0);
  const lastHeart = useRef(0);
  const offered = useRef(new Set<string>()); // host: viewers given a direct connection
  const relayPc = useRef<RTCPeerConnection | null>(null);
  const relayBusy = useRef(false);

  const nameOf = useCallback(async (uid: string) => {
    if (names.current.has(uid)) return names.current.get(uid)!;
    const { data } = await supabase.from("profiles").select("username,display_name").eq("user_id", uid).maybeSingle();
    const n = data?.username || data?.display_name || "user";
    names.current.set(uid, n);
    return n;
  }, []);

  const sendSig = (s: Sig) => { void chRef.current?.send({ type: "broadcast", event: "sig", payload: s }); };
  const sendGuestSig = (s: Sig) => { void chRef.current?.send({ type: "broadcast", event: "gsig", payload: s }); };
  const cast = (event: string, payload: Record<string, unknown>) => { void chRef.current?.send({ type: "broadcast", event, payload }); };

  /** Viewer: shows each incoming stream in the main or the guest video. */
  const placeStreams = () => {
    const { host, guest } = layoutRef.current;
    remoteStreams.current.forEach((st, sid) => {
      if (guest && sid === guest) {
        const gv = guestVideoRef.current;
        if (!amGuestRef.current && gv && gv.srcObject !== st) { gv.srcObject = st; gv.muted = false; void gv.play().catch(() => undefined); }
      } else if (sid === host || (!host && !videoRef.current?.srcObject)) {
        const v = videoRef.current;
        if (v && v.srcObject !== st) {
          v.srcObject = st;
          v.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
          setHasVideo(true);
        }
      }
    });
  };

  /** Host: sends the guest's camera to a viewer (never back to the guest). */
  const addGuestTracks = (peer: string, pc: RTCPeerConnection) => {
    const gs = guestStream.current;
    if (!isHost || !gs || peer === guestRef.current) return;
    const have = guestSenders.current.get(peer) ?? [];
    for (const t of gs.getTracks()) if (!have.some((x) => x.track === t)) have.push(pc.addTrack(t, gs));
    guestSenders.current.set(peer, have);
  };

  /** Host: offers again to every viewer after the guest joins or leaves. */
  const renegotiate = (attempt = 0) => {
    window.clearTimeout(renegTimer.current);
    renegTimer.current = window.setTimeout(() => {
      let busy = false;
      pcs.current.forEach(async (pc, peer) => {
        if (pc.signalingState !== "stable") { busy = true; return; }
        try {
          const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
          sendSig({ from: me, to: peer, kind: "offer", data: pc.localDescription });
        } catch (e) { console.error("live renegotiate", e); }
      });
      if (busy && attempt < 3) renegotiate(attempt + 1);
    }, attempt ? 1200 : 300);
  };

  const sendLayout = () => {
    if (!isHost) return;
    const gs = guestStream.current;
    cast("layout", { host: localRef.current?.id ?? null, guest: gs?.id ?? null, guestId: gs ? guestRef.current : null });
  };

  /** Host: ends the guest spot and takes their camera off everyone's screen. */
  const endGuest = (notify = true) => {
    const g = guestRef.current;
    if (!g) return;
    if (notify) cast("guest-end", { to: g });
    guestPc.current?.close(); guestPc.current = null;
    guestStream.current = null; guestRef.current = null; guestIce.current = [];
    setGuestId(null);
    if (guestVideoRef.current) guestVideoRef.current.srcObject = null;
    guestSenders.current.forEach((senders, peer) => {
      const pc = pcs.current.get(peer);
      senders.forEach((x) => { try { pc?.removeTrack(x); } catch { /* connection already closed */ } });
    });
    guestSenders.current.clear();
    sendLayout();
    renegotiate();
  };

  const acceptGuest = (uid: string) => {
    if (guestRef.current) endGuest();
    guestRef.current = uid;
    setGuestId(uid);
    setGuestName(names.current.get(uid) ?? "");
    setRequests((r) => r.filter((x) => x !== uid));
    setReqOpen(false);
    cast("guest-accept", { to: uid });
  };

  /** Viewer: the host said yes, so open the camera and send it to the host. */
  const startGuest = async (hostId: string) => {
    requestedRef.current = false; setRequested(false);
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 640 } } });
      guestStream.current = st;
      rtcRef.current ??= await loadRtcConfig();
      const gpc = new RTCPeerConnection(rtcRef.current);
      guestPc.current = gpc;
      st.getTracks().forEach((t) => gpc.addTrack(t, st));
      gpc.onicecandidate = (e) => { if (e.candidate) sendGuestSig({ from: me, to: hostId, kind: "ice", data: e.candidate.toJSON() }); };
      gpc.onconnectionstatechange = () => { if (gpc.connectionState === "failed") { stopGuest(true); toast.error("Lost the connection to the host"); } };
      const offer = await gpc.createOffer(); await gpc.setLocalDescription(offer);
      sendGuestSig({ from: me, to: hostId, kind: "offer", data: gpc.localDescription });
      amGuestRef.current = true; setAmGuest(true);
      const gv = guestVideoRef.current;
      if (gv) { gv.srcObject = st; gv.muted = true; void gv.play().catch(() => undefined); }
      toast.success("You're live with the host");
    } catch {
      toast.error("Allow camera and microphone to join the live");
      cast("guest-leave", { from: me });
    }
  };

  /** Viewer: leave the guest spot (or tidy up after the host ended it). */
  const stopGuest = (notify: boolean) => {
    if (notify) cast("guest-leave", { from: me });
    guestPc.current?.close(); guestPc.current = null;
    guestStream.current?.getTracks().forEach((t) => t.stop()); guestStream.current = null;
    guestIce.current = [];
    if (guestVideoRef.current) guestVideoRef.current.srcObject = null;
    amGuestRef.current = false; setAmGuest(false);
  };

  const requestToJoin = () => {
    if (requestedRef.current || amGuestRef.current) return;
    requestedRef.current = true; setRequested(true);
    cast("join-request", { from: me });
    toast("Request sent. You'll go live once the host accepts.");
  };

  const makePc = useCallback(async (peer: string) => {
    let pc = pcs.current.get(peer);
    if (pc) return pc;
    rtcRef.current ??= await loadRtcConfig();
    pc = new RTCPeerConnection(rtcRef.current);
    pcs.current.set(peer, pc);
    pc.onicecandidate = (e) => { if (e.candidate) sendSig({ from: me, to: peer, kind: "ice", data: e.candidate.toJSON() }); };
    if (isHost) {
      localRef.current?.getTracks().forEach((t) => pc!.addTrack(t, localRef.current!));
      addGuestTracks(peer, pc);
    } else {
      pc.ontrack = (e) => {
        const st = e.streams[0]; if (!st) return;
        remoteStreams.current.set(st.id, st);
        placeStreams();
      };
    }
    pc.onconnectionstatechange = () => {
      if (pc!.connectionState === "failed" || pc!.connectionState === "closed") { pcs.current.delete(peer); }
    };
    return pc;
  }, [isHost, me]);

  const dropPeer = (peer: string) => {
    offered.current.delete(peer);
    pcs.current.get(peer)?.close(); pcs.current.delete(peer); pendingIce.current.delete(peer); guestSenders.current.delete(peer);
    if (peer === guestRef.current) endGuest(false);
  };

  /** Joins the signalling channel for a stream. Host offers to every viewer that shows up; viewers answer. */
  const joinChannel = useCallback((sid: string, hostId: string) => {
    const ch = supabase.channel(`live-${sid}`, { config: { broadcast: { self: false }, presence: { key: me } } });
    chRef.current = ch;
    ch.on("broadcast", { event: "sig" }, async ({ payload }: { payload: Sig }) => {
      if (payload.to !== me) return;
      const peer = payload.from;
      try {
        if (payload.kind === "offer" && !isHost) {
          const pc = await makePc(peer);
          await pc.setRemoteDescription(new RTCSessionDescription(payload.data));
          for (const c of pendingIce.current.get(peer) ?? []) await pc.addIceCandidate(c).catch(() => undefined);
          pendingIce.current.delete(peer);
          const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
          sendSig({ from: me, to: peer, kind: "answer", data: pc.localDescription });
        } else if (payload.kind === "answer" && isHost) {
          const pc = pcs.current.get(peer);
          if (pc && pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(payload.data));
            for (const c of pendingIce.current.get(peer) ?? []) await pc.addIceCandidate(c).catch(() => undefined);
            pendingIce.current.delete(peer);
          }
        } else if (payload.kind === "ice") {
          const pc = pcs.current.get(peer);
          if (pc?.remoteDescription) await pc.addIceCandidate(payload.data).catch(() => undefined);
          else pendingIce.current.set(peer, [...(pendingIce.current.get(peer) ?? []), payload.data]);
        }
      } catch (e) { console.error("live signal", e); }
    });
    ch.on("broadcast", { event: "heart" }, () => floatHeart());
    ch.on("broadcast", { event: "overflow" }, ({ payload }: { payload: { to?: string[] } }) => {
      if (!isHost && payload.to?.includes(me)) void joinRelay(sid);
    });
    // Guest signalling: the guest's camera goes to the host on its own connection.
    ch.on("broadcast", { event: "gsig" }, async ({ payload }: { payload: Sig }) => {
      if (payload.to !== me) return;
      try {
        if (isHost) {
          if (payload.from !== guestRef.current) return;
          if (payload.kind === "offer") {
            guestPc.current?.close();
            rtcRef.current ??= await loadRtcConfig();
            const gpc = new RTCPeerConnection(rtcRef.current);
            guestPc.current = gpc;
            gpc.onicecandidate = (e) => { if (e.candidate) sendGuestSig({ from: me, to: payload.from, kind: "ice", data: e.candidate.toJSON() }); };
            gpc.ontrack = (e) => {
              const st = e.streams[0]; if (!st) return;
              guestStream.current = st;
              const gv = guestVideoRef.current;
              if (gv && gv.srcObject !== st) { gv.srcObject = st; gv.muted = false; void gv.play().catch(() => undefined); }
              pcs.current.forEach((pc, peer) => addGuestTracks(peer, pc));
              sendLayout();
              renegotiate();
            };
            gpc.onconnectionstatechange = () => { if (gpc.connectionState === "failed") endGuest(); };
            await gpc.setRemoteDescription(new RTCSessionDescription(payload.data));
            for (const c of guestIce.current) await gpc.addIceCandidate(c).catch(() => undefined);
            guestIce.current = [];
            const ans = await gpc.createAnswer(); await gpc.setLocalDescription(ans);
            sendGuestSig({ from: me, to: payload.from, kind: "answer", data: gpc.localDescription });
          } else if (payload.kind === "ice") {
            if (guestPc.current?.remoteDescription) await guestPc.current.addIceCandidate(payload.data).catch(() => undefined);
            else guestIce.current.push(payload.data);
          }
        } else {
          const gpc = guestPc.current;
          if (!gpc || payload.from !== hostId) return;
          if (payload.kind === "answer" && gpc.signalingState === "have-local-offer") {
            await gpc.setRemoteDescription(new RTCSessionDescription(payload.data));
            for (const c of guestIce.current) await gpc.addIceCandidate(c).catch(() => undefined);
            guestIce.current = [];
          } else if (payload.kind === "ice") {
            if (gpc.remoteDescription) await gpc.addIceCandidate(payload.data).catch(() => undefined);
            else guestIce.current.push(payload.data);
          }
        }
      } catch (e) { console.error("live guest signal", e); }
    });
    ch.on("broadcast", { event: "join-request" }, ({ payload }: { payload: { from?: string } }) => {
      const from = payload.from;
      if (!isHost || !from || from === me || from === guestRef.current) return;
      void nameOf(from).then((n) => {
        setRequests((r) => (r.includes(from) ? r : [...r, from]));
        toast(`${n} wants to join your live`);
      });
    });
    ch.on("broadcast", { event: "guest-accept" }, ({ payload }: { payload: { to?: string } }) => {
      if (!isHost && payload.to === me && requestedRef.current) void startGuest(hostId);
    });
    ch.on("broadcast", { event: "guest-end" }, ({ payload }: { payload: { to?: string } }) => {
      if (!isHost && payload.to === me && amGuestRef.current) { stopGuest(false); toast("The host ended your guest spot"); }
    });
    ch.on("broadcast", { event: "guest-leave" }, ({ payload }: { payload: { from?: string } }) => {
      if (isHost && payload.from && payload.from === guestRef.current) { endGuest(false); toast("Your guest left"); }
    });
    ch.on("broadcast", { event: "layout" }, ({ payload }: { payload: Layout }) => {
      if (isHost) return;
      layoutRef.current = payload;
      setGuestId(payload.guestId);
      if (payload.guestId) void nameOf(payload.guestId).then(setGuestName);
      if (!payload.guest && !amGuestRef.current && guestVideoRef.current) guestVideoRef.current.srcObject = null;
      placeStreams();
    });
    ch.on("presence", { event: "sync" }, () => {
      const ids = Object.keys(ch.presenceState()).filter((i) => i !== hostId);
      setViewers(ids.length);
      if (ids.length > peakRef.current) peakRef.current = ids.length;
      if (!isHost) return;
      setRequests((r) => r.filter((x) => ids.includes(x)));
      [...pcs.current.keys()].forEach((p) => { if (!ids.includes(p)) dropPeer(p); });
      if (guestRef.current && !ids.includes(guestRef.current)) endGuest(false);
      sendLayout();
      const overflow: string[] = [];
      ids.forEach(async (peer) => {
        if (peer === me || offered.current.has(peer)) return;
        if (offered.current.size >= MAX_VIEWERS) { overflow.push(peer); return; }
        offered.current.add(peer);
        const pc = await makePc(peer);
        const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
        sendSig({ from: me, to: peer, kind: "offer", data: pc.localDescription });
      });
      if (overflow.length) void serveOverflow(sid, overflow);
    });
    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") await ch.track({ at: Date.now() });
    });
  }, [isHost, makePc, me]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Host: sends the video to the relay once, then tells viewers who don't fit to watch it there. */
  const serveOverflow = async (sid: string, peers: string[]) => {
    if (!relayPc.current) {
      if (relayBusy.current || !localRef.current) return;
      relayBusy.current = true;
      try {
        relayPc.current = await publishToRelay(sid, localRef.current);
        const pc = relayPc.current;
        if (pc) pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") { pc.close(); relayPc.current = null; } };
      } catch (e) { console.error("live relay publish", e); }
      finally { relayBusy.current = false; }
      if (!relayPc.current) return;
    }
    cast("overflow", { to: peers });
  };

  /** Viewer: the direct places are taken, so watch through the relay. */
  const joinRelay = async (sid: string) => {
    if (relayPc.current || relayBusy.current) return;
    relayBusy.current = true;
    try {
      for (let attempt = 0; attempt < 6 && chRef.current; attempt++) {
        try {
          const pc = await watchRelay(sid, (st) => {
            const v = videoRef.current;
            if (!v) return;
            if (v.srcObject !== st) v.srcObject = st;
            v.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true));
            setHasVideo(true);
          });
          if (pc === "none") { setPhase("full"); return; }
          if (!chRef.current) { pc.close(); return; }
          relayPc.current = pc;
          pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") { pc.close(); relayPc.current = null; void joinRelay(sid); } };
          return;
        } catch (e) { console.error("live relay watch", e); await new Promise((ok) => setTimeout(ok, 2000)); }
      }
      toast.error("Couldn't load the video. Leave and join again.");
    } finally { relayBusy.current = false; }
  };

  const floatHeart = () => {
    const k = Date.now() + Math.random();
    setHearts((h) => [...h.slice(-12), { k, x: 10 + Math.random() * 60 }]);
    setTimeout(() => setHearts((h) => h.filter((x) => x.k !== k)), 2200);
  };

  const cleanup = useCallback(() => {
    window.clearTimeout(renegTimer.current);
    relayPc.current?.close(); relayPc.current = null; offered.current.clear();
    guestPc.current?.close(); guestPc.current = null;
    if (!isHost) guestStream.current?.getTracks().forEach((t) => t.stop());
    guestStream.current = null;
    pcs.current.forEach((pc) => pc.close()); pcs.current.clear();
    localRef.current?.getTracks().forEach((t) => t.stop()); localRef.current = null;
    if (chRef.current) { void supabase.removeChannel(chRef.current); chRef.current = null; }
  }, [isHost]);

  // Host: open the camera for the preview.
  useEffect(() => {
    if (!isHost) return;
    let dead = false;
    navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 1280 } } })
      .then((s) => { if (dead) { s.getTracks().forEach((t) => t.stop()); return; } localRef.current = s; if (videoRef.current) videoRef.current.srcObject = s; })
      .catch(() => toast.error("Allow camera and microphone to go live."));
    return () => { dead = true; };
  }, [isHost]);

  // Viewer: load the stream and join.
  useEffect(() => {
    if (isHost || !id || !me) return;
    let dead = false;
    (async () => {
      const { data } = await (supabase as any).from("live_streams").select("id,host_id,title,status,started_at,likes").eq("id", id).maybeSingle();
      if (dead) return;
      if (!data || data.status !== "live") { setPhase("ended"); return; }
      setStream(data as Stream);
      setLikes((data as Stream).likes ?? 0);
      void nameOf(data.host_id).then(setHostName);
      joinChannel(data.id, data.host_id);
      setPhase("live");
    })();
    return () => { dead = true; };
  }, [id, isHost, me, joinChannel, nameOf]);

  // Chat + "stream ended" for everyone in the stream.
  const sid = stream?.id;
  useEffect(() => {
    if (!sid) return;
    void (supabase as any).from("live_comments").select("id,user_id,content").eq("stream_id", sid).order("created_at", { ascending: false }).limit(40).then(async ({ data }) => {
      const rows = ((data ?? []) as Comment[]).reverse();
      await Promise.all(rows.map((r) => nameOf(r.user_id)));
      setComments(rows.map((r) => ({ ...r, name: names.current.get(r.user_id) })));
    });
    const c = supabase.channel(`live-chat-${sid}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_comments", filter: `stream_id=eq.${sid}` }, async ({ new: row }) => {
        const r = row as Comment; r.name = await nameOf(r.user_id);
        setComments((p) => [...p.slice(-60), r]);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_streams", filter: `id=eq.${sid}` }, ({ new: row }) => {
        const now = row as Stream;
        setLikes((n) => Math.max(n, now.likes ?? 0));
        if (now.status === "ended" && !isHost) { cleanup(); setPhase("ended"); }
      })
      .subscribe();
    return () => { void supabase.removeChannel(c); };
  }, [sid, isHost, nameOf, cleanup]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [comments.length]);

  const goLive = async () => {
    if (!me || !localRef.current) { toast.error("Camera isn't ready yet."); return; }
    setPhase("starting");
    const { data, error } = await (supabase as any).from("live_streams").insert({ host_id: me, title: title.trim() || null }).select("id,host_id,title,status,started_at").single();
    if (error || !data) { toast.error(error?.message ?? "Couldn't start the live."); setPhase("setup"); return; }
    setStream(data as Stream);
    joinChannel(data.id, me);
    setPhase("live");
    // Keep a copy of the broadcast on this phone so it can be posted afterwards.
    try {
      const mime = pickVideoMime();
      recChunks.current = [];
      const rec = new MediaRecorder(localRef.current, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 3_000_000 });
      rec.ondataavailable = (e) => { if (e.data.size) recChunks.current.push(e.data); };
      rec.start(1000);
      recRef.current = rec;
    } catch { /* recording isn't supported: the live still works */ }
  };

  const endLive = async () => {
    if (endedRef.current) return; endedRef.current = true;
    if (stream) await (supabase as any).from("live_streams").update({ status: "ended", ended_at: new Date().toISOString(), peak_viewers: peakRef.current }).eq("id", stream.id);
    // Finish the local recording before the camera stops.
    let file: File | null = null;
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") {
      await new Promise<void>((res) => { rec.onstop = () => res(); rec.stop(); });
      const t = (rec.mimeType || "video/webm").split(";")[0];
      const blob = new Blob(recChunks.current, { type: t });
      if (blob.size > 50_000) file = new File([blob], `live-${Date.now()}.${videoExt(t)}`, { type: t });
    }
    cleanup();
    if (file) { setRecording(file); return; }
    toast("Live ended");
    navigate("/", { replace: true });
  };
  // Leaving the page by any route ends a host's live.
  const streamRef = useRef<Stream | null>(null);
  streamRef.current = stream;
  useEffect(() => () => {
    const st = streamRef.current;
    if (isHost && st && !endedRef.current) { endedRef.current = true; void (supabase as any).from("live_streams").update({ status: "ended", ended_at: new Date().toISOString(), peak_viewers: peakRef.current }).eq("id", st.id); }
    cleanup();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const sendComment = async () => {
    const t = text.trim(); if (!t || !sid || !me) return;
    setText("");
    const { error } = await (supabase as any).from("live_comments").insert({ stream_id: sid, user_id: me, content: t });
    if (error) toast.error("Couldn't send");
  };
  const GIFTS: [string, string, number][] = [["🌹", "Rose", 10], ["☕", "Coffee", 20], ["💎", "Diamond", 50], ["🔥", "Fire", 100], ["👑", "Crown", 200], ["🚀", "Rocket", 500], ["🏆", "Trophy", 1000], ["🦁", "Lion", 5000]];
  const sendGift = async (name: string, amount: number) => {
    const sid = streamRef.current?.id ?? id;
    if (!sid || giftBusy) return;
    setGiftBusy(true);
    try {
      // Paid by M-Pesa or card; Paystack sends the host's share straight to their M-Pesa or bank.
      await paystackCheckout({ payment_type: "gift", amount_kes: amount, stream_id: sid, gift: name });
      toast.success(`${name} sent · KES ${amount.toLocaleString()}`);
      setGiftOpen(false); floatHeart();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send the gift");
    } finally { setGiftBusy(false); }
  };
  const sendHeart = () => {
    floatHeart();
    setLikes((n) => n + 1);
    unsentLikes.current += 1;
    // at most one message a second, so a big room tapping at once doesn't flood the channel
    if (Date.now() - lastHeart.current > 1000) { lastHeart.current = Date.now(); cast("heart", {}); }
  };
  // Likes are saved together once a second.
  useEffect(() => {
    if (!sid) return;
    const save = () => {
      const n = unsentLikes.current;
      if (!n) return;
      unsentLikes.current = 0;
      void (supabase as any).rpc("live_like", { _stream: sid, _n: n }).then(({ error }: { error: unknown }) => { if (error) console.error("live like", error); });
    };
    const timer = window.setInterval(save, 1000);
    return () => { window.clearInterval(timer); save(); };
  }, [sid]);
  useEffect(() => { if (isHost) void relayAvailable().then(setRelay); }, [isHost]);
  // The floating Aurora orb sits above every screen; on a Live it would cover the buttons.
  useEffect(() => { document.body.dataset.live = "1"; return () => { delete document.body.dataset.live; }; }, []);

  const flip = async () => {
    const old = localRef.current?.getVideoTracks()[0]; if (!old || !localRef.current) return;
    const facing = old.getSettings().facingMode === "environment" ? "user" : "environment";
    old.stop();
    try {
      const t = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false })).getVideoTracks()[0];
      t.enabled = cam;
      localRef.current.removeTrack(old); localRef.current.addTrack(t);
      pcs.current.forEach((pc) => pc.getSenders().find((s) => s.track?.kind === "video" || s.track === null)?.replaceTrack(t));
      if (isHost) relayPc.current?.getSenders().find((s) => s.track?.kind === "video")?.replaceTrack(t);
      if (videoRef.current) { videoRef.current.srcObject = null; videoRef.current.srcObject = localRef.current; void videoRef.current.play().catch(() => undefined); }
    } catch { toast.error("Couldn't switch camera"); }
  };

  const hostView = isHost;
  const live = phase === "live";
  const split = !!guestId || amGuest;

  if (recording && editing) return <MediaEditor files={[recording]} mode="post" onClose={() => navigate("/", { replace: true })} />;
  if (recording) return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-5 bg-background p-6 text-center text-foreground">
      <p className="text-xl font-bold">Your live has ended</p>
      <p className="max-w-xs text-sm text-muted-foreground">{viewersPeakText(peakRef.current)} Do you want to post it, or delete it?</p>
      <div className="flex w-full max-w-xs flex-col gap-2.5">
        <button onClick={() => setEditing(true)} className="rounded-2xl bg-primary py-3.5 text-sm font-bold text-primary-foreground">Post — edit first</button>
        <button onClick={() => { setRecording(null); toast("Live deleted"); navigate("/", { replace: true }); }} className="rounded-2xl bg-secondary py-3.5 text-sm font-semibold text-red-400">Delete</button>
      </div>
    </div>
  );

  if (phase === "full") return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <p className="text-lg font-semibold text-foreground">This live is full right now</p>
      <button onClick={() => navigate("/")} className="rounded-2xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">Back to Primegram</button>
    </div>
  );

  if (phase === "ended") return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <p className="text-lg font-semibold text-foreground">This live has ended</p>
      <button onClick={() => navigate("/")} className="rounded-2xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground">Back to Primegram</button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted={hostView} poster={BLANK_POSTER} controls={false} disablePictureInPicture disableRemotePlayback onPlaying={() => setPlaying(true)} className={`absolute inset-x-0 top-0 w-full object-cover ${split ? "h-1/2" : "h-full"}`} />
      <video ref={guestVideoRef} autoPlay playsInline poster={BLANK_POSTER} controls={false} disablePictureInPicture disableRemotePlayback className={`absolute inset-x-0 bottom-0 h-1/2 w-full border-t-2 border-black bg-neutral-900 object-cover ${split ? "" : "hidden"}`} />
      {split && (
        <div className="absolute left-3 top-[calc(50%+0.5rem)] z-20 flex items-center gap-2">
          <span className="rounded-md bg-black/50 px-2 py-0.5 text-xs font-semibold backdrop-blur">{amGuest ? "You" : guestName || "Guest"}</span>
          {hostView && <button onClick={() => endGuest()} className="flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 text-xs font-semibold backdrop-blur"><UserMinus className="h-3.5 w-3.5" />Remove</button>}
          {amGuest && <button onClick={() => stopGuest(true)} className="rounded-full bg-red-600 px-3 py-1 text-xs font-bold">Leave</button>}
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/70" />

      {/* top bar */}
      <div className="relative z-10 flex items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={() => (hostView && live ? void endLive() : navigate(-1))} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 backdrop-blur"><ArrowLeft className="h-5 w-5" /></button>
        {live && <span className="rounded-md bg-red-600 px-2 py-0.5 text-xs font-bold tracking-wide">LIVE</span>}
        {live && <span className="flex items-center gap-1 rounded-md bg-black/40 px-2 py-0.5 text-xs backdrop-blur"><Users className="h-3.5 w-3.5" />{viewers}</span>}
        <div className="min-w-0 flex-1 truncate text-sm font-semibold">{hostView ? (stream?.title ?? "") : `${hostName}${stream?.title ? ` · ${stream.title}` : ""}`}</div>
        {hostView && live && <button onClick={() => void endLive()} className="rounded-full bg-red-600 px-4 py-1.5 text-xs font-bold">End</button>}
      </div>

      {/* floating hearts */}
      <div className="pointer-events-none absolute bottom-24 right-4 top-1/3 z-10 w-24 overflow-hidden">
        {hearts.map((h) => <Heart key={h.k} className="absolute bottom-0 h-7 w-7 animate-[floatup_2.2s_ease-out_forwards] fill-rose-500 text-rose-500" style={{ left: `${h.x}%` }} />)}
      </div>

      {/* viewer waiting / full states */}
      {!hostView && !playing && !needsTap && <div className="pointer-events-none absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3 bg-[radial-gradient(ellipse_at_50%_35%,#2a0f4d,#000_70%)]"><img src="/icons/xviolet.png" alt="" className="h-20 w-20 rounded-3xl shadow-[0_0_40px_rgba(168,85,247,.45)]" /><Loader2 className="h-6 w-6 animate-spin text-white/80" /><p className="text-sm text-white/80">Joining live…</p></div>}
      {needsTap && <button onClick={() => { void videoRef.current?.play(); setNeedsTap(false); }} className="relative z-10 m-auto rounded-full bg-white px-6 py-3 text-sm font-semibold text-black">Tap to watch</button>}

      {/* host setup */}
      {hostView && !live && (
        <div className="relative z-10 m-auto w-full max-w-sm space-y-3 px-6">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Add a title (optional)" className="w-full rounded-2xl lg lg-dark px-4 py-3 text-sm outline-none backdrop-blur placeholder:text-white/50" />
          <button onClick={() => void goLive()} disabled={phase === "starting"} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-red-600 py-3.5 text-sm font-bold disabled:opacity-60">
            {phase === "starting" ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="h-2.5 w-2.5 rounded-full bg-white" />} Go Live
          </button>
          <p className="text-center text-xs text-white/60">Your followers and everyone on Primegram will see you in "Live now".{relay ? "" : ` Up to ${MAX_VIEWERS} people can watch at once.`}</p>
        </div>
      )}

      {/* host controls */}
      {hostView && (
        <div className="absolute right-3 top-20 z-10 flex flex-col gap-2">
          <button onClick={() => void flip()} aria-label="Switch camera" className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur"><RefreshCw className="h-5 w-5" /></button>
          <button onClick={() => { localRef.current?.getAudioTracks().forEach((t) => (t.enabled = !mic)); setMic(!mic); }} aria-label="Microphone" className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur">{mic ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5 text-red-400" />}</button>
          <button onClick={() => { localRef.current?.getVideoTracks().forEach((t) => (t.enabled = !cam)); setCam(!cam); }} aria-label="Camera" className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur">{cam ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5 text-red-400" />}</button>
          {live && (
            <button onClick={() => setReqOpen((o) => !o)} aria-label={`Requests to join (${requests.length})`} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur">
              <UserPlus className="h-5 w-5" />
              {requests.length > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold">{requests.length}</span>}
            </button>
          )}
        </div>
      )}
      {hostView && reqOpen && (
        <div className="absolute right-16 top-20 z-30 w-64 rounded-2xl bg-black/80 p-3 backdrop-blur">
          <p className="mb-2 text-sm font-semibold">Requests to join</p>
          {requests.length === 0 ? <p className="text-xs text-white/60">When viewers ask to join your live, they'll show up here.</p> : requests.map((uid) => (
            <div key={uid} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 truncate text-sm">{names.current.get(uid) ?? "user"}</span>
              <button onClick={() => acceptGuest(uid)} className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-black">Add</button>
            </div>
          ))}
        </div>
      )}

      {/* chat */}
      {live && (
        <div className="relative z-10 mt-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mb-2 max-h-48 space-y-1 overflow-y-auto pr-16 [mask-image:linear-gradient(to_bottom,transparent,black_25%)]">
            {comments.map((c) => <p key={c.id} className={`w-fit max-w-full rounded-2xl px-3 py-1 text-sm backdrop-blur ${c.content.startsWith("🎁") ? "border border-amber-300/50 bg-amber-400/25 font-semibold text-amber-100" : "bg-black/40"}`}><b className="mr-1.5 text-white/80">{c.name ?? "user"}</b><span translate="no">{c.content}</span></p>)}
            <div ref={chatEnd} />
          </div>
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void sendComment(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Say something…" className="min-w-0 flex-1 rounded-full border border-white/25 bg-black/40 px-4 py-2.5 text-sm outline-none backdrop-blur placeholder:text-white/50" />
            <button type="submit" aria-label="Send" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 backdrop-blur"><Send className="h-5 w-5" /></button>
            {!isHost && !amGuest && <button type="button" onClick={requestToJoin} disabled={requested} aria-label={requested ? "Request sent" : "Request to join"} className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur ${requested ? "bg-white/30" : "bg-white/15"}`}><UserPlus className="h-5 w-5" /></button>}
            {!isHost && !isPlayBuild() && <button type="button" onClick={() => setGiftOpen(true)} aria-label="Send a gift" className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-400/80 text-black"><Gift className="h-5 w-5" /></button>}
            <button type="button" onClick={sendHeart} aria-label="Like" className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 backdrop-blur active:scale-90"><Heart className={`h-5 w-5 ${likes > 0 ? "fill-rose-500 text-rose-500" : ""}`} />
              {likes > 0 && <span data-testid="like-count" className="absolute -top-2 rounded-full bg-rose-600 px-1.5 text-[10px] font-bold">{likes > 999 ? `${(likes / 1000).toFixed(1)}k` : likes}</span>}
            </button>
          </form>
        </div>
      )}
      {giftOpen && (
        <div className="absolute inset-0 z-30 flex items-end bg-black/50" onClick={() => setGiftOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full rounded-t-[28px] lg p-4 pb-[max(1rem,env(safe-area-inset-bottom))] ">
            <p className="mb-1 text-center text-sm font-bold">Send a gift</p>
            <p className="mb-3 text-center text-[11px] text-white/65">Paid by M-Pesa or card · 95% goes straight to the host's M-Pesa or bank</p>
            <div className="grid grid-cols-4 gap-2">
              {GIFTS.map(([emoji, name, amt]) => (
                <button key={name} disabled={giftBusy} onClick={() => void sendGift(name, amt)} className="flex flex-col items-center gap-0.5 rounded-2xl bg-white/10 py-2.5 active:scale-95 disabled:opacity-50"><span className="text-2xl">{emoji}</span><span className="text-[11px] font-semibold">{name}</span><span className="text-[10px] text-amber-200">KES {amt.toLocaleString()}</span></button>
              ))}
            </div>
          </div>
        </div>
      )}
      {!hostView && live && <button onClick={() => navigate(-1)} aria-label="Leave" className="absolute right-3 top-3 z-20 hidden"><X /></button>}
    </div>
  );
};
export default LivePage;
