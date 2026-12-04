// Designed slides: themes, layouts and diagrams, shared by the in-app preview,
// presenting, printing and the PowerPoint download.
//
// planSlide() turns one slide into positioned pieces (coloured shapes, text
// boxes, arrows and a picture) measured in points on a 960 x 540 slide, which
// is PowerPoint's 16:9 size (13.33 x 7.5 inches). media.js draws the pieces as
// HTML and office.js writes them as PowerPoint shapes, so a slide looks the same
// in the app, on paper and in PowerPoint.

export const W = 960, H = 540;

export const LAYOUTS = [
  {id: "title", name: "Title slide"},
  {id: "section", name: "Section header"},
  {id: "content", name: "Title and points"},
  {id: "two_column", name: "Two columns"},
  {id: "diagram", name: "Diagram"},
  {id: "picture", name: "Big picture"},
  {id: "stats", name: "Key numbers"},
  {id: "quote", name: "Quote"},
  {id: "closing", name: "Closing slide"},
];
const LAYOUT_IDS = new Set(LAYOUTS.map((l) => l.id));
const LAYOUT_ALIASES = {bullets: "content", points: "content", text: "content", list: "content", title_and_content: "content",
  two_columns: "two_column", columns: "two_column", comparison: "two_column", compare: "two_column", versus: "two_column",
  image: "picture", photo: "picture", full_image: "picture", image_focus: "picture",
  numbers: "stats", stat: "stats", big_numbers: "stats", key_numbers: "stats", facts: "stats",
  section_header: "section", divider: "section", chapter: "section",
  end: "closing", thanks: "closing", questions: "closing", conclusion_title: "closing",
  definition: "quote", citation: "quote",
  flow: "diagram", flowchart: "diagram", process: "diagram", cycle: "diagram", chart: "diagram", hierarchy: "diagram", timeline: "diagram"};
export function layoutId(v) {
  const k = String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return LAYOUT_IDS.has(k) ? k : LAYOUT_ALIASES[k] || "content";
}
// Layouts that can show a picture.
export const takesImage = (layout) => layout === "content" || layout === "picture";

// Diagrams are drawn from a short list of steps or parts, so they stay
// editable: in PowerPoint they are ordinary shapes and arrows.
export const DIAGRAMS = [
  {id: "flow", name: "Steps left to right (process, signal chain)"},
  {id: "cycle", name: "Cycle (a loop that repeats)"},
  {id: "hierarchy", name: "Tree (one thing splits into parts)"},
  {id: "stack", name: "Layers (top to bottom)"},
  {id: "timeline", name: "Timeline"},
];
const DIAGRAM_IDS = new Set(DIAGRAMS.map((d) => d.id));
const DIAGRAM_ALIASES = {process: "flow", steps: "flow", chain: "flow", signal_chain: "flow", flowchart: "flow", sequence: "flow",
  loop: "cycle", circle: "cycle", tree: "hierarchy", org: "hierarchy", breakdown: "hierarchy", layers: "stack", pyramid: "stack", stack_diagram: "stack", history: "timeline"};
export function diagramId(v) {
  const k = String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return DIAGRAM_IDS.has(k) ? k : DIAGRAM_ALIASES[k] || "flow";
}

