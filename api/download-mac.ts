export const config = { runtime: "edge" };

const URL = "https://github.com/omerijavan-sys/liquid-dream-social/releases/download/mac-latest/Primegram-mac.dmg";

/** /Primegram-mac.dmg: sends people to the newest Mac app (always the same link). */
export default async function handler(): Promise<Response> {
  return Response.redirect(URL, 302);
}
