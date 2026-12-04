// Images and presentations for the writing coach.
//
// Pictures are too big for localStorage (about 5 MB for everything), so they
// live in this browser's IndexedDB, which can hold hundreds of megabytes. The
// assignment itself (in localStorage) only keeps the list: id, caption, size.
// Everything above the "browser only" line is plain logic that the tests run.

import {prompts, trim, nowIso} from "./engine.js";
import * as D from "./slide-design.js";

export const MAX_IMAGES = 40;                 // per assignment
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const MAX_SIDE = 1920;                 // longest side kept, in pixels
export const KEEP_ORIGINAL_BYTES = 1200 * 1024;
export const MAX_SLIDES = 30;

const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const newImageId = () => rid("img");
export const newSlideId = () => rid("s");

// ------------------------------------------------------------- figures ---
// Each picture is a numbered figure (its place in the list). "[Figure 2]" in the
// draft marks where it goes when the draft is downloaded.
export const FIGURE_RE = /\[\s*(?:figure|fig\.?|image|screenshot)\s*(\d{1,3})\s*\]/gi;
export const figureMarker = (n) => "[Figure " + n + "]";

export function figureRefs(text) {
  const out = new Set();
  for (const m of String(text || "").matchAll(FIGURE_RE)) out.add(Number(m[1]));
  return out;
}
// map: {oldNumber: newNumber}; a number missing from the map (a deleted figure) loses its marker.
export function renumberFigures(text, map) {
  return String(text || "").replace(FIGURE_RE, (all, n) => (map[n] ? figureMarker(map[n]) : ""))
    .replace(/[ \t]+\n/g, "\n").replace(/ {2,}/g, " ");
}
// Moves an image in the list and says how the figure numbers changed.
export function moveImage(images, from, to) {
  const list = images.slice();
  if (to < 0 || to >= list.length || from === to) return {images: list, map: null};
  const [it] = list.splice(from, 1);
  list.splice(to, 0, it);
  const map = {};
  images.forEach((img, i) => { map[i + 1] = list.indexOf(img) + 1; });
  return {images: list, map};
}
export function removeImage(images, index) {
  const list = images.slice(), map = {};
  list.splice(index, 1);
  images.forEach((img, i) => { if (i !== index) map[i + 1] = list.indexOf(img) + 1; });
  return {images: list, map};
}
export function cleanImages(v, max) {
  return (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object" && /^img[a-z0-9]{4,20}$/.test(String(x.id || "")))
    .map((x) => {
      const out = {id: x.id, caption: clean(x.caption, 300), w: Math.max(0, Number(x.w) || 0), h: Math.max(0, Number(x.h) || 0),
        type: x.type === "jpeg" ? "jpeg" : "png", added_at: String(x.added_at || "")};
      const c = cleanCredit(x.credit);
      if (c) out.credit = c;
      return out;
    }).slice(0, max || MAX_IMAGES);
}
// Where a picture from a picture library came from, so it can be credited.
export function cleanCredit(c) {
  if (!c || typeof c !== "object") return null;
  const url = (u) => (/^https:\/\/[^\s"<>]+$/.test(String(u || "")) ? String(u).slice(0, 500) : "");
  const out = {title: clean(c.title, 160), author: clean(c.author, 120), license: clean(c.license, 40), source: clean(c.source, 40), url: url(c.url)};
  return out.source || out.author || out.url ? out : null;
}
export function creditText(c) {
  if (!c) return "";
  return [c.title ? "“" + c.title + "”" : "Picture", c.author ? "by " + c.author : "", c.license ? "(" + c.license + ")" : "", c.source ? "via " + c.source : ""]
    .filter(Boolean).join(" ");
}

// The draft as blocks for Word and for printing: headings, paragraphs, bullets and
// figures. A line that is only "[Figure 2]" puts the picture there; a marker inside
// a sentence puts it straight after that paragraph. Pictures you never placed go at
// the end, under "Figures", so nothing the brief asked for is left out.
export function draftBlocks(a) {
  const images = cleanImages(a.images), blocks = [], placed = new Set();
  const fig = (n) => {
    if (placed.has(n) || !images[n - 1]) return;
    placed.add(n);
    blocks.push({kind: "fig", n, id: images[n - 1].id, caption: images[n - 1].caption});
  };
  blocks.push({kind: "title", text: a.title || "My work"});
  const meta = [a.course, a.due ? "due " + a.due : ""].filter(Boolean).join(" · ");
  if (meta) blocks.push({kind: "subtitle", text: meta});
  for (const raw of String(a.working_draft || "").split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const only = line.replace(FIGURE_RE, "").trim();
    const refs = [...line.matchAll(FIGURE_RE)].map((m) => Number(m[1]));
    if (!only) { refs.forEach(fig); continue; }
    const text = line.replace(FIGURE_RE, (all, n) => (images[n - 1] ? "(Figure " + n + ")" : ""));
    let m;
    if ((m = text.match(/^#\s+(.*)/))) blocks.push({kind: "h1", text: m[1]});
    else if ((m = text.match(/^#{2,6}\s+(.*)/))) blocks.push({kind: "h2", text: m[1]});
    else if ((m = text.match(/^[-*•]\s+(.*)/))) blocks.push({kind: "li", text: m[1]});
    else blocks.push({kind: "p", text});
    refs.forEach(fig);
  }
  const rest = images.map((x, i) => i + 1).filter((n) => !placed.has(n));
  if (rest.length) { blocks.push({kind: "h1", text: "Figures"}); rest.forEach(fig); }
  return blocks;
}

// --------------------------------------------------- what the brief asks ---
const IMG_STRONG = /\b(screen\s*shots?|screen\s*grabs?|screen\s*captures?|photos?|photographs?|pictures?|diagrams?|annotated|annotations?)\b/i;
const IMG_WEAK = /\b(images?|visuals?|figures?|illustrations?|graphs?|charts?)\b/i;
const IMG_VERB = /\b(include|add|insert|attach|provide|use|using|show|showing|support|evidence|embed|label|with)\b/i;
const NOT_IMG = /\b(stereo\s+image|figure\s+out|key\s+figures?)\b/gi;
const PRES = /\b(presentations?|power\s*points?|pptx?|keynote|google\s+slides|slide\s*(?:show|deck)s?|pitch\s+deck|slides|present\s+(?:to|your|it|this|their|the|a|an)\b|presenting)\b/i;
const NOT_PRES = /\b(slide\s+guitars?|slides?\s+(?:fader|pot)s?|pitch\s+slides?)\b/gi;
const PRES_OPTION = /\b(or|alternatively|option(?:al(?:ly)?)?|choose|choice|may|can|could|either|if you (?:prefer|wish|like))\b/i;

function sentences(text) {
  return String(text || "").split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}
const quote = (s) => (s = s.replace(/^\s*(?:[-*•▪◦]|\d+[.)])\s+/, ""), s.length > 220 ? s.slice(0, 217) + "..." : s);

// What the brief says about pictures and presentations, with the sentence that says it.
export function mediaNeeds(a) {
  const out = {images: null, presentation: null};
  for (const s of sentences([a.brief_text, a.rubric_text].filter(Boolean).join("\n"))) {
    const img = s.replace(NOT_IMG, " "), pres = s.replace(NOT_PRES, " ");
    if (!out.images && (IMG_STRONG.test(img) || (IMG_WEAK.test(img) && IMG_VERB.test(img)))) out.images = {quote: quote(s)};
    if (PRES.test(pres)) {
      const kind = PRES_OPTION.test(pres) ? "allowed" : "required";
      if (!out.presentation || (kind === "required" && out.presentation.kind === "allowed")) out.presentation = {kind, quote: quote(s)};
    }
  }
  return out;
}

// --------------------------------------------------------------- slides ---
// A slide: {id, layout, title, subtitle, bullets, heading, heading2, bullets2,
// stats: [{value, label}], diagram: {type, items: [{label, detail}]}, notes, image, image_query}.
// Which fields show depends on the layout (see slide-design.js). A bullet that
// starts with two spaces is a sub-point of the one before it.
export const cleanBullets = (list) => (Array.isArray(list) ? list : String(list || "").split("\n"))
  .map((b) => { const raw = String(b == null ? "" : b), sub = /^(\s{2,}|\t)/.test(raw); const t = clean(raw.replace(/^\s*[-*•–]\s*/, ""), 300); return t ? (sub ? "  " + t : t) : ""; })
  .filter(Boolean).slice(0, 12);
export function blankSlide(f) {
  f = f || {};
  const layout = D.layoutId(f.layout);
  const out = {id: newSlideId(), layout, title: clean(f.title, 300), subtitle: String(f.subtitle == null ? "" : f.subtitle).replace(/[ \t]+/g, " ").trim().slice(0, 300),
    bullets: cleanBullets(f.bullets), heading: clean(f.heading, 80), heading2: clean(f.heading2, 80), bullets2: cleanBullets(f.bullets2),
    stats: (Array.isArray(f.stats) ? f.stats : []).filter((x) => x && typeof x === "object").map((x) => ({value: clean(x.value, 24), label: clean(x.label, 120)})).filter((x) => x.value || x.label).slice(0, 4),
    diagram: {type: D.diagramId(f.diagram && f.diagram.type), items: (f.diagram && Array.isArray(f.diagram.items) ? f.diagram.items : [])
      .map((x) => (typeof x === "string" ? {label: x} : x)).filter((x) => x && typeof x === "object")
      .map((x) => ({label: clean(x.label, 60), detail: clean(x.detail, 120)})).filter((x) => x.label || x.detail).slice(0, 7)},
    notes: String(f.notes || "").trim().slice(0, 4000), image: /^img[a-z0-9]{4,20}$/.test(String(f.image || "")) ? f.image : "",
    image_query: clean(f.image_query, 80)};
  // Older slides kept a title slide's subtitle in its bullets.
  if ((layout === "title" || layout === "section" || layout === "closing") && f.subtitle == null && out.bullets.length) { out.subtitle = out.bullets.map((b) => b.trim()).join("\n"); out.bullets = []; }
  return out;
}
// The editor writes numbers and diagram parts as "value | label" lines.
export const pairsText = (list, a, b) => (list || []).map((x) => x[a] + (x[b] ? " | " + x[b] : "")).join("\n");
export const parsePairs = (text, a, b) => String(text || "").split("\n").map((l) => l.trim()).filter(Boolean)
  .map((l) => { const k = l.indexOf("|"); return k < 0 ? {[a]: l, [b]: ""} : {[a]: l.slice(0, k).trim(), [b]: l.slice(k + 1).trim()}; });
// Text lines of a slide, whatever its layout (for the AI, listening and text export).
export function slideLines(s) {
  const L = s.layout, out = [];
  if (s.subtitle) out.push(L === "quote" ? "— " + s.subtitle : s.subtitle);
  if (L === "two_column") {
    if (s.heading || s.bullets.length) out.push((s.heading || "Left") + ":", ...s.bullets.map((b) => (D.isSub(b) ? "    - " : "  - ") + b.trim()));
    if (s.heading2 || s.bullets2.length) out.push((s.heading2 || "Right") + ":", ...s.bullets2.map((b) => (D.isSub(b) ? "    - " : "  - ") + b.trim()));
  } else s.bullets.forEach((b) => out.push((D.isSub(b) ? "  - " : "- ") + b.trim()));
  if (L === "stats") s.stats.forEach((x) => out.push("- " + x.value + ": " + x.label));
  if (L === "diagram" && s.diagram.items.length) out.push("Diagram (" + s.diagram.type + "): " + s.diagram.items.map((x) => x.label + (x.detail ? " (" + x.detail + ")" : "")).join(" → "));
  return out;
}
// Section numbers for section slides, and the context each slide is drawn with.
export function slideContext(deck, i, extra) {
  const slides = deck.slides || [];
  let section = 0;
  for (let k = 0; k <= i && k < slides.length; k++) if (slides[k].layout === "section") section++;
  return Object.assign({theme: D.getTheme(deck.theme), deckTitle: i > 0 ? deck.title : "", section, n: i + 1}, extra || {});
}
// A deck: its slides, plus the pictures it owns (found in picture libraries or
// uploaded onto a slide). An assignment's slides can also use its figures.
export function cleanDeck(d) {
  if (!d || typeof d !== "object" || !Array.isArray(d.slides)) return null;
  const out = {title: clean(d.title, 160), theme: D.themeId(d.theme), slides: d.slides.filter((s) => s && typeof s === "object").slice(0, MAX_SLIDES)
    .map((s) => Object.assign(blankSlide(s), /^s[a-z0-9]{4,20}$/.test(String(s.id || "")) ? {id: s.id} : {})),
  pictures: cleanImages(d.pictures, 200), made_at: String(d.made_at || ""), updated_at: String(d.updated_at || "")};
  if (/^d[a-z0-9]{4,20}$/.test(String(d.id || ""))) out.id = d.id;
  if (d.source && typeof d.source === "object") out.source = {kind: clean(d.source.kind, 20), assignment: clean(d.source.assignment, 80),
    lessons: (Array.isArray(d.source.lessons) ? d.source.lessons : []).map((x) => clean(x, 120)).filter(Boolean).slice(0, 20),
    topic: clean(d.source.topic, 200), audience: clean(d.source.audience, 20), module: clean(d.source.module, 80)};
  if (d.created_at) out.created_at = String(d.created_at);
  return out;
}
// Teaching slides: decks made from lessons or a topic, stored on their own
// (not in any assignment), so they never mix with assignment presentations.
export const newDeckId = () => rid("d");
export class TeachingDecks {
  constructor(store) { this.store = store; }
  all() {
    const raw = this.store.get("decks", {}) || {}, out = {};
    for (const [id, d] of Object.entries(raw)) { const c = cleanDeck(Object.assign({}, d, {id})); if (c && c.id === id) out[id] = c; }
    return out;
  }
  list() { return Object.values(this.all()).sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at))); }
  get(id) { const d = this.all()[id]; if (!d) throw new Error("That slide deck no longer exists."); return d; }
  save(d) { const all = this.store.get("decks", {}) || {}; d.updated_at = nowIso(); all[d.id] = d; this.store.set("decks", all); return d; }
  add(f) { const d = cleanDeck(Object.assign({slides: []}, f)); d.id = newDeckId(); d.created_at = nowIso(); return this.save(d); }
  remove(id) { const all = this.store.get("decks", {}) || {}; const d = all[id]; delete all[id]; this.store.set("decks", all); return d ? cleanImages(d.pictures, 200).map((x) => x.id) : []; }
}
// Every picture id still in use: assignment figures, assignment slides' pictures and teaching decks' pictures.
export function usedImageIds(assignments, decks) {
  const used = new Set();
  for (const a of Object.values(assignments || {})) {
    cleanImages(a.images).forEach((x) => used.add(x.id));
    const d = cleanDeck(a.deck);
    if (d) d.pictures.forEach((x) => used.add(x.id));
  }
  for (const d of Object.values(decks || {})) { const c = cleanDeck(d); if (c) c.pictures.forEach((x) => used.add(x.id)); }
  return used;
}
// Slides from the AI. "figure" is a figure number from the student's pictures.
const strList = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => (x && typeof x === "object" ? x.text || x.label || "" : x));
// The AI marks a sub-point with "- " at the start; inside the app it is two spaces.
// The first bullet can't be a sub-point, and a list that is all "- " is a plain list.
function aiBullets(v) {
  const list = strList(v).map((b) => String(b || "")).filter((b) => b.trim()), dash = (t) => /^\s*-\s+/.test(t), all = list.every(dash);
  return list.map((t, i) => (dash(t) && i && !all ? "  " + t.replace(/^\s*-\s+/, "") : t.replace(/^\s*[-*•]\s*/, "")));
}
export function validateSlides(obj, images) {
  const items = obj && !Array.isArray(obj) ? obj.slides : obj;
  if (!Array.isArray(items)) throw new Error("expected a list of slides");
  images = images || [];
  const out = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    let layout = D.layoutId(it.layout || it.type);
    if (layout === "title" && out.length) layout = "section";
    const quote = layout === "quote" ? clean(it.quote || it.text || it.title, 300) : "";
    const title = quote || clean(it.title || it.heading, 160);
    if (!title) continue;
    const n = Number(it.figure), img = Number.isInteger(n) && n >= 1 && images[n - 1] ? images[n - 1].id : "";
    let bullets = aiBullets(it.bullets || it.points || it.left || []);
    let subtitle = it.subtitle != null ? String(it.subtitle) : layout === "quote" ? String(it.attribution || it.author || it.source || "") : layout === "picture" ? String(it.caption || "") : null;
    if (subtitle == null && (layout === "title" || layout === "section" || layout === "closing")) { subtitle = bullets.join("\n"); bullets = []; }
    const stats = (Array.isArray(it.stats) ? it.stats : Array.isArray(it.numbers) ? it.numbers : []).map((x) => (typeof x === "string" ? {value: x.split(/\s*[|:]\s*/)[0], label: x.split(/\s*[|:]\s*/).slice(1).join(" ")} : x));
    const dg = it.diagram && typeof it.diagram === "object" ? it.diagram : {type: it.diagram_type, items: it.steps || it.items || it.parts};
    const slide = blankSlide({layout, title, subtitle: subtitle == null ? "" : subtitle, bullets, bullets2: aiBullets(it.bullets2 || it.right || []),
      heading: it.heading || it.left_heading, heading2: it.heading2 || it.right_heading, stats, notes: it.notes || it.speaker_notes || "", image: img,
      diagram: {type: dg.type || it.diagram_type || (/cycle|flow|hierarchy|timeline|stack/.test(String(it.layout)) ? it.layout : ""), items: Array.isArray(dg.items) ? dg.items : []},
      image_query: /^(none|n\/a|-)$/i.test(String(it.image_query || "").trim()) ? "" : it.image_query});
    // A layout with nothing to show falls back to title and points.
    if (layout === "two_column" && !slide.bullets2.length && !slide.heading2) slide.layout = "content";
    if (layout === "stats" && !slide.stats.length) slide.layout = "content";
    if (layout === "diagram" && slide.diagram.items.length < 2) { slide.bullets = slide.bullets.length ? slide.bullets : slide.diagram.items.map((x) => x.label); slide.layout = "content"; }
    out.push(slide);
  }
  if (!out.length) throw new Error("need at least one slide");
  return out.slice(0, MAX_SLIDES);
}
export const deckTheme = (obj) => D.themeId(obj && !Array.isArray(obj) ? obj.theme : "");
export function deckText(deck) {
  return (deck && deck.slides || []).map((s, i) => "Slide " + (i + 1) + " (" + ((D.LAYOUTS.find((l) => l.id === s.layout) || {}).name || "") + "): " + s.title +
    (slideLines(s).length ? "\n" + slideLines(s).join("\n") : "") + (s.image ? "\n(picture)" : "") +
    (s.notes ? "\nSpeaker notes: " + s.notes : "")).join("\n\n");
}
export function deckMarkdown(deck) {
  if (!deck || !deck.slides || !deck.slides.length) return "";
  return ["## My presentation" + (deck.title ? ": " + deck.title : ""), ""].concat(deck.slides.map((s, i) => "### Slide " + (i + 1) + ": " + s.title + "\n" +
    slideLines(s).join("\n") + (s.notes ? "\n\n_Speaker notes:_ " + s.notes : "") + "\n")).join("\n");
}
export function imagesMarkdown(a) {
  const imgs = cleanImages(a.images);
  return imgs.length ? ["## Figures", "", ...imgs.map((x, i) => "- Figure " + (i + 1) + (x.caption ? ": " + x.caption : "")), ""].join("\n") : "";
}
const figList = (images) => cleanImages(images).map((x, i) => "Figure " + (i + 1) + ": " + (x.caption || "(no caption)")).join("\n");

const SLIDES_SYSTEM = "You help a college student turn their OWN written work and notes into presentation slides. " +
  "Use only the ideas, facts and terms in the student's text. Never add content, facts, examples or arguments of your own, " +
  "and never fill gaps for them: point gaps out instead. You reply only with JSON.";
// How the AI describes designed slides. Shared by every kind of deck.
const LAYOUT_GUIDE = "Design it like a real PowerPoint deck: pick the layout that suits each slide and mix them, so it doesn't look the same on every slide.\n" +
  "Layouts:\n" +
  "- \"title\": slide 1 only. \"title\" and a short \"subtitle\".\n" +
  "- \"section\": a divider that starts a new part of the talk. \"title\" and an optional one-line \"subtitle\". Use 1 to 3 in decks of 8 or more slides.\n" +
  "- \"bullets\": \"title\" and 2 to 5 \"bullets\" of under 12 words. Start a bullet with \"- \" to make it a sub-point of the bullet before it (use sparingly).\n" +
  "- \"two_column\": comparing two things (before and after, pros and cons, A versus B). \"title\", \"left_heading\", \"left\" (2 to 4 bullets), \"right_heading\", \"right\".\n" +
  "- \"diagram\": when a process, signal chain, cycle, structure or timeline is easier to see than read. \"title\" and \"diagram\": {\"type\": one of " +
  "\"flow\" (steps in order), \"cycle\" (steps that repeat), \"hierarchy\" (first item is the whole, the rest are its parts), \"stack\" (layers, top first), \"timeline\" (dates or stages in order); " +
  "\"items\": 3 to 6 of {\"label\": 1 to 4 words, \"detail\": under 8 words or \"\"}}. Use a diagram whenever one would help understanding.\n" +
  "- \"stats\": 2 to 4 key numbers or short facts. \"title\" and \"stats\": [{\"value\": under 10 characters, \"label\": under 10 words}].\n" +
  "- \"quote\": one memorable quote or key definition. \"quote\" and \"attribution\".\n" +
  "- \"picture\": when a picture does the work (a piece of equipment, a place, a layout). \"title\", a one-line \"caption\" and an \"image_query\".\n" +
  "- \"closing\": the last slide, e.g. \"Questions?\" or the one big takeaway, with an optional \"subtitle\".\n" +
  "Also pick a colour \"theme\" for the deck: one of " + Object.keys(D.THEMES).map((k) => "\"" + k + "\"").join(", ") + ".\n";
const SLIDES_JSON = 'Reply ONLY with JSON like: {"theme": "classic", "slides": [{"layout": "title", "title": "...", "subtitle": "...", "notes": "...", "figure": 0}, ' +
  '{"layout": "bullets", "title": "...", "bullets": ["...", "- a sub-point", "..."], "notes": "...", "figure": 2}, ' +
  '{"layout": "diagram", "title": "...", "diagram": {"type": "flow", "items": [{"label": "...", "detail": "..."}]}, "notes": "...", "figure": 0}]}';
export const slidePrompts = {
  // Slides from the student's own draft and notes.
  fromWork(a, source, n) {
    const figs = figList(a.images);
    return [{role: "system", content: SLIDES_SYSTEM}, {role: "user", content: prompts.brief(a) +
      '\nHere is my own work (my draft and notes):\n"""\n' + trim(source, 7000) + '\n"""\n' +
      (figs ? "\nMy pictures:\n" + figs + "\n" : "") +
      "\nTurn MY work into " + (n ? "about " + n : "6 to 12") + " slides. Rules:\n" +
      "- Slide 1 is a title slide: the title of my presentation, and the course or assignment name as the subtitle.\n" +
      "- Every other slide: a short title (under 8 words) and content that condenses MY points in MY terms, " +
      "and speaker notes of 2 to 5 sentences taken from my own sentences (tidied only slightly) so I can say them out loud.\n" +
      "- Layouts only change how MY content is shown: a diagram must only use steps or parts I wrote about, numbers only ones in my work, quotes only ones I used.\n" +
      "- If one of my pictures fits a slide, put its figure number in \"figure\" (otherwise 0). A slide with a figure uses layout \"bullets\" or \"picture\".\n" +
      "- If the brief or rubric asks for something my work doesn't cover yet, add a slide titled with that topic, with no bullets, " +
      "and speaker notes starting \"TO DO:\" that ask me what to add. Don't write it for me.\n" +
      "- Keep the order of my work. Only end with a conclusion slide if my work has a conclusion.\n" + LAYOUT_GUIDE + SLIDES_JSON}];
  },
  // No draft yet: a structure with guiding questions, and no content.
  plan(a, n) {
    return [{role: "system", content: SLIDES_SYSTEM}, {role: "user", content: prompts.brief(a) +
      "\nI haven't written my presentation yet. Plan its structure as " + (n ? "about " + n : "6 to 10") + " slides.\n" +
      "- Slide 1 is a title slide (layout \"title\", a working title, no subtitle).\n" +
      "- Use \"section\" slides for the main parts, and \"bullets\" for the rest. Suggest \"picture\" where the brief asks for screenshots or pictures. No diagrams, numbers or quotes: I make those.\n" +
      "- For every other slide give a title saying what the slide is for, NO bullets (I write those), and speaker notes starting \"TO DO:\" " +
      "with 2 or 3 guiding questions I should answer on that slide and which brief or rubric point it covers.\n" +
      "- If the brief asks for screenshots or pictures, say in the notes which slide they belong on. \"figure\" is always 0.\n" +
      "- Don't write any of the content or answers.\n" + "Also pick a colour \"theme\": one of " + Object.keys(D.THEMES).map((k) => "\"" + k + "\"").join(", ") + ".\n" + SLIDES_JSON}];
  },
  // Teaching slides from lessons (or a topic): here the AI does write the content.
  teaching(f) {
    const pitch = f.audience === "pitch", self = f.audience === "self", q3 = '"""';
    return [{role: "system", content: "You are an experienced, accurate music technology teacher who makes clear, engaging slide decks. You reply only with JSON."},
      {role: "user", content: (f.source ? "Make a slide deck from these lessons:\n" + q3 + "\n" + trim(f.source, 8000) + "\n" + q3 + "\n" : "Make a slide deck that teaches: " + f.topic + "\n") +
      (f.context ? "Course context: " + f.context + "\n" : "") +
      "\nIt is for " + (pitch ? "pitching this idea to my lecturers: what it is, why it matters, how it works, and what I plan to do with it." :
        self ? "my own revision: clear, compact, easy to remember." : "teaching a class of students who are new to it.") + " " +
      "Use about " + (f.n || "8 to 12") + " slides. Rules:\n" +
      "- Slide 1 is a title slide with a clear title and a subtitle. End with a closing slide.\n" +
      "- One idea per slide. Bullets are under 12 words each; **bold** the key term.\n" +
      "- Include at least one diagram when the topic has a process, signal chain, cycle or structure (most do), and use pictures where seeing the thing helps.\n" +
      "- Speaker notes: 3 to 6 sentences saying what to explain on that slide, in a natural teaching voice, with an example.\n" +
      (f.source ? "- Keep to the facts in the lessons. Don't add facts you aren't sure of.\n" : "- Be accurate. Don't include anything you aren't sure of.\n") +
      (pitch ? "" : "- Near the end, add a \"Quick check\" slide with 2 or 3 questions (answers in the speaker notes), then a recap slide.\n") +
      "- \"image_query\" on \"bullets\" and \"picture\" slides: 2 to 4 plain words to search a free photo library for a picture that helps on this slide (a real object, place or diagram, " +
      "e.g. \"mixing console faders\", \"compressor diagram\"), or \"\" if no picture would help. No people's names or brands. Give one on about half the bullet slides.\n" +
      LAYOUT_GUIDE +
      'Reply ONLY with JSON like: {"theme": "studio", "slides": [{"layout": "title", "title": "...", "subtitle": "...", "notes": "..."}, ' +
      '{"layout": "bullets", "title": "...", "bullets": ["**Term**: ...", "..."], "notes": "...", "image_query": "recording studio"}, ' +
      '{"layout": "diagram", "title": "...", "diagram": {"type": "flow", "items": [{"label": "Microphone", "detail": "sound to signal"}, {"label": "...", "detail": "..."}]}, "notes": "..."}, ' +
      '{"layout": "stats", "title": "...", "stats": [{"value": "120 dB", "label": "..."}], "notes": "..."}]}'}];
  },
  feedback(a, deck) {
    return [{role: "system", content: "You are a presentation coach for a college student. You help them improve their OWN slides. " +
      "Never write slide text or speaker notes for them: no replacement bullets or sentences. Explain problems and ask guiding questions instead."},
    {role: "user", content: prompts.brief(a) + '\nHere are my slides:\n"""\n' + trim(deckText(deck), 7000) + '\n"""\n\n' +
      "Give feedback like a tutor marking against the brief and rubric:\n1. What is working well\n" +
      "2. What is missing, mapped to the brief or rubric\n3. Slides with too much or too little on them, or in a confusing order\n" +
      "4. Whether my speaker notes would make a clear talk, and roughly how long it would take to present\n" +
      "5. Three specific things to improve next, as instructions or questions\nRefer to slides by number. Don't rewrite my text."}];
  },
};

// -------------------------------------------------------------- printing ---
// Self-contained pages for "Print or save as PDF". urls maps image id -> URL.
const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const boldHtml = (s) => escHtml(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");

export function draftHtml(a, urls) {
  const body = [];
  let list = false;
  for (const b of draftBlocks(a)) {
    if (b.kind !== "li" && list) { body.push("</ul>"); list = false; }
    if (b.kind === "title") body.push("<h1>" + boldHtml(b.text) + "</h1>");
    else if (b.kind === "subtitle") body.push('<p class="sub">' + boldHtml(b.text) + "</p>");
    else if (b.kind === "h1") body.push("<h2>" + boldHtml(b.text) + "</h2>");
    else if (b.kind === "h2") body.push("<h3>" + boldHtml(b.text) + "</h3>");
    else if (b.kind === "li") { if (!list) { body.push("<ul>"); list = true; } body.push("<li>" + boldHtml(b.text) + "</li>"); }
    else if (b.kind === "fig") body.push('<figure><img src="' + escHtml(urls[b.id] || "") + '" alt="' + escHtml(b.caption || "Figure " + b.n) + '"><figcaption>Figure ' + b.n + (b.caption ? ": " + escHtml(b.caption) : "") + "</figcaption></figure>");
    else body.push("<p>" + boldHtml(b.text) + "</p>");
  }
  if (list) body.push("</ul>");
  return "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + escHtml(a.title) + "</title><style>" +
    "@page{size:A4;margin:2.2cm}body{font:12pt/1.5 Calibri,Carlito,Arial,sans-serif;color:#111;max-width:17cm;margin:0 auto}" +
    "h1{font-size:22pt;font-weight:normal;margin:0 0 4pt}.sub{color:#555;margin:0 0 18pt}h2{font-size:15pt;margin:18pt 0 6pt}h3{font-size:13pt;margin:12pt 0 4pt}" +
    "figure{margin:12pt 0;text-align:center;break-inside:avoid}img{max-width:100%;max-height:22cm}figcaption{font-style:italic;font-size:10pt;margin-top:4pt}" +
    "</style></head><body>" + body.join("") + "</body></html>";
}

// Draws a slide as HTML from its plan (slide-design.js). Sizes are in cqw (1% of
// the slide's width), so the same HTML works for thumbnails, presenting and printing.
const pc = (v, of) => +(v / of * 100).toFixed(3) + "%";
const cq = (pt) => +(pt / 9.6).toFixed(3) + "cqw";
const pos = (it) => "left:" + pc(it.x, D.W) + ";top:" + pc(it.y, D.H) + ";width:" + pc(it.w, D.W) + ";height:" + pc(it.h, D.H) + ";";
function itemHtml(it, url) {
  if (it.kind === "rect") {
    const r = it.ellipse ? "50%" : it.round ? cq(Math.min(it.w, it.h) * 0.08) : "0";
    return '<div class="sx" style="' + pos(it) + (it.alpha === 0 ? "" : "background:#" + it.fill + ";") + "border-radius:" + r + ";" +
      (it.alpha && it.alpha < 1 ? "opacity:" + it.alpha + ";" : "") + (it.line ? "border:" + cq(2) + " solid #" + it.line + ";box-sizing:border-box;" : "") + '"></div>';
  }
  if (it.kind === "arrow") {
    return '<div class="sx" style="' + pos(it) + (it.rot ? "transform:rotate(" + it.rot + "deg);" : "") + '"><svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%">' +
      '<polygon points="0,25 55,25 55,0 100,50 55,100 55,75 0,75" fill="#' + it.fill + '"/></svg></div>';
  }
  if (it.kind === "image") return url ? '<div class="sx si" style="' + pos(it) + '"><img src="' + escHtml(url) + '" alt=""></div>' : "";
  if (it.kind !== "text") return "";
  const just = {t: "flex-start", ctr: "center", b: "flex-end"}[it.anchor] || "flex-start";
  return '<div class="sx st" style="' + pos(it) + "justify-content:" + just + ";text-align:" + ({l: "left", ctr: "center", r: "right"}[it.align] || "left") + '">' +
    it.paras.map((p) => '<div class="sp" style="font-size:' + cq(p.size) + ";color:#" + p.color + ";font-family:" + (D.FONT_STACKS[p.font] || D.FONT_STACKS.Calibri).replace(/'/g, "&#39;") + ";" +
      (p.bold ? "font-weight:700;" : "") + (p.italic ? "font-style:italic;" : "") + (p.alpha && p.alpha < 1 ? "opacity:" + p.alpha + ";" : "") +
      (p.gap ? "margin-top:" + cq(p.gap * p.size) + ";" : "") + (p.align ? "text-align:" + ({l: "left", ctr: "center", r: "right"}[p.align]) + ";" : "") +
      (p.bullet ? "padding-left:" + cq(p.indent || 0) + ";" : "") + '">' +
      (p.bullet ? '<span class="sb" style="left:' + cq((p.indent || 0) - 22) + ";color:#" + p.bulletColor + '">' + escHtml(p.bullet) + "</span>" : "") +
      boldHtml(p.text).replace(/\n/g, "<br>") + "</div>").join("") + "</div>";
}
// ctx: {theme, deckTitle, section, n, preview} (see slideContext). Older callers pass a slide number.
export function slideHtml(s, url, n, credit, ctx) {
  ctx = Object.assign({n}, ctx || {});
  const hasImg = !!url && D.takesImage(s.layout);
  const plan = D.planSlide(s, ctx.theme, {n: ctx.n, deckTitle: ctx.deckTitle, section: ctx.section, image: hasImg ? {} : null, credit: hasImg ? credit : "", preview: ctx.preview});
  return '<div class="slide lay-' + escHtml(s.layout) + '" style="background:#' + plan.bg + '">' + plan.items.map((it) => itemHtml(it, url)).join("") + "</div>";
}
export const SLIDE_CSS = ".slide{container-type:inline-size;aspect-ratio:16/9;position:relative;overflow:hidden;border-radius:4px;box-sizing:border-box;" +
  "font-family:Calibri,Carlito,'Segoe UI',Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
  ".slide .sx{position:absolute;box-sizing:border-box}.slide .st{display:flex;flex-direction:column;overflow:hidden}" +
  ".slide .sp{line-height:1.2;position:relative;overflow-wrap:anywhere;white-space:normal}.slide .sb{position:absolute;top:0.1em;font-size:0.62em;line-height:1.9}" +
  ".slide .si{display:flex;align-items:center;justify-content:center}.slide .si img{max-width:100%;max-height:100%;object-fit:contain;display:block}";

export function deckHtml(deck, urls, withNotes) {
  const credits = {};
  for (const p of deck.pictures || []) credits[p.id] = creditText(p.credit);
  const pages = deck.slides.map((s, i) => '<section class="pg">' + slideHtml(s, s.image ? urls[s.image] : "", i + 1, credits[s.image], slideContext(deck, i)) +
    (withNotes && s.notes ? '<div class="notes"><b>Speaker notes:</b> ' + escHtml(s.notes) + "</div>" : "") + "</section>").join("");
  return "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + escHtml(deck.title || "Presentation") + "</title><style>" +
    "@page{size:" + (withNotes ? "A4 portrait;margin:1.5cm" : "297mm 167mm;margin:0") + "}body{margin:0;font-family:Calibri,Carlito,Arial,sans-serif}" +
    ".pg{break-after:page;" + (withNotes ? "padding:0" : "width:297mm;height:167mm") + "}.pg:last-child{break-after:auto}" +
    (withNotes ? ".slide{border:1px solid #ccc}.notes{font-size:11pt;margin:10pt 0 0;white-space:pre-wrap}" : ".slide{width:297mm;height:167mm;border-radius:0}") +
    SLIDE_CSS + "</style></head><body>" + pages + "</body></html>";
}

// ======================================================== browser only ===
const DB_NAME = "learning-engine-media", STORE = "images";
let dbPromise = null;
function db() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("This browser can't store pictures. Try Chrome, outside a private window.")); return; }
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, {keyPath: "id"});
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error("This browser won't let the app store pictures (a private window can do this)."));
  }).catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode), st = tx.objectStore(STORE);
    let result;
    Promise.resolve(fn(st)).then((r) => { result = r; });
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(new Error(tx.error && tx.error.name === "QuotaExceededError"
      ? "This browser's storage is full. Delete some pictures, or download a backup and remove old assignments."
      : "Couldn't save the picture in this browser."));
  });
}
const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export const mediaStore = {
  put: (rec) => run("readwrite", (st) => { st.put(rec); }),
  get: (id) => run("readonly", (st) => req(st.get(id))),
  remove: (ids) => run("readwrite", (st) => { for (const id of ids) st.delete(id); }),
  all: () => run("readonly", (st) => req(st.getAll())),
  ids: () => run("readonly", (st) => req(st.getAllKeys())),
};

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}
// Shrinks big pictures and turns every format into PNG or JPEG, so Word and
// PowerPoint can open them. Small PNG/JPEG files are kept exactly as they are.
export async function prepareImage(file) {
  if (!file || !/^image\//.test(file.type || "")) throw new Error((file && file.name ? file.name + " isn't" : "That isn't") + " a picture.");
  if (file.size > MAX_INPUT_BYTES) throw new Error((file.name || "That picture") + " is over 25 MB. Make it smaller first.");
  let bmp;
  try { bmp = await createImageBitmap(file); } catch (e) {
    throw new Error("This browser can't open " + (file.name || "that picture") + (/heic|heif/i.test(file.type) ? " (an iPhone HEIC photo). Export it as JPEG first." : ". Try a PNG or JPEG."));
  }
  const w = bmp.width, h = bmp.height, s = Math.min(1, MAX_SIDE / Math.max(w, h));
  const isPng = file.type === "image/png", isJpeg = file.type === "image/jpeg";
  if (s === 1 && (isPng || isJpeg) && file.size <= KEEP_ORIGINAL_BYTES) {
    bmp.close && bmp.close();
    return {blob: file, type: isPng ? "png" : "jpeg", w, h};
  }
  const cw = Math.round(w * s), ch = Math.round(h * s);
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0, cw, ch);
  bmp.close && bmp.close();
  if (!isJpeg) {  // screenshots stay sharp as PNG if that isn't huge
    const png = await canvasBlob(canvas, "image/png");
    if (png && png.size <= KEEP_ORIGINAL_BYTES * 1.5) return {blob: png, type: "png", w: cw, h: ch};
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
  }
  const jpg = await canvasBlob(canvas, "image/jpeg", 0.86);
  if (!jpg) throw new Error("Couldn't shrink that picture.");
  return {blob: jpg, type: "jpeg", w: cw, h: ch};
}