// --------------------------------------------------------------- themes ---
// Colours are hex without "#". Fonts are ones that come with Windows, macOS
// and Office, so the PowerPoint file looks right wherever it is opened.
export const THEMES = {
  classic: {name: "Classic blue", bg: "FFFFFF", text: "1F2937", head: "1E3A8A", accent: "2563EB", accent2: "F59E0B", soft: "EEF2FA", dark: "1E3A8A", onDark: "FFFFFF", darkSub: "BFD3FF", muted: "6B7280", headFont: "Calibri", bodyFont: "Calibri"},
  midnight: {name: "Midnight", bg: "0F172A", text: "E2E8F0", head: "FFFFFF", accent: "38BDF8", accent2: "F472B6", soft: "1E293B", dark: "020617", onDark: "FFFFFF", darkSub: "7DD3FC", muted: "94A3B8", headFont: "Trebuchet MS", bodyFont: "Calibri"},
  studio: {name: "Studio (dark, warm)", bg: "18181B", text: "E4E4E7", head: "FAFAFA", accent: "F59E0B", accent2: "EF4444", soft: "27272A", dark: "09090B", onDark: "FFFFFF", darkSub: "FCD34D", muted: "A1A1AA", headFont: "Georgia", bodyFont: "Calibri"},
  sunset: {name: "Sunset", bg: "FFF8F1", text: "3B2416", head: "9A3412", accent: "EA580C", accent2: "DB2777", soft: "FFEAD5", dark: "7C2D12", onDark: "FFFFFF", darkSub: "FED7AA", muted: "8A6F5E", headFont: "Georgia", bodyFont: "Calibri"},
  forest: {name: "Forest", bg: "F7FAF7", text: "1F2A24", head: "14532D", accent: "16A34A", accent2: "CA8A04", soft: "E3F0E6", dark: "14532D", onDark: "FFFFFF", darkSub: "BBF7D0", muted: "5F6F65", headFont: "Cambria", bodyFont: "Calibri"},
  ocean: {name: "Ocean", bg: "F8FAFC", text: "0F2537", head: "0E7490", accent: "0891B2", accent2: "6366F1", soft: "E0F2FE", dark: "0C4A6E", onDark: "FFFFFF", darkSub: "BAE6FD", muted: "64748B", headFont: "Trebuchet MS", bodyFont: "Calibri"},
  mono: {name: "Minimal black and white", bg: "FFFFFF", text: "111111", head: "111111", accent: "111111", accent2: "9CA3AF", soft: "F3F4F6", dark: "111111", onDark: "FFFFFF", darkSub: "D1D5DB", muted: "6B7280", headFont: "Arial", bodyFont: "Arial"},
};
export const DEFAULT_THEME = "classic";
export const themeId = (v) => (Object.prototype.hasOwnProperty.call(THEMES, String(v || "")) ? String(v) : "");
export const getTheme = (v) => THEMES[themeId(v) || DEFAULT_THEME];
export const FONT_STACKS = {
  "Calibri": "Calibri, Carlito, 'Segoe UI', Arial, sans-serif",
  "Trebuchet MS": "'Trebuchet MS', 'Segoe UI', Arial, sans-serif",
  "Georgia": "Georgia, 'Times New Roman', serif",
  "Cambria": "Cambria, Caladea, Georgia, serif",
  "Arial": "Arial, Helvetica, sans-serif",
};

