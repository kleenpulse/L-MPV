// Aura draws no lines and no shadows inside a surface: surfaces are told apart
// by fill, space and radius (src/styles/aura/no-lines.css). Its cascade layer
// turns every border transparent and every box-shadow off, except on what
// floats (menus, popovers, tooltips, toasts, the confirm dialog, on-screen
// readouts) and glyphs. These tests guard what
// can still slip through: a ring or hairline on one of those floats,
// and divider elements painted with a background. Each one must be answered by
// a rule in no-lines.css or be a glyph listed below.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const layerPath = join(root, "src/styles/aura/no-lines.css");
const layer = readFileSync(layerPath, "utf8");

/** Elements whose line is the shape of a glyph, not a frame. Keyed by class. */
const GLYPHS: Record<string, string> = {
  ".timeline__thumb": "the knob's ring and halo: a knob over unknown video needs its own edge",
  ".timeline__thumb--dragging": "the knob's ring while dragging",
  ".timeline__pulse": "the click ripple",
  ".timeline__segment-progress": "the neon glow of the played part (the Neon Glow setting)",
  ".timeline-preview-card__loading": "a knockout around the loading dot, the colour of the card it sits on",
  ".color-picker-wheel-thumb": "the marker over any colour in the wheel",
  ".visual-bar-preview__line": "a miniature of the progress line in the bar preview",
};

type Rule = { file: string; selector: string; body: string };

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith(".css") ? [path] : [];
  });
}

/** Flat list of style rules; at-rule wrappers (@media, @layer, @supports) are opened. */
function rules(file: string): Rule[] {
  const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Rule[] = [];
  const walk = (src: string) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf("{", i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        j++;
      }
      const body = src.slice(open + 1, j - 1);
      if (head.startsWith("@")) {
        if (!/^@(keyframes|font-face|property)/.test(head)) walk(body);
      } else if (!body.includes("{")) {
        out.push({ file: relative(root, file).replaceAll("\\", "/"), selector: head.replace(/\s+/g, " "), body });
      }
      i = j;
    }
  };
  walk(text);
  return out;
}

const declarations = (body: string, prop: string) =>
  [...body.matchAll(new RegExp(`(?:^|;)\\s*(?:${prop})\\s*:([^;]+)`, "g"))].map((m) => m[1].trim());

const layers = (value: string) => {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && !depth) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};

const invisible = (layer: string) =>
  /\btransparent\b/.test(layer) || /rgba\([^)]*,\s*0\)/.test(layer) || /^var\(--[\w-]+\)$/.test(layer);

/** A shadow layer that draws a line: a spread ring, or a sharp inset edge. */
function isLine(layer: string): boolean {
  if (invisible(layer) || /\bnone\b/.test(layer)) return false;
  const lengths = layer
    .replace(/(rgba?|hsla?|color-mix|color|var|oklab|oklch)\([^()]*(\([^()]*\)[^()]*)*\)/g, "")
    .replace("!important", "")
    .replace("inset", "")
    .trim()
    .split(/\s+/)
    // Colour words (red, currentColor) and hex colours are not lengths.
    .filter((t) => t && !/^#[\da-f]{3,8}$/i.test(t) && !/^[a-z]+$/i.test(t))
    .map((t) => (/^-?[\d.]+(px|r?em)?$/.test(t) ? parseFloat(t) : NaN));
  if (lengths.some(Number.isNaN) || lengths.length < 2) return false;
  const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
  if (blur > 1) return false;
  return spread > 0 || (layer.includes("inset") && (x !== 0 || y !== 0));
}

const focusOnly = (selector: string) => /:focus(-visible|-within)?\b|:has\([^)]*:focus/.test(selector);
/** Splits a selector list on its top-level commas only. */
function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of list) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "," && !depth) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The element a selector lands on, as its class (or attribute) tokens. */
function subjectTokens(selector: string): string[] {
  let depth = 0;
  let last = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (!depth && /[\s>+~]/.test(ch)) last = i + 1;
  }
  const compound = selector.slice(last).replace(/:(not|has|is|where)\((?:[^()]|\([^()]*\))*\)/g, "");
  return compound.match(/\.[\w-]+/g) ?? compound.match(/\[[^\]]+\]/g) ?? [];
}

