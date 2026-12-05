// The slide editor, shared by an assignment's presentation (in the writing coach)
// and by teaching slides (the Slides tab). Each place passes a "host" that says
// where its deck is saved and which "Make slides" buttons it has, so the two
// kinds of deck use the same editor but are stored apart and never mix.

import * as M from "./media.js";
import * as O from "./office.js";
import * as D from "./slide-design.js";

const URLS = new Map();  // picture id -> object URL
export async function pictureUrl(id) {
  if (!id) return "";
  if (URLS.has(id)) return URLS.get(id);
  let rec = null;
  try { rec = await M.mediaStore.get(id); } catch (e) { /* storage blocked */ }
  const u = rec && rec.blob ? URL.createObjectURL(rec.blob) : "";
  if (u) URLS.set(id, u);
  return u;
}
export async function pictureUrls(ids) { const out = {}; for (const id of ids) out[id] = await pictureUrl(id); return out; }
export function forgetPicture(id) { if (URLS.has(id)) { URL.revokeObjectURL(URLS.get(id)); URLS.delete(id); } }
export async function pictureData(id) {
  const rec = await M.mediaStore.get(id).catch(() => null);
  return rec && rec.blob ? {type: rec.type, data: await M.blobBytes(rec.blob), w: rec.w, h: rec.h} : null;
}
// Prints a page in a hidden frame, so the browser's Print dialog (with Save as PDF) opens on just that.
export function printPage(html) {
  const f = document.createElement("iframe");
  f.className = "print-frame";
  f.srcdoc = html;
  f.onload = async () => {
    const imgs = Array.from(f.contentDocument.images);
    await Promise.all(imgs.map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }))));
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 60000);
  };
  document.body.appendChild(f);
}
// Stores a picture (a File, or prepared {blob,type,w,h}) and returns its list entry.
export async function storePicture(fileOrPrepared, extra) {
  const p = fileOrPrepared instanceof Blob ? await M.prepareImage(fileOrPrepared) : fileOrPrepared;
  const id = M.newImageId(), at = new Date().toISOString();
  await M.mediaStore.put({id, blob: p.blob, type: p.type, w: p.w, h: p.h, size: p.blob.size, added_at: at});
  return Object.assign({id, caption: "", w: p.w, h: p.h, type: p.type, added_at: at}, extra || {});
}
let persistAsked = false;
export function askPersist() { if (!persistAsked && navigator.storage && navigator.storage.persist) { persistAsked = true; navigator.storage.persist().catch(() => {}); } }

// ----------------------------------------------------------- presenting ---
let SHOW = null;
const $ = (id) => document.getElementById(id);
function drawShow() {
  const s = SHOW.deck.slides[SHOW.i];
  $("show-stage").innerHTML = M.slideHtml(s, s.image ? SHOW.urls[s.image] : "", SHOW.i + 1, SHOW.credits[s.image], M.slideContext(SHOW.deck, SHOW.i));
  $("show-pos").textContent = (SHOW.i + 1) + " / " + SHOW.deck.slides.length;
  $("show-notes").textContent = s.notes || "(No speaker notes on this slide.)";
}
function stepShow(d) { if (!SHOW) return; SHOW.i = Math.max(0, Math.min(SHOW.deck.slides.length - 1, SHOW.i + d)); drawShow(); }
function endShow() {
  if (!SHOW) return;
  SHOW = null;
  $("show").classList.add("hidden");
  document.body.classList.remove("showing");
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
async function present(deck, from) {
  if (!deck.slides.length) return;
  const credits = {};
  deck.pictures.forEach((p) => { credits[p.id] = M.creditText(p.credit); });
  SHOW = {deck, credits, i: Math.max(0, Math.min(from || 0, deck.slides.length - 1)), urls: await pictureUrls(deck.slides.map((s) => s.image).filter(Boolean))};
  $("show").classList.remove("hidden");
  document.body.classList.add("showing");
  if ($("show").requestFullscreen) $("show").requestFullscreen().catch(() => {});
  drawShow();
}
let showWired = false;
function wireShow() {
  if (showWired) return;
  showWired = true;
  $("show-stage").onclick = () => stepShow(1);
  $("show-next").onclick = () => stepShow(1);
  $("show-prev").onclick = () => stepShow(-1);
  $("show-exit").onclick = endShow;
  $("show-toggle-notes").onclick = () => $("show-notes").classList.toggle("hidden");
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && SHOW) endShow(); });
  document.addEventListener("keydown", (e) => {
    if (!SHOW) return;
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); stepShow(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); stepShow(-1); }
    else if (e.key === "Home") { SHOW.i = 0; drawShow(); }
    else if (e.key === "End") { SHOW.i = SHOW.deck.slides.length - 1; drawShow(); }
    else if (e.key === "Escape") endShow();
    else if (e.key === "n" || e.key === "N") $("show-notes").classList.toggle("hidden");
  });
  document.head.insertAdjacentHTML("beforeend", "<style>" + M.SLIDE_CSS + "</style>");
}

