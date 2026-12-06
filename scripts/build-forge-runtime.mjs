// Builds the self-hosted Forge sandbox files into public/forge (React + Sucrase runtime, and Tailwind for modules).
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/forge", { recursive: true });
await build({
  entryPoints: ["src/forge/runtime.ts"], outfile: "public/forge/runtime.js", bundle: true, minify: true, format: "iife", target: "es2020",
  platform: "browser", define: { "process.env.NODE_ENV": '"production"' }, legalComments: "none", logLevel: "info",
});
copyFileSync("node_modules/@tailwindcss/browser/dist/index.global.js", "public/forge/tailwind.js");
console.log("forge runtime built");