// Black or white text, whichever is easier to read on a colour.
function lum(hex) {
  const c = [0, 2, 4].map((i) => parseInt(String(hex).slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export const readableOn = (hex) => (1.05 / (lum(hex) + 0.05) >= 3 ? "FFFFFF" : "111827");
export const isDarkTheme = (th) => lum(th.bg) < 0.2;

// ------------------------------------------------------------ measuring ---
const plain = (s) => String(s == null ? "" : s).replace(/\*\*([^*]+)\*\*/g, "$1");
// Roughly how many lines a paragraph takes at a size (an average letter is about
// half a point size wide; bold heading letters are wider). Infinity when its
// longest word can't fit on a line, so words never break in the middle.
function linesFor(text, size, width, wide, one) {
  const em = size * (wide ? 0.68 : 0.53), perLine = Math.max(4, Math.floor(width / em));
  let lines = 0;
  for (const part of plain(text).split("\n")) {
    const longest = Math.max(0, ...part.split(/\s+/).map((w) => w.length));
    if (longest * em > width) return Infinity;
    lines += Math.max(1, Math.ceil(part.length / perLine));
  }
  return one && lines > 1 ? Infinity : lines;
}
// The biggest size (from max down to min) at which the paragraphs fit the box.
// paras: [{text, indent, scale, gap, wide}]: scale is relative to the size, gap is space before in sizes.
export function fitSize(paras, w, h, max, min) {
  for (let size = max; size > min; size--) {
    let used = 0;
    paras.forEach((p, i) => {
      const s = size * (p.scale || 1);
      used += linesFor(p.text, s, w - (p.indent || 0), p.wide, p.one) * s * 1.2 + (i ? (p.gap || 0) * s : 0);
    });
    if (used <= h) return size;
  }
  return min;
}

// Bullet lines: "  text" (two spaces) is a sub-point of the line before it.
export const isSub = (b) => /^\s{2}/.test(String(b));
export const bulletText = (b) => String(b).trim();

// -------------------------------------------------------------- pieces ---
// rect:  {kind, x, y, w, h, fill, round, alpha, line}
// text:  {kind, x, y, w, h, anchor: t|ctr|b, align: l|ctr|r, ph, paras: [{text, size, color, bold, italic, font, bullet, bulletColor, indent, gap, align}]}
// arrow: {kind, x, y, w, h, fill, dir: r|d|l|u, rot}
// image: {kind, x, y, w, h}  the picture is fitted inside the box, keeping its shape
// ellipse: {kind, x, y, w, h, fill}
const rect = (x, y, w, h, fill, extra) => Object.assign({kind: "rect", x, y, w, h, fill}, extra || {});
const text = (x, y, w, h, paras, extra) => Object.assign({kind: "text", x, y, w, h, anchor: "t", align: "l", paras}, extra || {});

function titleBlock(s, th, w, out) {
  const t = s.title || " ";
  const size = fitSize([{text: t, wide: true}], w, 92, 36, 22);
  out.push(text(56, 30, w, 92, [{text: t, size, color: th.head, bold: true, font: th.headFont}], {anchor: "b", ph: "title"}));
  out.push(rect(56, 132, 72, 5, th.accent, {round: true}));
}
function bulletParas(bullets, th, size, extra) {
  return bullets.map((b, i) => {
    const sub = isSub(b);
    return Object.assign({text: bulletText(b), size: sub ? Math.round(size * 0.85) : size, color: sub ? th.muted : th.text, font: th.bodyFont,
      bullet: sub ? "–" : "■", bulletColor: sub ? th.muted : th.accent, indent: sub ? 52 : 26, level: sub ? 1 : 0, gap: i ? (sub ? 0.25 : 0.55) : 0}, extra || {});
  });
}
function fitBullets(bullets, w, h, max, min) {
  return fitSize(bullets.map((b) => ({text: bulletText(b), indent: isSub(b) ? 52 : 26, scale: isSub(b) ? 0.85 : 1, gap: isSub(b) ? 0.25 : 0.55})), w, h, max, min);
}
function footer(th, o, out, onDark) {
  if (o.n) out.push(text(W - 116, H - 34, 80, 18, [{text: String(o.n), size: 11, color: onDark ? th.darkSub : th.muted, font: th.bodyFont}], {align: "r", anchor: "ctr", ph: "sldNum"}));
  if (o.deckTitle) out.push(text(56, H - 34, 560, 18, [{text: plain(o.deckTitle), size: 10, color: onDark ? th.darkSub : th.muted, font: th.bodyFont}], {anchor: "ctr", ph: "ftr"}));
}
function credit(o, th, x, y, w, color) {
  return o.credit ? [text(x, y, w, 14, [{text: o.credit, size: 8, color: color || th.muted, font: th.bodyFont}], {anchor: "ctr", name: "Picture credit"})] : [];
}

// o: {n, deckTitle, section, image: {w, h} | null, credit, preview}
export function planSlide(s, theme, o) {
  const th = typeof theme === "object" && theme ? theme : getTheme(theme);
  o = o || {};
  const out = [], L = s.layout, bullets = (s.bullets || []).filter((b) => bulletText(b));
  let bg = th.bg;

  if (L === "title" || L === "closing") {
    bg = th.dark;
    const center = L === "closing";
    out.push(rect(0, H - 14, W * 0.62, 14, th.accent), rect(W * 0.62, H - 14, W * 0.38, 14, th.accent2));
    if (!center) {
      out.push(rect(W - 250, -90, 340, 340, th.accent, {ellipse: true, alpha: 0.18}), rect(W - 150, 150, 200, 200, th.accent2, {ellipse: true, alpha: 0.16}));
      out.push(rect(64, 150, 8, 200, th.accent));
    }
    const t = s.title || " ", tw = center ? 780 : 700, tsz = fitSize([{text: t, wide: true}], tw, 150, center ? 54 : 50, 28);
    const sub = String(s.subtitle || "").trim();
    if (center) {
      out.push(text(90, 120, 780, 180, [{text: t, size: tsz, color: th.onDark, bold: true, font: th.headFont}], {align: "ctr", anchor: "b", ph: "ctrTitle"}));
      out.push(rect(W / 2 - 40, 318, 80, 5, th.accent, {round: true}));
      if (sub) out.push(text(130, 342, 700, 110, sub.split("\n").map((l) => ({text: l, size: 22, color: th.darkSub, font: th.bodyFont})), {align: "ctr", ph: "subTitle"}));
    } else {
      out.push(text(96, 92, tw, 168, [{text: t, size: tsz, color: th.onDark, bold: true, font: th.headFont}], {anchor: "b", ph: "ctrTitle"}));
      if (sub) out.push(text(96, 276, 640, 120, sub.split("\n").map((l) => ({text: l, size: 22, color: th.darkSub, font: th.bodyFont})), {ph: "subTitle"}));
    }
    return {bg, items: out};
  }

  if (L === "section") {
    bg = th.dark;
    const num = o.section ? String(o.section).padStart(2, "0") : "";
    out.push(rect(0, 0, 18, H, th.accent));
    if (num) out.push(text(W - 380, 60, 330, 300, [{text: num, size: 200, color: th.accent, bold: true, font: th.headFont, alpha: 0.35}], {align: "r", anchor: "ctr", name: "Section number"}));
    const t = s.title || " ", tsz = fitSize([{text: t, wide: true}], 640, 170, 48, 26);
    out.push(text(80, 120, 640, 170, [{text: t, size: tsz, color: th.onDark, bold: true, font: th.headFont}], {anchor: "b", ph: "title"}));
    out.push(rect(80, 306, 90, 5, th.accent2, {round: true}));
    if (s.subtitle) out.push(text(80, 328, 640, 120, [{text: s.subtitle, size: 22, color: th.darkSub, font: th.bodyFont}], {ph: "body"}));
    footer(th, o, out, true);
    return {bg, items: out};
  }

  if (L === "quote") {
    bg = th.soft;
    out.push(rect(0, 0, W, 10, th.accent));
    out.push(text(60, 30, 160, 160, [{text: "“", size: 160, color: th.accent, bold: true, font: "Georgia", alpha: 0.5}], {name: "Quote mark"}));
    const q = s.title || " ", qsz = fitSize([{text: q}], 720, 260, 36, 18);
    out.push(text(140, 120, 720, 260, [{text: q, size: qsz, color: th.head, italic: true, font: th.headFont}], {anchor: "ctr", ph: "title"}));
    if (s.subtitle) out.push(text(140, 396, 720, 40, [{text: "— " + s.subtitle.replace(/^[-—–\s]+/, ""), size: 20, color: th.accent, bold: true, font: th.bodyFont}], {ph: "body"}));
    footer(th, o, out);
    return {bg, items: out};
  }

  if (L === "picture") {
    bg = th.dark;
    const t = s.title || " ";
    out.push(text(56, 22, 848, 56, [{text: t, size: fitSize([{text: t, wide: true}], 848, 56, 30, 20), color: th.onDark, bold: true, font: th.headFont}], {anchor: "ctr", ph: "title"}));
    out.push(rect(56, 82, 60, 4, th.accent, {round: true}));
    const cap = String(s.subtitle || "").trim(), imgH = cap ? 372 : 410;
    if (o.image) out.push({kind: "image", x: 56, y: 100, w: 848, h: imgH});
    else if (o.preview) out.push(rect(56, 100, 848, imgH, th.soft, {alpha: 0.25}), text(56, 100, 848, imgH, [{text: "Add a picture" + (s.image_query ? ": " + s.image_query : ""), size: 18, color: th.darkSub, font: th.bodyFont}], {align: "ctr", anchor: "ctr", name: "Picture placeholder"}));
    if (cap) out.push(text(56, 100 + imgH + 8, 848, 32, [{text: cap, size: 16, color: th.darkSub, italic: true, font: th.bodyFont}], {align: "ctr", anchor: "t", ph: "body"}));
    out.push(...credit(o, th, 56, H - 22, 700, th.darkSub));
    if (o.n) out.push(text(W - 116, H - 30, 80, 18, [{text: String(o.n), size: 11, color: th.darkSub, font: th.bodyFont}], {align: "r", anchor: "ctr", ph: "sldNum"}));
    return {bg, items: out};
  }

  if (L === "two_column") {
    titleBlock(s, th, 848, out);
    const cols = [[s.heading, bullets], [s.heading2, (s.bullets2 || []).filter((b) => bulletText(b))]];
    const size = Math.min(...cols.map((c) => fitBullets(c[1], 360, 250, 22, 12)));
    cols.forEach(([head, list], k) => {
      const x = 56 + k * 436;
      out.push(rect(x, 156, 412, 326, th.soft, {round: true}), rect(x, 156, 412, 6, k ? th.accent2 : th.accent));
      const paras = [];
      if (head) paras.push({text: head, size: Math.max(size + 2, 16), color: th.head, bold: true, font: th.headFont});
      bulletParas(list, th, size).forEach((p, i) => { if (!i && head) p.gap = 0.7; paras.push(p); });
      out.push(text(x + 24, 180, 364, 288, paras.length ? paras : [{text: " ", size}], {ph: "body", idx: k + 1}));
    });
    footer(th, o, out);
    return {bg, items: out};
  }

  if (L === "stats") {
    titleBlock(s, th, 848, out);
    const st = (s.stats || []).filter((x) => x && (x.value || x.label)).slice(0, 4);
    const n = Math.max(1, st.length), gap = 24, cw = (848 - gap * (n - 1)) / n;
    const vsz = Math.min(...st.map((x) => fitSize([{text: x.value || " ", wide: true, one: true}], cw - 32, 110, n <= 2 ? 72 : n === 3 ? 60 : 48, 22)).concat([72]));
    st.forEach((x, k) => {
      const cx = 56 + k * (cw + gap), col = k % 2 ? th.accent2 : th.accent, valCol = k % 2 ? th.head : th.accent;
      out.push(rect(cx, 170, cw, 300, th.soft, {round: true}), rect(cx, 170, cw, 6, col));
      out.push(text(cx + 16, 196, cw - 32, 130, [{text: x.value || " ", size: vsz, color: valCol, bold: true, font: th.headFont}], {align: "ctr", anchor: "ctr", name: "Number " + (k + 1)}));
      out.push(text(cx + 20, 336, cw - 40, 120, [{text: x.label || " ", size: fitSize([{text: x.label || " "}], cw - 40, 120, 20, 12), color: th.text, font: th.bodyFont}], {align: "ctr", name: "Label " + (k + 1)}));
    });
    if (!st.length && o.preview) out.push(text(56, 200, 848, 100, [{text: "Add your numbers: one per line, like  20 Hz | lowest note we hear", size: 18, color: th.muted, font: th.bodyFont}], {align: "ctr", anchor: "ctr"}));
    footer(th, o, out);
    return {bg, items: out};
  }

  if (L === "diagram") {
    titleBlock(s, th, 848, out);
    const items = (s.diagram && s.diagram.items || []).filter((x) => x && (x.label || x.detail));
    if (items.length) out.push(...planDiagram(diagramId(s.diagram.type), items, th, {x: 56, y: 160, w: 848, h: 320}));
    else if (o.preview) out.push(text(56, 200, 848, 100, [{text: "Add the diagram's steps or parts: one per line, like  Microphone | turns sound into a signal", size: 18, color: th.muted, font: th.bodyFont}], {align: "ctr", anchor: "ctr"}));
    footer(th, o, out);
    return {bg, items: out};
  }

  // "content": title and points, with an optional picture on the right.
  const pic = !!o.image;
  const textW = pic ? 440 : 848;
  if (pic) {
    out.push(rect(540, 0, 420, H, th.soft));
    out.push({kind: "image", x: 562, y: 36, w: 376, h: o.credit ? 444 : 468});
    out.push(...credit(o, th, 562, 488, 376));
  }
  titleBlock(s, th, textW, out);
  if (bullets.length) {
    const size = fitBullets(bullets, textW, 320, pic ? 26 : 30, 12);
    out.push(text(56, 160, textW, 320, bulletParas(bullets, th, size), {ph: "body"}));
  } else if (!pic) {
    out.push(text(56, 160, textW, 320, [{text: " ", size: 24}], {ph: "body"}));
  }
  footer(th, o, out);
  return {bg, items: out};
}

// --------------------------------------------------------------- diagrams ---
function box(x, y, w, h, item, th, col, size) {
  const on = readableOn(col);
  const paras = [{text: item.label || " ", size, color: on, bold: true, font: th.headFont, align: "ctr"}];
  if (item.detail) paras.push({text: item.detail, size: Math.max(10, Math.round(size * 0.75)), color: on, font: th.bodyFont, align: "ctr", gap: 0.3});
  return [rect(x, y, w, h, col, {round: true}), text(x + 8, y + 6, w - 16, h - 12, paras, {align: "ctr", anchor: "ctr", name: "Diagram text"})];
}
function boxSize(items, w, h, max) {
  return Math.min(...items.map((it) => fitSize([{text: it.label || " ", wide: true}].concat(it.detail ? [{text: it.detail, scale: 0.75, gap: 0.3}] : []), w - 16, h - 12, max, 10)));
}
function colorAt(th, i, n) { return i % 2 ? th.accent2 : th.accent; }

export function planDiagram(type, items, th, a) {
  const out = [];
  items = items.slice(0, type === "hierarchy" ? 7 : 6);
  const n = items.length;
  if (type === "flow" || type === "timeline") {
    const arrowW = type === "flow" ? 26 : 0, gap = type === "flow" ? 42 : 18;
    const bw = (a.w - gap * (n - 1)) / n, bh = type === "flow" ? Math.min(200, a.h) : 120;
    const by = type === "flow" ? a.y + (a.h - bh) / 2 : a.y + 150;
    if (type === "timeline") out.push(rect(a.x, a.y + 110, a.w, 6, th.muted, {round: true}));
    const size = boxSize(items, bw, bh, n <= 3 ? 26 : n <= 4 ? 22 : 18);
    items.forEach((it, i) => {
      const x = a.x + i * (bw + gap);
      if (type === "timeline") {
        out.push(rect(x + bw / 2 - 11, a.y + 102, 22, 22, colorAt(th, i), {ellipse: true}));
        out.push(rect(x + bw / 2 - 1.5, a.y + 124, 3, 26, th.muted));
      }
      out.push(...box(x, by, bw, bh, it, th, colorAt(th, i), size));
      if (type === "flow" && i < n - 1) out.push({kind: "arrow", dir: "r", x: x + bw + (gap - arrowW) / 2, y: by + bh / 2 - 13, w: arrowW, h: 26, fill: th.muted});
    });
    return out;
  }
  if (type === "stack") {
    const gap = 10, bh = Math.min(64, (a.h - gap * (n - 1)) / n), total = n * bh + (n - 1) * gap, y0 = a.y + (a.h - total) / 2;
    const size = Math.min(...items.map((it) => fitSize([{text: (it.label || "") + "  " + (it.detail || ""), wide: true}], a.w - (n - 1) * 56 - 32, bh - 8, 20, 10)));
    items.forEach((it, i) => {
      const w = a.w - i * 56 * (n > 4 ? 0.6 : 1), x = a.x + (a.w - w) / 2, y = y0 + i * (bh + gap);
      out.push(rect(x, y, w, bh, colorAt(th, i), {round: true}));
      const line = "**" + plain(it.label || " ") + "**" + (it.detail ? "  " + plain(it.detail) : "");
      out.push(text(x + 16, y + 4, w - 32, bh - 8, [{text: line, size, color: readableOn(colorAt(th, i)), font: th.bodyFont}], {align: "ctr", anchor: "ctr", name: "Diagram text"}));
    });
    return out;
  }
  if (type === "hierarchy") {
    const root = items[0], kids = items.slice(1), k = Math.max(1, kids.length);
    const rw = 300, rh = 90, rx = a.x + (a.w - rw) / 2;
    out.push(...box(rx, a.y, rw, rh, root, th, isDarkTheme(th) ? th.accent : th.dark, boxSize([root], rw, rh, 24)));
    if (!kids.length) return out;
    const gap = 20, kw = (a.w - gap * (k - 1)) / k, kh = Math.min(140, a.h - rh - 60), ky = a.y + a.h - kh;
    const midY = a.y + rh + (ky - a.y - rh) / 2;
    out.push(rect(a.x + a.w / 2 - 1.5, a.y + rh, 3, midY - a.y - rh, th.muted));
    if (k > 1) out.push(rect(a.x + kw / 2, midY - 1.5, a.w - kw, 3, th.muted));
    const size = boxSize(kids, kw, kh, k <= 3 ? 24 : 20);
    kids.forEach((it, i) => {
      const x = a.x + i * (kw + gap);
      out.push(rect(x + kw / 2 - 1.5, midY, 3, ky - midY, th.muted));
      out.push(...box(x, ky, kw, kh, it, th, colorAt(th, i), size));
    });
    return out;
  }
  // cycle: boxes round a ring, with arrows between them going clockwise.
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2, rx = Math.min(a.w / 2 - 110, 300), ry = a.h / 2 - 44;
  const bw = n <= 4 ? 200 : 170, bh = 78;
  out.push(rect(cx - rx, cy - ry, rx * 2, ry * 2, th.muted, {ellipse: true, alpha: 0, line: th.muted}));
  const size = boxSize(items, bw, bh, 20);
  const pos = items.map((_, i) => { const t = -Math.PI / 2 + (i * 2 * Math.PI) / n; return {t, x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t)}; });
  pos.forEach((p, i) => {
    const q = (i + 0.5) / n * 2 * Math.PI - Math.PI / 2, ax = cx + rx * Math.cos(q), ay = cy + ry * Math.sin(q);
    const deg = (Math.atan2(ry * Math.cos(q), -rx * Math.sin(q)) * 180) / Math.PI;
    out.push({kind: "arrow", dir: "r", x: ax - 14, y: ay - 12, w: 28, h: 24, fill: th.muted, rot: Math.round(deg)});
  });
  items.forEach((it, i) => out.push(...box(pos[i].x - bw / 2, pos[i].y - bh / 2, bw, bh, it, th, colorAt(th, i), size)));
  return out;
}