// Fills in pictures for slides that have a search idea from the AI, from the
// libraries that need no key. Returns how many slides got one.
export async function autoPictures(deck, onStep, fetchFn) {
  let added = 0, n = 0;
  const want = deck.slides.filter((s) => D.takesImage(s.layout) && s.image_query && !s.image);
  const used = new Set();
  for (const s of want) {
    onStep && onStep(++n, want.length);
    for (const src of ["openverse", "commons"]) {
      let results = [];
      try { results = await M.searchPictures(src, s.image_query, "", fetchFn); } catch (e) { continue; }
      results = results.filter((r) => !used.has(r.id));
      results.sort((a, b) => (b.w >= b.h * 0.9 ? 1 : 0) - (a.w >= a.h * 0.9 ? 1 : 0));
      let done = false;
      for (const r of results.slice(0, 3)) {
        try {
          const pic = await storePicture(await M.downloadPicture(r, fetchFn), {caption: s.image_query, credit: r.credit});
          deck.pictures.push(pic); s.image = pic.id; used.add(r.id); added++; done = true;
          break;
        } catch (e) { /* try the next result */ }
      }
      if (done) break;
    }
  }
  return added;
}

// ------------------------------------------------------------ the editor ---
export function deckEditor(root, h) {
  wireShow();
  const esc = h.esc;
  let host = null, deck = null, timer = null, openSearch = -1;
  const q = (sel) => root.querySelector(sel);

  function figures() { return host && host.figures ? host.figures() : []; }
  function credits() { const c = {}; deck.pictures.forEach((p) => { c[p.id] = M.creditText(p.credit); }); return c; }
  function knownIds() { return new Set(figures().map((f) => f.id).concat(deck.pictures.map((p) => p.id))); }
  function pictureOptions(sel) {
    const figs = figures(), own = deck.pictures;
    return '<option value="">No picture</option>' +
      (figs.length ? '<optgroup label="My figures">' + figs.map((f, i) => '<option value="' + esc(f.id) + '"' + (f.id === sel ? " selected" : "") + ">Figure " + (i + 1) +
        (f.caption ? ": " + esc(f.caption.slice(0, 50)) : "") + "</option>").join("") + "</optgroup>" : "") +
      (own.length ? '<optgroup label="Pictures on these slides">' + own.map((p, i) => '<option value="' + esc(p.id) + '"' + (p.id === sel ? " selected" : "") + ">" +
        esc((p.caption || (p.credit && p.credit.title) || "Picture " + (i + 1)).slice(0, 60)) + "</option>").join("") + "</optgroup>" : "");
  }

  function save() {
    clearTimeout(timer); timer = null;
    if (!host || !deck) return;
    try {
      deck.updated_at = new Date().toISOString();
      host.save(JSON.parse(JSON.stringify(deck)));
      q(".dk-saved").textContent = "saved " + new Date().toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    } catch (e) { q(".dk-saved").textContent = e.message; }
  }
  function saveSoon() { q(".dk-saved").textContent = "saving..."; clearTimeout(timer); timer = setTimeout(save, 700); }
  function flush() { if (timer !== null) save(); }
  window.addEventListener("pagehide", flush);

  function open(newHost) {
    flush();
    host = newHost; openSearch = -1;
    deck = M.cleanDeck(host.load()) || {title: "", slides: [], pictures: [], made_at: "", updated_at: ""};
    const gens = (host.generators || []).map((g, i) => '<button class="btn' + (g.primary ? "" : " secondary") + '" data-gen="' + i + '">' + esc(g.label) + "</button>").join("");
    root.innerHTML = (host.intro || "") +
      '<div class="row"><div><label>Title <span class="saved-at dk-saved"></span></label><input class="dk-title" maxlength="160" placeholder="' + esc(host.defaultTitle ? host.defaultTitle() : "My slides") + '"></div>' +
      '<div style="flex:0 0 190px"><label>Design</label><select class="dk-theme">' + Object.entries(D.THEMES).map(([k, t]) => '<option value="' + k + '">' + esc(t.name) + "</option>").join("") + "</select></div>" +
      (host.generators && host.generators.length ? '<div style="flex:0 0 150px"><label>Slides</label><select class="dk-n"><option value="">Let the AI decide</option><option>5</option><option>6</option><option>8</option><option>10</option><option>12</option><option>15</option></select></div>' : "") + "</div>" +
      (host.extraControls || "") +
      '<div class="btns">' + gens + '<button class="btn secondary" data-tool="add">Add a slide</button></div>' +
      '<div class="dk-msg"></div><div class="deck dk-slides"></div>' +
      '<div class="btns dk-tools"><button class="btn" data-tool="present">▶ Present</button>' +
      '<button class="btn secondary" data-tool="pptx">Download PowerPoint</button>' +
      '<button class="btn secondary" data-tool="pdf">Print or save as PDF</button>' +
      '<button class="btn secondary" data-tool="handout">Print with speaker notes</button>' +
      (host.feedback ? '<button class="btn secondary" data-tool="feedback">Get feedback on my slides</button>' : "") +
      '<button class="btn secondary listen" data-tool="listen">▶ Listen to the speaker notes</button>' +
      '<button class="btn secondary" data-tool="clear">Delete all slides</button></div>' +
      '<div class="dk-out out" style="margin-top:16px"></div>';
    q(".dk-title").value = deck.title;
    q(".dk-theme").value = deck.theme || D.DEFAULT_THEME;
    q(".dk-saved").textContent = deck.slides.length ? "saved" : "";
    render();
  }
  async function render() {
    if (!deck) return;
    const mine = host, have = knownIds();
    deck.slides.forEach((s) => { if (s.image && !have.has(s.image)) s.image = ""; });
    const urls = await pictureUrls(deck.slides.map((s) => s.image).filter(Boolean)), cr = credits();
    if (host !== mine) return;
    const n = deck.slides.length;
    q(".dk-tools").classList.toggle("hidden", !n);
    q(".dk-slides").innerHTML = deck.slides.map((s, i) => '<div class="dslide" data-i="' + i + '">' +
      '<div class="dslide-prev" title="Present from this slide" data-act="present">' + M.slideHtml(s, s.image ? urls[s.image] : "", i + 1, cr[s.image], M.slideContext(deck, i, {preview: true})) + "</div>" +
      '<div class="dslide-edit">' + fieldsHtml(s, i, cr) +
      '<label>Speaker notes</label><textarea data-f="notes" rows="3" placeholder="What you\'ll say on this slide">' + esc(s.notes) + "</textarea>" +
      '<div class="fig-ctl"><button data-act="up"' + (i ? "" : " disabled") + '>↑ Move up</button><button data-act="down"' + (i < n - 1 ? "" : " disabled") + ">↓ Move down</button>" +
      '<button data-act="add">+ Slide after</button><button data-act="dup">Duplicate</button><button data-act="del">Delete</button></div></div></div>').join("") +
      (n ? "" : '<p class="muted">No slides yet.</p>');
  }
  // The boxes a slide's layout needs.
  function fieldsHtml(s, i, cr) {
    const L = s.layout, input = (f, label, v, ph) => "<label>" + label + '</label><input data-f="' + f + '" maxlength="300" value="' + esc(v) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + ">";
    const area = (f, label, v, rows, ph) => "<label>" + label + '</label><textarea data-f="' + f + '" rows="' + rows + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + ">" + esc(v) + "</textarea>";
    let h = '<div class="row"><div>' + input("title", L === "quote" ? "Slide " + (i + 1) + ": quote or key definition" : "Slide " + (i + 1) + " title", s.title) + "</div>" +
      '<div style="flex:0 0 170px"><label>Layout</label><select data-f="layout">' + D.LAYOUTS.map((l) => '<option value="' + l.id + '"' + (l.id === L ? " selected" : "") + ">" + esc(l.name) + "</option>").join("") + "</select></div></div>";
    if (L === "title" || L === "section" || L === "closing") h += area("subtitle", "Subtitle", s.subtitle, 2);
    else if (L === "quote") h += input("subtitle", "Who said it (or where it's from)", s.subtitle);
    else if (L === "picture") h += input("subtitle", "Caption", s.subtitle, "One line under the picture");
    if (L === "content") h += area("bullets", "Points (one per line; start a line with two spaces for a sub-point, use **word** for bold)", s.bullets.join("\n"), 5);
    if (L === "two_column") h += '<div class="row"><div>' + input("heading", "Left heading", s.heading) + area("bullets", "Left points", s.bullets.join("\n"), 4) + "</div>" +
      "<div>" + input("heading2", "Right heading", s.heading2) + area("bullets2", "Right points", s.bullets2.join("\n"), 4) + "</div></div>";
    if (L === "stats") h += area("stats", "Numbers (up to 4, one per line: number | what it means)", M.pairsText(s.stats, "value", "label"), 4, "20 Hz | lowest pitch we can hear");
    if (L === "diagram") h += '<label>Diagram</label><select data-f="dtype">' + D.DIAGRAMS.map((d) => '<option value="' + d.id + '"' + (d.id === s.diagram.type ? " selected" : "") + ">" + esc(d.name) + "</option>").join("") + "</select>" +
      area("ditems", "Steps or parts (one per line: name | short detail" + (s.diagram.type === "hierarchy" ? "; the first line is the whole, the rest are its parts" : "") + ")", M.pairsText(s.diagram.items, "label", "detail"), 5, "Microphone | turns sound into a signal");
    if (D.takesImage(L)) h += '<label>Picture</label><div class="row pic-row"><div><select data-f="image">' + pictureOptions(s.image) + "</select></div></div>" +
      '<div class="btns pic-btns"><button class="btn secondary" data-act="find">Find a picture</button>' +
      '<button class="btn secondary" data-act="google">Google Images ↗</button><button class="btn secondary" data-act="pinterest">Pinterest ↗</button>' +
      '<label class="btn secondary">Upload my own<input type="file" accept="image/*" data-act="upload" hidden></label></div>' +
      '<p class="muted pic-tip">Found one on Google Images or Pinterest? Right-click it, choose <b>Copy image</b>, then click this slide and press Ctrl+V (⌘V on a Mac). You can also drag a picture file onto the slide.</p>' +
      (s.image && cr[s.image] ? '<p class="muted credit">' + esc(cr[s.image]) + "</p>" : "") +
      (openSearch === i ? searchPanel(s) : "");
    return h;
  }
  function openElsewhere(name, s, card) {
    const box = card && card.querySelector(".ps-q"), query = (box && box.value.trim()) || s.image_query || s.title || deck.title;
    const site = M.ELSEWHERE.find((x) => x.name === name);
    if (site) window.open(site.url(query), "_blank", "noopener,noreferrer");
  }
  function searchPanel(s) {
    const key = h.pixabayKey ? h.pixabayKey() : "", query = s.image_query || s.title;
    return '<div class="pic-search"><div class="row"><div><input class="ps-q" value="' + esc(query) + '" placeholder="What should the picture show?"></div>' +
      '<div style="flex:0 0 170px"><select class="ps-src">' + M.PICTURE_SOURCES.filter((p) => !p.needsKey || key).map((p) => '<option value="' + p.id + '">' + esc(p.name) + "</option>").join("") + "</select></div>" +
      '<div style="flex:0 0 auto"><button class="btn" data-act="search">Search</button></div></div>' +
      '<div class="ps-results"></div>' +
      '<p class="muted ps-else">Search elsewhere (opens a new tab): ' + M.ELSEWHERE.map((e, k) => '<a href="#" data-else="' + k + '">' + esc(e.name) + "</a>").join(" · ") +
      '<br>Found one there? Right-click it and choose <b>Copy image</b>, then click this slide and press Ctrl+V (⌘V on a Mac). Or save it and use <b>Upload my own</b>. ' +
      "Check you're allowed to use it, and say where it's from.</p>" +
      (key ? "" : '<p class="muted">Add a free Pixabay key in Settings to search Pixabay here too.</p>') + "</div>";
  }
  async function refreshPreview(i) {
    const box = root.querySelector('.dslide[data-i="' + i + '"] .dslide-prev'), s = deck.slides[i];
    if (box) box.innerHTML = M.slideHtml(s, s.image ? await pictureUrl(s.image) : "", i + 1, credits()[s.image], M.slideContext(deck, i, {preview: true}));
  }
  async function addOwnPicture(i, files) {
    files = Array.from(files || []).filter((f) => /^image\//.test(f.type));
    if (!files.length) return;
    askPersist();
    try {
      const pic = await storePicture(files[0], {caption: deck.slides[i].title});
      deck.pictures.push(pic); deck.slides[i].image = pic.id;
      if (!D.takesImage(deck.slides[i].layout)) deck.slides[i].layout = "content";
      save(); render();
    } catch (e) { h.note(q(".dk-msg"), "bad", e.message); }
  }
  async function runSearch(card) {
    const resEl = card.querySelector(".ps-results"), src = card.querySelector(".ps-src").value, text = card.querySelector(".ps-q").value;
    resEl.innerHTML = '<p class="thinking"></p>';
    try {
      const results = await M.searchPictures(src, text, h.pixabayKey ? h.pixabayKey() : "");
      card._results = results;
      resEl.innerHTML = results.length ? results.map((r, k) => '<button class="ps-hit" data-hit="' + k + '" title="' + esc(M.creditText(r.credit)) + '"><img src="' + esc(r.thumb) +
        '" alt="' + esc((r.credit && r.credit.title) || "") + '" loading="lazy" referrerpolicy="no-referrer"></button>').join("") : '<p class="muted">Nothing found. Try simpler words, or another source.</p>';
    } catch (e) { h.note(resEl, "bad", e.message); }
  }

  root.addEventListener("input", (e) => {
    if (!deck) return;
    if (e.target.classList.contains("dk-title")) { deck.title = e.target.value.slice(0, 160); saveSoon(); return; }
    if (e.target.classList.contains("dk-theme")) { deck.theme = D.themeId(e.target.value); save(); render(); return; }
    const f = e.target.dataset.f, card = e.target.closest(".dslide");
    if (!f || !card) return;
    const i = Number(card.dataset.i), s = deck.slides[i];
    if (f === "bullets" || f === "bullets2") s[f] = M.cleanBullets(e.target.value);
    else if (f === "layout") { deck.slides[i] = Object.assign(M.blankSlide(Object.assign({}, s, {layout: e.target.value, subtitle: s.subtitle})), {id: s.id}); if (!D.takesImage(deck.slides[i].layout)) deck.slides[i].image = s.image; save(); render(); return; }
    else if (f === "image") { s.image = e.target.value; save(); render(); return; }
    else if (f === "dtype") { s.diagram.type = D.diagramId(e.target.value); save(); render(); return; }
    else if (f === "ditems") s.diagram.items = M.parsePairs(e.target.value, "label", "detail").map((x) => ({label: x.label.slice(0, 60), detail: x.detail.slice(0, 120)})).slice(0, 7);
    else if (f === "stats") s.stats = M.parsePairs(e.target.value, "value", "label").map((x) => ({value: x.value.slice(0, 24), label: x.label.slice(0, 120)})).slice(0, 4);
    else s[f] = e.target.value;
    refreshPreview(i);
    saveSoon();
  });
  root.addEventListener("change", (e) => {
    if (e.target.dataset.act === "upload") { const card = e.target.closest(".dslide"); const files = Array.from(e.target.files); e.target.value = ""; addOwnPicture(Number(card.dataset.i), files); }
  });
  root.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.classList.contains("ps-q")) { e.preventDefault(); runSearch(e.target.closest(".dslide")); } });
  // Paste a picture while working on a slide to put it on that slide.
  // Drop a picture file on a slide to put it on that slide.
  root.addEventListener("dragover", (e) => { const card = e.target.closest && e.target.closest(".dslide"); if (card && deck) { e.preventDefault(); card.classList.add("drop-on"); } });
  root.addEventListener("dragleave", (e) => { const card = e.target.closest && e.target.closest(".dslide"); if (card && !card.contains(e.relatedTarget)) card.classList.remove("drop-on"); });
  root.addEventListener("drop", (e) => {
    const card = e.target.closest && e.target.closest(".dslide");
    if (!card || !deck) return;
    e.preventDefault();
    card.classList.remove("drop-on");
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => /^image\//.test(f.type));
    if (files.length) addOwnPicture(Number(card.dataset.i), files);
    else h.note(q(".dk-msg"), "warn", "That picture came from a website, which doesn't let the app take it directly. Right-click it, choose Copy image, then click the slide and press Ctrl+V (⌘V on a Mac).");
  });
  root.addEventListener("paste", (e) => {
    const card = e.target.closest && e.target.closest(".dslide");
    if (!card || !deck) return;
    const files = Array.from((e.clipboardData && e.clipboardData.items) || []).filter((it) => it.kind === "file" && /^image\//.test(it.type)).map((it) => it.getAsFile()).filter(Boolean);
    if (!files.length || (e.clipboardData.getData("text/plain") || "").trim()) return;
    e.preventDefault();
    addOwnPicture(Number(card.dataset.i), files);
  });
  root.addEventListener("click", h.safe(async (e) => {
    if (!deck) return;
    const el = e.target.closest("[data-gen],[data-tool],[data-act],[data-else],[data-hit]");
    if (!el || !root.contains(el)) return;
    const card = el.closest(".dslide"), i = card ? Number(card.dataset.i) : -1, sl = deck.slides;
    if (el.dataset.else !== undefined) {
      e.preventDefault();
      const query = card.querySelector(".ps-q").value.trim() || sl[i].title;
      window.open(M.ELSEWHERE[Number(el.dataset.else)].url(query), "_blank", "noopener,noreferrer");
      return;
    }
    if (el.dataset.hit !== undefined) {
      const r = (card._results || [])[Number(el.dataset.hit)];
      if (!r) return;
      el.disabled = true; el.classList.add("busy");
      try {
        askPersist();
        const pic = await storePicture(await M.downloadPicture(r), {caption: card.querySelector(".ps-q").value.trim(), credit: r.credit});
        deck.pictures.push(pic); sl[i].image = pic.id; openSearch = -1;
        save(); render();
      } catch (err) { el.disabled = false; el.classList.remove("busy"); h.note(card.querySelector(".ps-results"), "bad", err.message); }
      return;
    }
    if (el.dataset.gen !== undefined) { await generate(el, host.generators[Number(el.dataset.gen)]); return; }
    const tool = el.dataset.tool;
    if (tool) {
      flush();
      if (tool === "add") {
        if (sl.length >= M.MAX_SLIDES) { h.note(q(".dk-msg"), "warn", "Slides are limited to " + M.MAX_SLIDES + "."); return; }
        sl.push(sl.length ? M.blankSlide({title: "New slide"}) : M.blankSlide({layout: "title", title: q(".dk-title").value || (host.defaultTitle ? host.defaultTitle() : ""), bullets: host.subtitle ? [host.subtitle()] : []}));
        save(); await render();
        const cards = root.querySelectorAll(".dslide");
        if (cards.length) cards[cards.length - 1].querySelector("input").focus();
      } else if (tool === "present") present(deck, 0);
      else if (tool === "pptx") {
        const cr = credits(), figs = figures(), slides = [];
        for (const s of sl) {
          const img = s.image && D.takesImage(s.layout) ? await pictureData(s.image) : null;
          if (img) img.caption = ((figs.find((x) => x.id === s.image) || deck.pictures.find((x) => x.id === s.image) || {}).caption) || "";
          slides.push(Object.assign({}, s, {image: img, credit: img ? cr[s.image] || "" : ""}));
        }
        const title = deck.title || (host.defaultTitle ? host.defaultTitle() : "Slides");
        h.download(h.safeName(title) + ".pptx", O.makePptx({title, theme: deck.theme, slides}), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
        h.note(q(".dk-msg"), "good", "Downloaded. It opens in PowerPoint and Keynote. For Google Slides, upload it to Google Drive and open it with Google Slides. Your speaker notes and picture credits are in it. If it ever won't open, use Present to show it here, or PDF to save it.");
      } else if (tool === "pdf" || tool === "handout") {
        printPage(M.deckHtml(deck, await pictureUrls(sl.map((s) => s.image).filter(Boolean)), tool === "handout"));
      } else if (tool === "feedback") {
        if (h.needAI()) return;
        el.disabled = true;
        const text = await h.stream(() => h.llm().stream(host.feedback(deck), {temperature: 0.5, maxTokens: 900}), q(".dk-out"));
        el.disabled = false;
        if (text && host.onFeedback) host.onFeedback(text, deck);
      } else if (tool === "listen") {
        h.speak("Speaker notes: " + (deck.title || ""), sl.map((s, k) => "# Slide " + (k + 1) + ": " + s.title + "\n\n" + (s.notes || s.bullets.join(". "))).join("\n\n"));
      } else if (tool === "clear") {
        if (!confirm("Delete all " + sl.length + " slides?")) return;
        deck.slides = []; deck.pictures = []; save(); render();
      }
      return;
    }
    const act = el.dataset.act;
    if (!card || !act) return;
    if (act === "present") { present(deck, i); return; }
    if (act === "find") { openSearch = openSearch === i ? -1 : i; await render(); const c = root.querySelector('.dslide[data-i="' + i + '"]'); if (c && openSearch === i) { c.querySelector(".ps-q").focus(); runSearch(c); } return; }
    if (act === "search") { runSearch(card); return; }
    if (act === "google") { openElsewhere("Google Images", sl[i], card); return; }
    if (act === "pinterest") { openElsewhere("Pinterest", sl[i], card); return; }
    if (act === "upload") return;
    if (act === "up" && i > 0) [sl[i - 1], sl[i]] = [sl[i], sl[i - 1]];
    else if (act === "down" && i < sl.length - 1) [sl[i + 1], sl[i]] = [sl[i], sl[i + 1]];
    else if (act === "add") sl.splice(i + 1, 0, M.blankSlide({title: "New slide"}));
    else if (act === "dup") sl.splice(i + 1, 0, M.blankSlide(sl[i]));
    else if (act === "del") { if (!confirm("Delete slide " + (i + 1) + "?")) return; sl.splice(i, 1); }
    else return;
    if (sl.length > M.MAX_SLIDES) sl.length = M.MAX_SLIDES;
    openSearch = -1;
    save(); render();
  }));

  async function generate(btn, gen) {
    if (h.needAI()) return;
    flush();
    if (gen.check) { const problem = gen.check(); if (problem) { h.note(q(".dk-msg"), "warn", problem); return; } }
    if (deck.slides.length && !confirm("Replace your " + deck.slides.length + " slides with new ones?")) return;
    const nEl = q(".dk-n");
    btn.disabled = true;
    q(".dk-msg").innerHTML = '<p class="thinking"></p>';
    const mine = host;
    try {
      const made = await h.llm().chatJson(gen.prompt(nEl ? nEl.value : ""), M.SLIDES_SCHEMA, (o) => ({slides: M.validateSlides(o, figures()), theme: M.deckTheme(o)}), {temperature: 0.35, maxTokens: 6000});
      if (host !== mine) return;
      const slides = made.slides;
      deck.slides = slides; deck.pictures = [];
      if (!deck.theme && made.theme) { deck.theme = made.theme; q(".dk-theme").value = made.theme; }
      if (!q(".dk-title").value.trim()) { deck.title = slides[0].layout === "title" ? slides[0].title : (host.defaultTitle ? host.defaultTitle() : ""); q(".dk-title").value = deck.title; }
      deck.made_at = new Date().toISOString();
      save(); await render();
      let msg = "Made " + slides.length + " slides.";
      if (gen.autoPictures && gen.autoPictures()) {
        const msgEl = q(".dk-msg");
        const added = await autoPictures(deck, (k, total) => { msgEl.innerHTML = '<p class="muted">Finding pictures: slide ' + k + " of " + total + "...</p>"; });
        if (host !== mine) return;
        save(); await render();
        msg += added ? " Added " + added + " pictures from free picture libraries (credits are on the slides). Change any with Find a picture." : " No pictures could be found automatically; use Find a picture on any slide.";
      }
      const todo = slides.filter((s) => /^\s*TO ?DO/i.test(s.notes)).length;
      if (todo) msg += " " + todo + (todo === 1 ? " slide has" : " slides have") + " TO DO in the speaker notes: things you still need to write yourself.";
      h.note(q(".dk-msg"), "good", msg + (gen.after || ""));
    } catch (e) { h.note(q(".dk-msg"), "bad", e.message); }
    h.onRetry && h.onRetry(0);
    btn.disabled = false;
  }

  return {
    open, flush,
    refresh() { if (deck) render(); },
    get deck() { return deck; },
    // A figure was deleted: take it off any slide.
    dropPicture(id) { if (!deck) return; let hit = false; deck.slides.forEach((s) => { if (s.image === id) { s.image = ""; hit = true; } }); if (hit) { save(); render(); } },
    run(genIndex) { const b = root.querySelector('[data-gen="' + genIndex + '"]'); if (b) b.click(); },
  };
}
