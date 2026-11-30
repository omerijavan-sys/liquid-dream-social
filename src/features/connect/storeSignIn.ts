/** Signing in to Prime Store with a Primegram account: what the link may ask for and where the answer may go. */
import { rpc } from "@/features/shared/ui";

export const STORE_APP = "prime-store";

/** The only places an answer is ever sent. Nothing in the link can change them. */
const RETURN_TO = {
  web: "https://aurora-empire.vercel.app/store.html#signin&",
  android: "primestore://signin?",
} as const;

export type Channel = keyof typeof RETURN_TO;

export interface StoreRequest {
  channel: Channel;
  /** Echoed back so the store can tell this answer belongs to the sign-in it started. */
  state: string;
  /** Hash of a secret only the store knows; the code is useless without it. */
  challenge: string;
}

export function readStoreRequest(query: URLSearchParams): StoreRequest | null {
  const channel = query.get("channel");
  const state = query.get("state") ?? "";
  const challenge = query.get("challenge") ?? "";
  if (query.get("app") !== STORE_APP || (channel !== "web" && channel !== "android")) return null;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return null;
  return { channel, state, challenge };
}

export const returnAddress = (request: StoreRequest, answer: { code: string } | { error: "cancelled" }) =>
  RETURN_TO[request.channel] + new URLSearchParams({ ...answer, state: request.state }).toString();

/** Asks Primegram's database for a one-time code for the signed-in person. */
export async function approveStore(challenge: string): Promise<string> {
  const { data, error } = await rpc<string>("connect_approve", { p_app: STORE_APP, p_challenge: challenge });
  if (error || !data) throw new Error(error?.message || "Couldn't sign you in. Try again in a minute.");
  return data;
}

export interface ConnectedApp { app: string; devices: number; last_used_at: string }

export async function connectedApps(): Promise<ConnectedApp[]> {
  const { data, error } = await rpc<ConnectedApp[]>("connect_my_apps");
  if (error) throw new Error("Couldn't load your connected apps. Try again in a minute.");
  return data ?? [];
}

export async function disconnectApp(app: string): Promise<void> {
  const { error } = await rpc("connect_disconnect", { p_app: app });
  if (error) throw new Error("Couldn't disconnect it. Try again in a minute.");
}
