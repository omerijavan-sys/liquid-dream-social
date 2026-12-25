/**
 * Shows the whole app in the chosen language without rewriting every screen: visible text (and placeholders, labels,
 * tooltips) is swapped for its translation in place. Each phrase is translated once per language by the `translate`
 * function and shared by everyone, and also kept on this device, so after the first visit screens switch instantly.
 *
 * People's own words (captions, comments, messages, bios) are left as written: anything inside translate="no" is
 * skipped, as are usernames, #hashtags, links and numbers. Text is changed in place (never by replacing nodes), so
 * React keeps working: when React writes new text, the observer sees it and translates that too.
 */
export type Fetcher = (lang: string, texts: string[]) => Promise<Record<string, string>>;

const ATTRS = ["placeholder", "aria-label", "title", "alt"] as const;
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA", "svg", "SVG", "TEMPLATE", "IFRAME"]);
const BATCH = 80;
const STORE_LIMIT = 4000;

/** True for text that is worth translating: real words, not a username, tag, link, number or time. */
export function translatable(raw: string): boolean {
  const t = raw.trim();
  if (t.length < 2 || t.length > 600) return false;
  if (!/\p{L}/u.test(t)) return false;                       // numbers, symbols, emoji
  if (/^[@#][\p{L}\p{N}_.]+$/u.test(t)) return false;        // @username, #tag
  if (/^(https?:\/\/|www\.)\S+$/i.test(t)) return false;     // links
  if (/^\S+@\S+\.\S+$/.test(t)) return false;                // emails
  if (/^[\d.,]+\s?[kmb]?$/i.test(t)) return false;           // 12k, 1.2M
  if (/^\d+\s?(s|m|h|d|w|y|mo|min|hr|hrs|sec)$/i.test(t)) return false; // 2h, 5m
  if (/^[\p{L}\p{N}]*[_.\d][\p{L}\p{N}_.]*$/u.test(t) && !/\s/.test(t) && /[_\d.]/.test(t)) return false; // user_name.99
  return true;
}

const skipped = (el: Element | null): boolean => {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP_TAGS.has(e.tagName)) return true;
    if (e.getAttribute("translate") === "no" || e.classList.contains("notranslate")) return true;
    if ((e as HTMLElement).isContentEditable) return true;
  }
  return false;
};

const split = (s: string) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!; return { lead: m[1], core: m[2], trail: m[3] }; };

export class AutoTranslator {
  private lang = "en";
  private observer: MutationObserver | null = null;
  private dict = new Map<string, string>();
  private pending = new Set<string>();
  private failed = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight = 0;
  /** Original text of each node we changed, and the text we put there (so our own writes are not re-translated). */
  private textOrig = new WeakMap<Text, string>();
  private textMine = new WeakMap<Text, string>();
  private attrOrig = new WeakMap<Element, Map<string, string>>();
  private attrMine = new WeakMap<Element, Map<string, string>>();

  constructor(private fetcher: Fetcher, private root: () => Element | null = () => document.body, private delay = 120) {}

  get language() { return this.lang; }