export async function blobBytes(blob) { return new Uint8Array(await blob.arrayBuffer()); }
export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
}
const DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
export function dataUrlToBlob(u) {
  const m = DATA_URL.exec(String(u || ""));
  if (!m) return null;
  const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], {type: "image/" + m[1]});
}
// Pictures for the backup file: {id: {type, w, h, data: "data:image/...;base64,..."}}
export async function mediaForBackup(assignments, decks) {
  const want = usedImageIds(assignments, decks);
  const out = {};
  if (!want.size) return out;
  for (const rec of await mediaStore.all()) {
    if (want.has(rec.id) && rec.blob) out[rec.id] = {type: rec.type, w: rec.w, h: rec.h, data: await blobToDataUrl(rec.blob)};
  }
  return out;
}
export async function restoreMedia(media) {
  let n = 0;
  for (const [id, m] of Object.entries(media && typeof media === "object" ? media : {})) {
    if (!/^img[a-z0-9]{4,20}$/.test(id) || !m || typeof m !== "object") continue;
    const blob = dataUrlToBlob(m.data);
    if (!blob) continue;
    await mediaStore.put({id, blob, type: blob.type === "image/jpeg" ? "jpeg" : "png", w: Number(m.w) || 0, h: Number(m.h) || 0, size: blob.size, added_at: nowIso()});
    n++;
  }
  return n;
}
// Removes pictures no assignment uses any more (older than an hour, so a picture
// another tab is adding right now is left alone).
export async function cleanUpMedia(assignments, decks) {
  const used = usedImageIds(assignments, decks);
  const old = new Date(Date.now() - 3600e3).toISOString();
  const gone = (await mediaStore.all()).filter((r) => !used.has(r.id) && String(r.added_at || "") < old).map((r) => r.id);
  if (gone.length) await mediaStore.remove(gone);
  return gone.length;
}

