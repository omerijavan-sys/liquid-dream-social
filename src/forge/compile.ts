import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as JSXRuntime from "react/jsx-runtime";
import { transform } from "sucrase";

/** The only modules an Aurora Forge module may import. Everything else is refused. */
const ALLOWED: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": JSXRuntime,
  "react/jsx-dev-runtime": JSXRuntime,
  "react-dom": ReactDOM,
  "react-dom/client": ReactDOMClient,
};

/** Turns TSX source into a React component. Throws a readable error when the code is invalid. */
export function compileModule(source: string): React.ComponentType {
  let js: string;
  try {
    js = transform(source, { transforms: ["typescript", "jsx", "imports"], jsxRuntime: "automatic", production: true }).code;
  } catch (e) {
    throw new Error(`Syntax error: ${(e as Error).message}`);
  }
  const module = { exports: {} as { default?: unknown } };
  const require = (name: string) => {
    if (name in ALLOWED) return ALLOWED[name];
    throw new Error(`"${name}" isn't available in the Forge sandbox. Use only React and Tailwind classes.`);
  };
  // eslint-disable-next-line no-new-func
  new Function("require", "module", "exports", js)(require, module, module.exports);
  const C = module.exports.default;
  if (typeof C !== "function") throw new Error("The module must export a React component as its default export.");
  return C as React.ComponentType;
}