/** The first :not( … ) argument of a selector, parentheses balanced. */
function notList(selector: string): string {
  const start = selector.indexOf(":not(");
  if (start < 0) return "";
  let depth = 0;
  for (let i = start + 4; i < selector.length; i++) {
    if (selector[i] === "(") depth++;
    else if (selector[i] === ")" && !--depth) return selector.slice(start + 5, i);
  }
  return "";
}

/** The layer's two universal rules, what each leaves out, and the rest of the layer. */
const layerRules = rules(layerPath);
const universal = (prop: string, value: string) =>
  layerRules.find((r) => r.selector.startsWith("*:not(") && declarations(r.body, prop).includes(`${value} !important`));
const borderRule = universal("border-color", "transparent");
const shadowRule = universal("box-shadow", "none");
/** Elements left out of the shadow rule: they keep their upstream shadow. */
const restored = shadowRule ? notList(shadowRule.selector) : "";
/** Elements left out of the border rule: glyphs whose border is the shape. */
const borderGlyphs = borderRule ? splitSelectors(borderRule.selector).map(notList).join(",") : "";
const rewrites = layerRules
  .filter((r) => r !== borderRule && r !== shadowRule)
  .map((r) => `${r.selector} { ${r.body} }`)
  .join("\n");

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = (text: string, token: string) => new RegExp(`${escape(token)}(?![\\w-])`).test(text);
const glyph = (selector: string) => subjectTokens(selector).some((t) => t in GLYPHS);
/** A layer !important wins whatever the specificity, so naming the same element
    (outside the shadow restore list) answers the rule. */
const answered = (selector: string) =>
  glyph(selector) || rewrites.includes(selector) || subjectTokens(selector).some((t) => names(rewrites, t));
/** Only restored floats keep an upstream shadow; everything else has none. */
const keepsShadow = (selector: string) => subjectTokens(selector).some((t) => names(restored, t));

const styleRules = cssFiles(join(root, "src/styles"))
  .filter((f) => !f.startsWith(join(root, "src/styles/aura")))
  .flatMap(rules);

describe("no lines", () => {
  test("the layer is imported last", () => {
    const imports = [...readFileSync(join(root, "src/index.css"), "utf8").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    expect(imports.at(-1)).toBe("./styles/aura/no-lines.css");
  });

  test("every border is transparent and every shadow is off, inside one layer", () => {
    expect(layer).toMatch(/@layer aura-no-lines\s*\{/);
    expect(borderRule?.selector).toContain("*::before");
    expect(shadowRule?.selector).toContain("*::after");
    expect(restored).toContain(".context-menu");
    // revert-layer under !important does not reliably restore unlayered values in WebView2.
    expect(layerRules.some((r) => r.body.includes("revert-layer"))).toBe(false);
  });

  test("no float that keeps its shadow carries a ring or hairline", () => {
    const unanswered = styleRules
      .filter((r) => !focusOnly(r.selector))
      .flatMap((r) =>
        declarations(r.body, "box-shadow")
          .filter((v) => layers(v).some(isLine))
          .map(() => r),
      )
      .flatMap((r) => splitSelectors(r.selector).map((selector) => ({ ...r, selector })))
      .filter((r) => keepsShadow(r.selector) && !answered(r.selector))
      .map((r) => `${r.file}: ${r.selector}`);
    expect([...new Set(unanswered)]).toEqual([]);
  });

  test("every divider element is answered", () => {
    const unanswered = styleRules
      .filter((r) => declarations(r.body, "background(?:-color)?").some((v) => !/^(transparent|none)/.test(v)))
      .flatMap((r) => splitSelectors(r.selector).map((selector) => ({ ...r, selector })))
      .filter((r) => subjectTokens(r.selector).some((t) => /(divider|separator|__sep|-sep)$/.test(t)))
      .filter((r) => !answered(r.selector))
      .map((r) => `${r.file}: ${r.selector}`);
    expect([...new Set(unanswered)]).toEqual([]);
  });

  test("glyphs keep their own lines", () => {
    for (const glyph of [".ui-checkbox:checked", ".waveform-activity-strip__spinner", ".visual-bar-preview__btn-play", ".timeline__thumb", ".timeline__pulse", ".color-picker-wheel-thumb"]) {
      expect(borderGlyphs).toContain(glyph);
    }
  });
});