const STR = {type: "string"}, STRS = {type: "array", items: STR};
export const SLIDES_SCHEMA = {type: "object", properties: {theme: {type: "string", enum: Object.keys(D.THEMES)}, slides: {type: "array", minItems: 1, maxItems: MAX_SLIDES, items: {
  type: "object", properties: {layout: {type: "string", enum: ["title", "section", "bullets", "two_column", "diagram", "stats", "quote", "picture", "closing"]}, title: STR, subtitle: STR,
    bullets: STRS, left_heading: STR, left: STRS, right_heading: STR, right: STRS,
    diagram: {type: "object", properties: {type: {type: "string", enum: D.DIAGRAMS.map((d) => d.id)}, items: {type: "array", items: {type: "object", properties: {label: STR, detail: STR}, required: ["label"]}}}},
    stats: {type: "array", items: {type: "object", properties: {value: STR, label: STR}, required: ["value"]}},
    quote: STR, attribution: STR, caption: STR, notes: STR, figure: {type: "integer"}, image_query: STR}, required: ["layout", "title"]}}}, required: ["slides"]};

// --------------------------------------------------------- picture search ---
// Picture libraries the browser is allowed to search directly (they send CORS
// headers and need no account): Openverse and Wikimedia Commons. Pixabay works
// too with your own free key. Google Images and Pinterest don't allow other
// websites to search them (and Pinterest has no public search API), so for those
// (and a few more) you get a link that opens the search in a new tab.
const enc = encodeURIComponent;
const stripTags = (h) => String(h || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const httpsUrl = (u) => (/^https:\/\//.test(String(u || "")) ? String(u) : "");

export const PICTURE_SOURCES = [
  {id: "openverse", name: "Openverse", needsKey: false},
  {id: "commons", name: "Wikimedia Commons", needsKey: false},
  {id: "pixabay", name: "Pixabay", needsKey: true},
];
export function pictureSearchUrl(source, q, key) {
  q = clean(q, 100);
  if (source === "openverse") return "https://api.openverse.org/v1/images/?q=" + enc(q) + "&page_size=16&mature=false";
  if (source === "commons") return "https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=16" +
    "&gsrsearch=" + enc(q + " filetype:bitmap") + "&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1280&iiextmetadatafilter=Artist|LicenseShortName|ObjectName";
  if (source === "pixabay") return "https://pixabay.com/api/?key=" + enc(key || "") + "&q=" + enc(q) + "&image_type=photo&safesearch=true&per_page=16";
  throw new Error("Unknown picture source.");
}
function openverseLicense(l, v) {
  l = String(l || "").toLowerCase();
  if (!l) return "";
  if (l === "cc0") return "CC0";
  if (l === "pdm") return "Public domain";
  return "CC " + l.toUpperCase() + (v ? " " + v : "");
}
export function parsePictureResults(source, data) {
  const out = [];
  if (source === "openverse") {
    for (const r of (data && data.results) || []) {
      const thumb = httpsUrl(r.thumbnail), full = httpsUrl(r.url);
      if (!thumb && !full) continue;
      out.push({id: "ov-" + r.id, thumb: thumb || full, full: full || thumb, fallback: thumb, w: Number(r.width) || 0, h: Number(r.height) || 0,
        credit: cleanCredit({title: r.title, author: r.creator, license: openverseLicense(r.license, r.license_version), source: "Openverse" + (r.source ? " / " + r.source : ""), url: r.foreign_landing_url || ""})});
    }
  } else if (source === "commons") {
    const pages = Object.values((data && data.query && data.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const p of pages) {
      const ii = (p.imageinfo || [])[0];
      if (!ii || !/^image\/(jpeg|png|gif|webp)$/.test(ii.mime || "")) continue;
      const m = ii.extmetadata || {}, thumb = httpsUrl(ii.thumburl), full = thumb || httpsUrl(ii.url);
      if (!full) continue;
      out.push({id: "wc-" + p.pageid, thumb: full, full, fallback: httpsUrl(ii.url), w: Number(ii.thumbwidth || ii.width) || 0, h: Number(ii.thumbheight || ii.height) || 0,
        credit: cleanCredit({title: stripTags((m.ObjectName || {}).value) || String(p.title || "").replace(/^File:/, "").replace(/\.\w+$/, ""),
          author: stripTags((m.Artist || {}).value), license: stripTags((m.LicenseShortName || {}).value), source: "Wikimedia Commons", url: ii.descriptionurl || ""})});
    }
  } else if (source === "pixabay") {
    for (const h of (data && data.hits) || []) {
      const full = httpsUrl(h.largeImageURL) || httpsUrl(h.webformatURL);
      if (!full) continue;
      out.push({id: "px-" + h.id, thumb: httpsUrl(h.previewURL) || full, full, fallback: httpsUrl(h.webformatURL), w: Number(h.imageWidth) || 0, h: Number(h.imageHeight) || 0,
        credit: cleanCredit({title: h.tags, author: h.user, license: "Pixabay licence", source: "Pixabay", url: h.pageURL || ""})});
    }
  }
  return out;
}
export async function searchPictures(source, q, key, fetchFn) {
  fetchFn = fetchFn || ((...a) => fetch(...a));
  if (!clean(q, 100)) throw new Error("Type what you're looking for first.");
  if (source === "pixabay" && !key) throw new Error("Pixabay needs your free key. Add it in Settings, or use Openverse or Wikimedia Commons, which need none.");
  const name = (PICTURE_SOURCES.find((s) => s.id === source) || {}).name || source;
  let r;
  try { r = await fetchFn(pictureSearchUrl(source, q, key)); } catch (e) { throw new Error("Couldn't reach " + name + ". Check your internet connection."); }
  if (!r.ok) throw new Error(r.status === 429 ? name + " says too many searches. Wait a minute, or try another source." :
    source === "pixabay" && (r.status === 400 || r.status === 401 || r.status === 403) ? "Pixabay didn't accept your key. Check it in Settings." : name + " search didn't work (error " + r.status + ").");
  let data;
  try { data = await r.json(); } catch (e) { throw new Error(name + " sent back something unexpected."); }
  return parsePictureResults(source, data);
}
// Opens the search on sites that can't be searched from inside the app.
export const ELSEWHERE = [
  {name: "Google Images", url: (q) => "https://www.google.com/search?tbm=isch&q=" + enc(q)},
  {name: "Google Images (free to reuse)", url: (q) => "https://www.google.com/search?tbm=isch&tbs=sur:cl&q=" + enc(q)},
  {name: "Pinterest", url: (q) => "https://www.pinterest.com/search/pins/?q=" + enc(q)},
  {name: "Bing Images", url: (q) => "https://www.bing.com/images/search?q=" + enc(q)},
  {name: "DuckDuckGo", url: (q) => "https://duckduckgo.com/?ia=images&iax=images&q=" + enc(q)},
  {name: "Unsplash", url: (q) => "https://unsplash.com/s/photos/" + enc(q.trim().replace(/\s+/g, "-"))},
  {name: "Pexels", url: (q) => "https://www.pexels.com/search/" + enc(q) + "/"},
  {name: "Flickr (Creative Commons)", url: (q) => "https://www.flickr.com/search/?license=2%2C3%2C4%2C5%2C6%2C9&text=" + enc(q)},
  {name: "Wikimedia Commons", url: (q) => "https://commons.wikimedia.org/w/index.php?title=Special:MediaSearch&type=image&search=" + enc(q)},
  {name: "Openverse", url: (q) => "https://openverse.org/search/image?q=" + enc(q)},
];
export function loadPixabayKey(store) { return String((store.get("pixabay", {}) || {}).apiKey || ""); }
export function savePixabayKey(store, k) { k = String(k || "").trim(); if (k) store.set("pixabay", {apiKey: k}); else store.remove("pixabay"); }
// Downloads a search result into this browser, ready to put on a slide.
export async function downloadPicture(result, fetchFn) {
  fetchFn = fetchFn || ((...a) => fetch(...a));
  for (const u of [result.full, result.fallback, result.thumb].filter((x, i, l) => x && l.indexOf(x) === i)) {
    try {
      const r = await fetchFn(u, {mode: "cors", credentials: "omit", referrerPolicy: "no-referrer"});
      if (!r.ok) continue;
      const blob = await r.blob();
      if (!/^image\//.test(blob.type)) continue;
      return await prepareImage(new File([blob], "picture", {type: blob.type}));
    } catch (e) { /* try the next size */ }
  }
  throw new Error("That picture's website wouldn't let the app download it. Pick another, or save it and add it with Upload.");
}

// A lesson (or several) as plain text for making teaching slides.
export function lessonSource(a, names) {
  const out = [];
  for (const name of names) {
    const msgs = (a.lessons || {})[name] || [];
    if (!msgs.length) continue;
    out.push("## " + name);
    for (const m of msgs) {
      if (m.role === "user") out.push("Student asked: " + m.content);
      else if (m.steps) {
        m.steps.forEach((st) => out.push(st.teach, "Check question: " + st.question + " Answer: " + (st.choices || [])[st.answer_index] + ". " + (st.explanation || "")));
        if (m.recap) out.push("Recap: " + m.recap);
      } else out.push(m.content);
    }
    out.push("");
  }
  return out.join("\n\n");
}
export function lessonNames(a) {
  const names = (a.concepts || []).map((c) => c.name).filter((n) => ((a.lessons || {})[n] || []).length);
  for (const n of Object.keys(a.lessons || {})) if (!names.includes(n) && (a.lessons[n] || []).length) names.push(n);
  return names;
}
