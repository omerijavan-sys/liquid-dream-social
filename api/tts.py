"""
/api/tts — Aurora's natural voice. Turns a sentence into speech with Microsoft's free neural voices (the same
"Read aloud" voices as the Edge browser), so she sounds like a real person instead of the phone's robot voice.
Only signed-in Primegram users can use it; each request is one short sentence.
"""
import asyncio
import json
import os
import time
import urllib.request
from http.server import BaseHTTPRequestHandler

import edge_tts

SB_URL = os.environ.get("VITE_SUPABASE_URL", "https://nrtvvddlnreqskzqksss.supabase.co")
SB_KEY = os.environ.get("VITE_SUPABASE_PUBLISHABLE_KEY") or os.environ.get("VITE_SUPABASE_ANON_KEY", "")
# Multilingual neural voices sound much more like a modern assistant (steady, even pace) than the older "dubbed" ones.
# Each id maps to (best voice, classic fallback used if the best one is ever unavailable).
VOICES = {
    "ava": ("en-US-AvaMultilingualNeural", "en-US-AvaNeural"),
    "emma": ("en-US-EmmaMultilingualNeural", "en-US-EmmaNeural"),
    "andrew": ("en-US-AndrewMultilingualNeural", "en-US-AndrewNeural"),
    "brian": ("en-US-BrianMultilingualNeural", "en-US-GuyNeural"),
    "jenny": ("en-US-JennyNeural", "en-US-JennyNeural"), "aria": ("en-US-AriaNeural", "en-US-AriaNeural"),
    "michelle": ("en-US-MichelleNeural", "en-US-MichelleNeural"), "sonia": ("en-GB-SoniaNeural", "en-GB-SoniaNeural"),
    "libby": ("en-GB-LibbyNeural", "en-GB-LibbyNeural"), "natasha": ("en-AU-NatashaNeural", "en-AU-NatashaNeural"),
}
PITCH = "-2Hz"  # a touch lower and calmer, like Siri
_ok: dict[str, float] = {}  # token -> time it was confirmed (saves a lookup per sentence)


def signed_in(auth: str) -> bool:
    if not auth.startswith("Bearer ") or not SB_KEY:
        return False
    tok = auth[7:]
    now = time.time()
    if _ok.get(tok, 0) > now - 600:
        return True
    try:
        req = urllib.request.Request(f"{SB_URL}/auth/v1/user", headers={"apikey": SB_KEY, "Authorization": auth})
        with urllib.request.urlopen(req, timeout=4) as r:
            if r.status == 200:
                if len(_ok) > 5000:
                    _ok.clear()
                _ok[tok] = now
                return True
    except Exception:
        pass
    return False


async def synth(text: str, voice: str, rate: str, pitch: str) -> bytes:
    out = bytearray()
    async for chunk in edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).stream():
        if chunk["type"] == "audio":
            out.extend(chunk["data"])
    return bytes(out)


class handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: bytes, ctype: str = "application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "authorization, content-type")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204, b"")

    def do_GET(self):
        if "ping" in self.path:  # keeps the function warm: no synthesis, answers instantly
            return self._send(200, b'{"ok":true}')
        """Health check: synthesizes a fixed word (no user text accepted), so the voice can be tested without signing in."""
        try:
            n = len(asyncio.run(synth("Hi, I'm Aurora.", VOICES["ava"][0], "+0%", PITCH)))
            self._send(200 if n else 502, json.dumps({"ok": bool(n), "bytes": n}).encode())
        except Exception as e:  # noqa: BLE001
            self._send(502, json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"[:300]}).encode())

    def do_POST(self):
        try:
            n = int(self.headers.get("content-length") or 0)
            body = json.loads(self.rfile.read(min(n, 8000)) or b"{}")
        except Exception:
            return self._send(400, b'{"error":"bad request"}')
        if not signed_in(self.headers.get("authorization", "")):
            return self._send(401, b'{"error":"sign in"}')
        text = str(body.get("text", "")).strip()[:400]
        if not text:
            return self._send(400, b'{"error":"no text"}')
        best, classic = VOICES.get(str(body.get("voice", "ava")).lower(), VOICES["ava"])
        try:
            speed = max(-20, min(25, int(body.get("speed", 0) or 0)))
            try:
                audio = asyncio.run(synth(text, best, f"{speed:+d}%", PITCH))
            except Exception:  # noqa: BLE001
                audio = b""
            if not audio:
                audio = asyncio.run(synth(text, classic, f"{speed:+d}%", PITCH))
            if not audio:
                raise RuntimeError("empty")
        except Exception as e:  # noqa: BLE001
            return self._send(502, json.dumps({"error": f"voice failed: {type(e).__name__}"}).encode())
        self._send(200, audio, "audio/mpeg")
