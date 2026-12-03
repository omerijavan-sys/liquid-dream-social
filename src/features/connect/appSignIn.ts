/** Signing in to Aurora's other apps with a Primegram account: what a link may ask for and where the answer may go. */
import { rpc } from "@/features/shared/ui";

export type Channel = "web" | "android";

interface ConnectApp {
  name: string;
  /** The only places an answer is ever sent. Nothing in the link can change them. */
  returnTo: Partial<Record<Channel, string>>;
  /** What the person is told the app gets, and what it never gets. */
  gets: string[];
  never: string;
}

export const APPS = {
  "prime-store": {
    name: "Prime Store",
    returnTo: { web: "https://aurora-empire.vercel.app/store.html#signin&", android: "primestore://signin?" },
    gets: [
      "Prime Store sees your name, username, photo and verified tick.",
      "It can save a developer registration, if you choose to make one.",
    ],
    never: "It never gets your password, email, phone number, messages or wallet, and it cannot post.",
  },
  "aurora-studio": {
    name: "Aurora Studio",
    returnTo: { android: "aurorastudio://signin?" },
    gets: [
      "Studio sees your name, username, photo and verified tick.",
      "When you ask Aurora to edit, Studio sends your words and a list of the clips, texts and song in that project. Your videos stay on your phone.",
    ],
    never: "It never gets your password, email, phone number, messages or wallet, and it cannot post.",
  },
  "aurora-ai": {
    name: "Aurora AI",
    returnTo: { web: "https://aurora-empire.vercel.app/ai/#signin&" },
    gets: [
      "Aurora AI sees your name, username, photo and verified tick.",
      "When you ask Aurora something, it sends your words, and any photo you attach, to Aurora's servers. If saving is on, your questions and Aurora's answers are kept on your account until you delete them. Photos are not kept.",
    ],
    never: "It never gets your password, email, phone number, messages or wallet, and it cannot post.",
  },
  "aurora-chat": {
    name: "Aurora Chat",
    returnTo: { web: "https://aurora-empire.vercel.app/chat/#signin&", android: "aurorachat://signin?" },
    gets: [
      "Aurora Chat signs you in as you, so it sees your name, username, photo and verified tick, and the people you follow.",
      "Your chats are kept on Primegram's servers under your account, and only the people in each chat can read them.",
    ],
    never: "It never gets your password, email or phone number, and it cannot post to Primegram.",
  },
} satisfies Record<string, ConnectApp>;

export type AppId = keyof typeof APPS;

export const isApp = (id: string | null): id is AppId => !!id && Object.prototype.hasOwnProperty.call(APPS, id);

export interface SignInRequest {
  app: AppId;
  channel: Channel;
  /** Echoed back so the app can tell this answer belongs to the sign-in it started. */
  state: string;
  /** Hash of a secret only the app knows; the code is useless without it. */
  challenge: string;
}

const returnTo = (app: AppId): Partial<Record<Channel, string>> => APPS[app].returnTo;

export function readSignInRequest(query: URLSearchParams): SignInRequest | null {
  const app = query.get("app");
  const channel = query.get("channel");
  const state = query.get("state") ?? "";
  const challenge = query.get("challenge") ?? "";
  if (!isApp(app) || (channel !== "web" && channel !== "android") || !returnTo(app)[channel]) return null;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return null;
  return { app, channel, state, challenge };
}

export const returnAddress = (request: SignInRequest, answer: { code: string } | { error: "cancelled" }) =>
  returnTo(request.app)[request.channel] + new URLSearchParams({ ...answer, state: request.state }).toString();

/** Asks Primegram's database for a one-time code for the signed-in person. */
export async function approveApp(app: AppId, challenge: string): Promise<string> {
  const { data, error } = await rpc<string>("connect_approve", { p_app: app, p_challenge: challenge });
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
