// Watching and sending a Live through Cloudflare's relay (the live-sfu function), for rooms too big for direct links.
import { supabase } from "@/integrations/supabase/client";

const CONFIG: RTCConfiguration = { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" };
const call = async (body: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke("live-sfu", { body });
  if (error) throw error;
  return data as { configured?: boolean; waiting?: boolean; answer?: string; offer?: string; session?: string };
};

export const relayAvailable = async () => { try { return !!(await call({ action: "status" })).configured; } catch { return false; } };

/** Host: sends one copy of the camera and microphone to the relay. Null when there is no relay. */
export async function publishToRelay(streamId: string, media: MediaStream): Promise<RTCPeerConnection | null> {
  const pc = new RTCPeerConnection(CONFIG);
  try {
    const sending = media.getTracks().map((track) => ({ track, t: pc.addTransceiver(track, { direction: "sendonly" }) }));
    await pc.setLocalDescription(await pc.createOffer());
    const res = await call({
      action: "publish", stream_id: streamId, sdp: pc.localDescription!.sdp,
      tracks: sending.map(({ track, t }) => ({ mid: t.mid, trackName: track.kind })),
    });
    if (!res.configured || !res.answer) { pc.close(); return null; }
    await pc.setRemoteDescription({ type: "answer", sdp: res.answer });
    return pc;
  } catch (e) { pc.close(); throw e; }
}

/** Viewer: receives the host from the relay. "none" when there is no relay; throws to be tried again. */
export async function watchRelay(streamId: string, onStream: (s: MediaStream) => void): Promise<RTCPeerConnection | "none"> {
  const res = await call({ action: "watch", stream_id: streamId });
  if (!res.configured) return "none";
  if (res.waiting || !res.offer || !res.session) throw new Error("The host's video isn't at the relay yet");
  const pc = new RTCPeerConnection(CONFIG);
  try {
    const incoming = new MediaStream();
    pc.ontrack = (e) => { incoming.addTrack(e.track); onStream(incoming); };
    await pc.setRemoteDescription({ type: "offer", sdp: res.offer });
    await pc.setLocalDescription(await pc.createAnswer());
    await call({ action: "answer", stream_id: streamId, session: res.session, sdp: pc.localDescription!.sdp });
    return pc;
  } catch (e) { pc.close(); throw e; }
}
