import { describe, it, expect } from "vitest";
import { extractModules, stripModules, lintModule, parseBlock } from "@/lib/auroraForge";
import { compileModule } from "@/forge/compile";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const CODE = "import { useState } from 'react';\\nexport default function C(){ const [n,setN]=useState(2); return <div className=\\\"p-2\\\">Count {n}</div>; }";
const block = (extra = "") => `Here you go.\n<aurora_module>{"id":"counter-widget","name":"Counter","description":"counts","category":"widget","code":"${CODE}"${extra}}</aurora_module>\nDone.`;

describe("forge parsing", () => {
  it("extracts a valid module and hides the block", () => {
    const { modules, errors } = extractModules(block());
    expect(errors).toEqual([]);
    expect(modules[0]).toMatchObject({ id: "counter-widget", category: "widget" });
    expect(stripModules(block())).toBe("Here you go.\n\nDone.");
  });
  it("hides a half-streamed block", () => {
    expect(stripModules('Working on it <aurora_module>{"id":"a')).toBe("Working on it");
  });
  it("repairs raw newlines inside the code string", () => {
    const raw = '{"id":"x-y","name":"N","description":"d","category":"mini-app","code":"export default function A(){\n return <div/>;\n}"}';
    expect(parseBlock(raw).module?.id).toBe("x-y");
  });
  it("rejects bad ids, categories and empty code", () => {
    expect(parseBlock('{"id":"Bad Id","name":"N","category":"widget","code":"x".repeat(30)}').error).toBeTruthy();
    expect(parseBlock('{"id":"ok","name":"N","category":"virus","code":"export default function(){return null}"}').error).toMatch(/category/);
    expect(parseBlock('{"id":"ok","name":"N","category":"widget","code":"short"}').error).toMatch(/no code/);
  });
  it("lints network and storage use", () => {
    expect(lintModule("fetch('/x'); localStorage.a")).toHaveLength(2);
    expect(lintModule("export default function(){return null}")).toEqual([]);
  });
});

describe("forge compile", () => {
  it("compiles TSX with hooks and renders it", () => {
    const C = compileModule("import { useState } from 'react';\nexport default function C(){ const [n]=useState<number>(2); return <div className=\"p-2\">Count {n}</div>; }");
    expect(renderToString(createElement(C))).toContain("Count <!-- -->2");
  });
  it("refuses other imports", () => {
    expect(() => compileModule("import x from 'lodash';\nexport default function C(){return <div>{String(x)}</div>}")).toThrow(/isn't available/);
  });
  it("reports syntax errors and a missing default export", () => {
    expect(() => compileModule("export default function C( { return ; }")).toThrow(/Syntax error/);
    expect(() => compileModule("export const A = 1;")).toThrow(/default export/);
  });
});
