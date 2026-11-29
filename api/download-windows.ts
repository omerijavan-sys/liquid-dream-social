export const config = { runtime: "edge" };

const URL = "https://github.com/omerijavan-sys/liquid-dream-social/releases/download/windows-latest/Primegram-Setup.exe";

/** /Primegram-Setup.exe: sends people to the newest Windows installer (always the same link). */
export default async function handler(): Promise<Response> {
  return Response.redirect(URL, 302);
}
