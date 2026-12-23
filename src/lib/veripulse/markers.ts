// Ported from VeriPulse (AURORA-EMPIRE repo, apps/veripulse/src/lib/forensics/markers.ts) so Primegram X can run the
// same scan on the original file before upload. Keep the two in step when VeriPulse adds generators.
// Byte-level scan for provenance markers that metadata parsers may not surface (C2PA/JUMBF boxes, generator
// signatures in PNG text chunks, IPTC "digital source type" values). Pure: runs in the browser, workers and Node tests.

export type MarkerKind = "ai" | "editor" | "c2pa";

export interface Marker {
  kind: MarkerKind;
  label: string;
  /** The text that matched, trimmed for display. */
  evidence: string;
}

interface Rule {
  kind: MarkerKind;
  label: string;
  re: RegExp;
}

const RULES: Rule[] = [
  // Generators and AI provenance
  { kind: "ai", label: "IPTC: made by a generative AI model", re: /trainedAlgorithmicMedia/i },
  { kind: "ai", label: "IPTC: composite with AI-generated content", re: /compositeWithTrainedAlgorithmicMedia/i },
  { kind: "ai", label: "Midjourney", re: /midjourney/i },
  { kind: "ai", label: "OpenAI DALL·E", re: /dall[\s·-]?e/i },
  { kind: "ai", label: "OpenAI Sora", re: /\bsora\b/i },
  { kind: "ai", label: "OpenAI image generation", re: /openai|chatgpt|gpt-4o/i },
  { kind: "ai", label: "Stable Diffusion", re: /stable[\s_-]?diffusion|\bsdxl\b/i },
  { kind: "ai", label: "ComfyUI workflow", re: /comfyui|"class_type"\s*:/i },
  { kind: "ai", label: "AUTOMATIC1111 generation parameters", re: /Negative prompt:|Sampler:\s*\w+.*CFG scale/i },
  { kind: "ai", label: "Adobe Firefly", re: /firefly/i },
  { kind: "ai", label: "Google Imagen / Gemini", re: /\bimagen\b|gemini/i },
  { kind: "ai", label: "Google SynthID", re: /synthid/i },
  { kind: "ai", label: "Flux / Black Forest Labs", re: /black forest labs|\bflux(\.1)?[-_ ](dev|pro|schnell)/i },
  { kind: "ai", label: "Leonardo.Ai", re: /leonardo\.ai/i },
  { kind: "ai", label: "Ideogram", re: /ideogram/i },
  { kind: "ai", label: "Runway", re: /runwayml/i },
  { kind: "ai", label: "Grok / xAI", re: /\bx\.ai\b|\bgrok\b/i },
  // Editing software
  { kind: "editor", label: "Adobe Photoshop", re: /photoshop/i },
  { kind: "editor", label: "Adobe Lightroom", re: /lightroom/i },
  { kind: "editor", label: "GIMP", re: /\bgimp\b/i },
  { kind: "editor", label: "Affinity Photo", re: /affinity photo/i },
  { kind: "editor", label: "Pixelmator", re: /pixelmator/i },
  { kind: "editor", label: "Snapseed", re: /snapseed/i },
  { kind: "editor", label: "Canva", re: /\bcanva\b/i },
  { kind: "editor", label: "PicsArt", re: /picsart/i },
  { kind: "editor", label: "Facetune", re: /facetune/i },
  { kind: "editor", label: "Paint.NET", re: /paint\.net/i },
  // Content Credentials
  { kind: "c2pa", label: "C2PA Content Credentials manifest", re: /c2pa/i },
  { kind: "c2pa", label: "JUMBF metadata box", re: /jumb/ },
];

const HEAD_BYTES = 1024 * 1024;
const TAIL_BYTES = 256 * 1024;

/** Latin-1 view of the regions of a file where metadata lives (start and end), so regexes can scan binary data. */
export function metadataText(bytes: Uint8Array): string {
  const parts = bytes.length <= HEAD_BYTES + TAIL_BYTES ? [bytes] : [bytes.subarray(0, HEAD_BYTES), bytes.subarray(bytes.length - TAIL_BYTES)];
  let out = "";
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 0x8000) {
      out += String.fromCharCode(...part.subarray(i, i + 0x8000));
    }
    out += "\n";
  }
  return out;
}

export function scanMarkers(text: string): Marker[] {
  const found = new Map<string, Marker>();
  for (const rule of RULES) {
    if (found.has(rule.label)) continue;
    const m = rule.re.exec(text);
    if (!m) continue;
    const start = Math.max(0, m.index - 24);
    const evidence = text
      .slice(start, m.index + m[0].length + 24)
      .replace(/[^\x20-\x7e]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    found.set(rule.label, { kind: rule.kind, label: rule.label, evidence });
  }
  // Generic matches add nothing when a more specific one already hit.
  if (found.has("OpenAI DALL·E") || found.has("OpenAI Sora")) found.delete("OpenAI image generation");
  if (found.has("IPTC: composite with AI-generated content")) found.delete("IPTC: made by a generative AI model");
  return [...found.values()];
}