  start(lang: string) {
    this.stop();
    if (lang === "en") return;
    this.lang = lang;
    this.dict = new Map(Object.entries(this.loadStore(lang)));
    this.failed.clear();
    const root = this.root();
    if (!root) return;
    this.scan(root);
    this.observer = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "characterData") this.text(m.target as Text);
        else if (m.type === "attributes") this.attr(m.target as Element, m.attributeName!);
        else m.addedNodes.forEach((n) => this.scan(n));
      }
    });
    this.observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  }

  /** Stops translating and puts every original back. */
  stop() {
    this.observer?.disconnect(); this.observer = null;
    if (this.timer) clearTimeout(this.timer); this.timer = null;
    this.pending.clear();
    // Put back every original still on screen (nodes that left the page don't matter).
    const root = this.root();
    if (root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let n: Node | null = root; n; n = walker.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) {
          const t = n as Text, o = this.textOrig.get(t);
          if (o !== undefined && this.textMine.get(t) === t.data) t.data = o;
        } else {
          const el = n as Element, mine = this.attrMine.get(el), orig = this.attrOrig.get(el);
          mine?.forEach((v, a) => { if (el.getAttribute(a) === v && orig?.has(a)) el.setAttribute(a, orig.get(a)!); });
        }
      }
    }
    this.textOrig = new WeakMap(); this.textMine = new WeakMap(); this.attrOrig = new WeakMap(); this.attrMine = new WeakMap();
    this.lang = "en";
  }

  private scan(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) { this.text(node as Text); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (skipped(el)) return;
    this.attrs(el);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.nodeType === Node.ELEMENT_NODE && (SKIP_TAGS.has((n as Element).tagName) || (n as Element).getAttribute("translate") === "no" || (n as Element).classList.contains("notranslate"))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) this.text(n as Text, true); else this.attrs(n as Element);
    }
  }

  private attrs(el: Element) { for (const a of ATTRS) if (el.hasAttribute(a)) this.attr(el, a); }

  private text(n: Text, checked = false) {
    if (this.lang === "en") return;
    const cur = n.data;
    if (this.textMine.get(n) === cur) return;                 // our own translation
    if (!checked && skipped(n.parentElement)) return;
    const { lead, core, trail } = split(cur);
    if (!translatable(core)) return;
    this.textOrig.set(n, cur);
    const t = this.dict.get(core);
    if (t === undefined) { this.want(core); return; }
    if (t === core) return;
    const next = lead + t + trail;
    this.textMine.set(n, next);
    n.data = next;
  }

  private attr(el: Element, a: string) {
    if (this.lang === "en") return;
    const cur = el.getAttribute(a);
    if (cur == null) return;
    if (this.attrMine.get(el)?.get(a) === cur) return;
    const core = cur.trim();
    if (!translatable(core) || skipped(el)) return;
    (this.attrOrig.get(el) ?? this.attrOrig.set(el, new Map()).get(el)!).set(a, cur);
    const t = this.dict.get(core);
    if (t === undefined) { this.want(core); return; }
    if (t === core) return;
    (this.attrMine.get(el) ?? this.attrMine.set(el, new Map()).get(el)!).set(a, t);
    el.setAttribute(a, t);
  }

  private want(core: string) {
    if (this.failed.has(core)) return;
    this.pending.add(core);
    if (!this.timer) this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /** Sends new phrases (in batches) and, as answers arrive, translates the screen again. */
  async flush() {
    this.timer = null;
    const lang = this.lang;
    const all = [...this.pending]; this.pending.clear();
    for (let i = 0; i < all.length; i += BATCH) {
      const batch = all.slice(i, i + BATCH);
      this.inflight++;
      try {
        const got = await this.fetcher(lang, batch);
        if (this.lang !== lang) return;                     // language changed meanwhile
        for (const s of batch) { const t = got[s]; if (typeof t === "string" && t.trim()) this.dict.set(s, t); else this.failed.add(s); }
        this.saveStore(lang);
      } catch {
        batch.forEach((s) => this.failed.add(s));            // don't hammer the server; retried next time the app opens
      } finally { this.inflight--; }
      const root = this.root(); if (root && this.lang === lang) this.scan(root);
    }
  }

  /** For tests and the picker: resolves when nothing is waiting. */
  async idle() { for (let i = 0; i < 50 && (this.timer || this.inflight || this.pending.size); i++) { if (this.timer) { clearTimeout(this.timer); await this.flush(); } else await new Promise((r) => setTimeout(r, 5)); } }

  private loadStore(lang: string): Record<string, string> {
    try { return JSON.parse(localStorage.getItem(`pg_tr_${lang}`) || "{}"); } catch { return {}; }
  }
  private saveStore(lang: string) {
    try {
      const entries = [...this.dict.entries()].slice(-STORE_LIMIT);
      localStorage.setItem(`pg_tr_${lang}`, JSON.stringify(Object.fromEntries(entries)));
    } catch { /* storage full: the shared server cache still has them */ }
  }
}
