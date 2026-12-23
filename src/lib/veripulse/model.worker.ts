// VeriPulse's AI-image model, run off the main thread on the poster's phone. Same model and maths as VeriPulse
// (apps/veripulse/src/lib/forensics/ai.worker.ts in AURORA-EMPIRE): sigmoid of its one logit = probability of AI.
// transformers.js is loaded from jsDelivr (allowed by our CSP) so the app bundle doesn't grow; the weights
// (about 25-40 MB) come from the Hugging Face Hub once and stay in the browser's Cache Storage.

type Req = { id: number; image: Blob };
type Res = { id: number; probabilityAi?: number; error?: string };

// Typed as a worker without pulling the webworker lib into the app's DOM types.
const ctx = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<Req>) => void) | null; navigator: Navigator };

const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
const MODEL_ID = "onnx-community/CommunityForensics-DeepfakeDet-ViT-ONNX";

/* eslint-disable @typescript-eslint/no-explicit-any */
let ready: Promise<void> | null = null;
let T: any = null;
let model: any = null;
let processor: any = null;
let device: "webgpu" | "wasm" = "wasm";

async function webgpuDtype(): Promise<"q4f16" | "q4" | null> {
  const gpu = (ctx.navigator as any).gpu;
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    return adapter.features.has("shader-f16") ? "q4f16" : "q4";
  } catch {
    return null;
  }
}

async function loadWith(target: "webgpu" | "wasm", dtype: string) {
  processor = await T.AutoProcessor.from_pretrained(MODEL_ID);
  model = await T.AutoModelForImageClassification.from_pretrained(MODEL_ID, { device: target, dtype });
  device = target;
}

async function load() {
  T = await import(/* @vite-ignore */ LIB);
  T.env.allowLocalModels = false;
  T.env.useBrowserCache = true;
  T.env.useWasmCache = true;
  const dtype = await webgpuDtype();
  if (dtype) {
    try {
      await loadWith("webgpu", dtype);
      return;
    } catch {
      model = null;
    }
  }
  await loadWith("wasm", "q8");
}

async function classify(image: Blob): Promise<number> {
  const raw = await T.RawImage.fromBlob(image);
  const inputs = await processor(raw.rgb());
  const output = await model(inputs);
  const logit = Number(output.logits.data[0]);
  return 1 / (1 + Math.exp(-logit));
}

ctx.onmessage = async (e: MessageEvent<Req>) => {
  const { id, image } = e.data;
  const reply = (r: Res) => ctx.postMessage(r);
  try {
    ready ??= load();
    await ready;
    let p: number;
    try {
      p = await classify(image);
    } catch (err) {
      if (device !== "webgpu") throw err;
      // WebGPU loaded but failed at run time on this phone: try once more on WASM, like VeriPulse does.
      await loadWith("wasm", "q8");
      p = await classify(image);
    }
    reply({ id, probabilityAi: Number.isFinite(p) ? p : undefined, error: Number.isFinite(p) ? undefined : "No score" });
  } catch (err) {
    ready = null;
    reply({ id, error: (err as Error)?.message || String(err) });
  }
};
export {};
