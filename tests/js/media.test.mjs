// Run with: node --test tests/js/media.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../../app/engine.js";
import * as M from "../../app/media.js";
import * as O from "../../app/office.js";

const img = (id, caption) => ({id, caption: caption || "", w: 800, h: 600, type: "png"});

test("figure markers are found, moved and removed", () => {
  assert.deepEqual([...M.figureRefs("See [Figure 2] and [fig 1] and [Screenshot 3].")], [2, 1, 3]);
  const list = [img("imgaaaa1"), img("imgbbbb2"), img("imgcccc3")];
  const mv = M.moveImage(list, 2, 0);
  assert.deepEqual(mv.images.map((x) => x.id), ["imgcccc3", "imgaaaa1", "imgbbbb2"]);
  assert.equal(M.renumberFigures("A [Figure 1]\n[Figure 3]\nB [Figure 2]", mv.map), "A [Figure 2]\n[Figure 1]\nB [Figure 3]");
  const rm = M.removeImage(list, 0);
  assert.equal(M.renumberFigures("x [Figure 1] y\n[Figure 2]\n[Figure 3]", rm.map), "x y\n[Figure 1]\n[Figure 2]");
});

test("draftBlocks places figures and adds unplaced ones at the end", () => {
  const a = {title: "Mixing", course: "Music Tech", working_draft: "# Intro\nGain staging matters [Figure 2].\n\n[Figure 1]\n- point one\n## Sub",
    images: [img("imgaaaa1", "Mixer"), img("imgbbbb2", "Meters"), img("imgcccc3", "Extra")]};
  const b = M.draftBlocks(a).map((x) => x.kind + (x.n ? x.n : "") + (x.text ? ":" + x.text : ""));
  assert.deepEqual(b, ["title:Mixing", "subtitle:Music Tech", "h1:Intro", "p:Gain staging matters (Figure 2).", "fig2", "fig1", "li:point one", "h2:Sub", "h1:Figures", "fig3"]);
});

test("mediaNeeds spots pictures and presentations in the brief", () => {
  const n = M.mediaNeeds({brief_text: "Write 800 words on mixing. Include annotated screenshots of your EQ settings. You may present this as a PowerPoint presentation instead of an essay."});
  assert.match(n.images.quote, /screenshots/);
  assert.equal(n.presentation.kind, "allowed");
  const r = M.mediaNeeds({brief_text: "Deliver a 10 minute presentation to the class."});
  assert.equal(r.presentation.kind, "required");
  assert.equal(r.images, null);
  const none = M.mediaNeeds({brief_text: "Explain how the stereo image changes with panning. Play the slide guitar part."});
  assert.equal(none.images, null);
  assert.equal(none.presentation, null);
});

test("validateSlides cleans AI slides and links figures", () => {
  const slides = M.validateSlides({slides: [{layout: "title", title: "My talk", bullets: ["Course"]},
    {title: "Gain", bullets: "- one\n- two", notes: "Say this.", figure: 2, image_query: "mixing desk"}, {title: ""}, {title: "End", figure: 9, image_query: "none"}]},
  [img("imgaaaa1"), img("imgbbbb2")]);
  assert.equal(slides.length, 3);
  assert.equal(slides[0].layout, "title");
  assert.deepEqual(slides[1].bullets, ["one", "two"]);
  assert.equal(slides[1].image, "imgbbbb2");
  assert.equal(slides[1].image_query, "mixing desk");
  assert.equal(slides[2].image, "");
  assert.equal(slides[2].image_query, "");
  assert.throws(() => M.validateSlides({slides: []}));
});

test("teaching decks are stored apart from assignments", () => {
  const store = new E.Store();
  const td = new M.TeachingDecks(store);
  const d = td.add({title: "Compression", slides: [{title: "What it does"}], source: {kind: "topic", topic: "compression", audience: "teach"},
    pictures: [{id: "imgzzzz1", w: 10, h: 10, credit: {title: "Comp", author: "Someone", license: "CC BY 4.0", source: "Openverse", url: "https://example.org/x"}}]});
  assert.match(d.id, /^d/);
  assert.equal(td.list().length, 1);
  assert.equal(td.get(d.id).pictures[0].credit.license, "CC BY 4.0");
  assert.equal(store.get("assignments", null), null);
  assert.ok(M.usedImageIds({}, store.get("decks")).has("imgzzzz1"));
  assert.deepEqual(td.remove(d.id), ["imgzzzz1"]);
  assert.equal(td.list().length, 0);
});

test("credits refuse non-https links and read well", () => {
  const c = M.cleanCredit({title: "Desk", author: "Ann", license: "CC0", source: "Wikimedia Commons", url: "javascript:alert(1)"});
  assert.equal(c.url, "");
  assert.equal(M.creditText(c), "“Desk” by Ann (CC0) via Wikimedia Commons");
});

test("picture search results are parsed from each library", async () => {
  const ov = M.parsePictureResults("openverse", {results: [{id: "a1", title: "Mixer", url: "https://live.staticflickr.com/x.jpg", thumbnail: "https://api.openverse.org/v1/images/a1/thumb/",
    creator: "Bob", license: "by-sa", license_version: "2.0", foreign_landing_url: "https://flickr.com/p/1", source: "flickr", width: 1024, height: 768},
  {id: "bad", url: "http://insecure/x.jpg"}]});
  assert.equal(ov.length, 1);
  assert.equal(ov[0].credit.license, "CC BY-SA 2.0");
  const wc = M.parsePictureResults("commons", {query: {pages: {"5": {pageid: 5, index: 2, title: "File:Desk.jpg", imageinfo: [{thumburl: "https://upload.wikimedia.org/t.jpg", thumbwidth: 1280, thumbheight: 853,
    url: "https://upload.wikimedia.org/o.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Desk.jpg", mime: "image/jpeg",
    extmetadata: {Artist: {value: '<a href="x">Carol</a>'}, LicenseShortName: {value: "CC BY 4.0"}}}]},
  "6": {pageid: 6, index: 1, title: "File:Doc.pdf", imageinfo: [{url: "https://upload.wikimedia.org/d.pdf", mime: "application/pdf"}]}}}});
  assert.equal(wc.length, 1);
  assert.equal(wc[0].credit.author, "Carol");
  assert.equal(wc[0].credit.title, "Desk");
  const px = M.parsePictureResults("pixabay", {hits: [{id: 7, pageURL: "https://pixabay.com/p/7", tags: "piano, keys", previewURL: "https://cdn.pixabay.com/p.jpg",
    largeImageURL: "https://pixabay.com/get/l.jpg", webformatURL: "https://pixabay.com/get/w.jpg", user: "dan", imageWidth: 1920, imageHeight: 1280}]});
  assert.equal(px[0].credit.source, "Pixabay");
  await assert.rejects(M.searchPictures("pixabay", "piano", "", async () => ({})), /needs your free key/);
  const seen = [];
  const res = await M.searchPictures("commons", "mixing desk", "", async (u) => { seen.push(u); return {ok: true, json: async () => ({query: {pages: {}}})}; });
  assert.deepEqual(res, []);
  assert.match(seen[0], /origin=\*/);
  assert.ok(M.ELSEWHERE.some((e) => e.name === "Pinterest" && e.url("synth").includes("pinterest.com/search/pins/?q=synth")));
});

test("slide prompts keep the coaching rule for assignment slides", () => {
  const a = {title: "Mix essay", brief_text: "Present your mixing process.", images: [img("imgaaaa1", "My EQ")]};
  const fromWork = M.slidePrompts.fromWork(a, "MY DRAFT:\nI used EQ.", "8")[1].content;
  assert.match(fromWork, /Figure 1: My EQ/);
  assert.match(M.slidePrompts.fromWork(a, "x", "")[0].content, /Never add content/);
  const teach = M.slidePrompts.teaching({source: "## EQ\nEQ shapes tone.", audience: "pitch", n: "6"})[1].content;
  assert.match(teach, /pitching/);
  assert.match(teach, /image_query/);
});

// A tiny real PNG (1x1) so the files have real pictures in them.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
function unzipNames(bytes) {
  const names = [];
  for (let i = 0; i + 30 < bytes.length; i++) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 3 && bytes[i + 3] === 4) {
      const nl = bytes[i + 26] | (bytes[i + 27] << 8);
      names.push(Buffer.from(bytes.slice(i + 30, i + 30 + nl)).toString());
    }
  }
  return names;
}

test("makeDocx writes a Word file with pictures and captions", () => {
  const bytes = O.makeDocx({title: "T", blocks: [{kind: "title", text: "A & B"}, {kind: "p", text: "Hello **there**"}, {kind: "fig", n: 1, caption: "Cap <1>", image: {type: "png", data: PNG, w: 1, h: 1}}]});
  const names = unzipNames(bytes), text = Buffer.from(bytes).toString("latin1");
  assert.ok(names.includes("word/document.xml") && names.includes("word/media/image1.png") && names.includes("[Content_Types].xml"));
  assert.match(text, /A &amp; B/);
  assert.match(text, /Figure 1: Cap &lt;1&gt;/);
  assert.match(text, /<w:b\/>/);
});

test("makePptx writes slides, notes, pictures and credits", () => {
  const bytes = O.makePptx({title: "Deck", slides: [{layout: "title", title: "Deck", bullets: ["Sub"], notes: ""},
    {layout: "content", title: "One", bullets: ["a", "b"], notes: "Say a", credit: "“Desk” by Ann (CC0)", image: {type: "png", data: PNG, w: 4, h: 3}}]});
  const names = unzipNames(bytes), text = Buffer.from(bytes).toString("utf8");
  for (const n of ["ppt/presentation.xml", "ppt/slides/slide1.xml", "ppt/slides/slide2.xml", "ppt/notesSlides/notesSlide2.xml", "ppt/media/image2.png", "ppt/theme/theme1.xml"])
    assert.ok(names.includes(n), n);
  assert.match(text, /Say a/);
  assert.match(text, /“Desk” by Ann \(CC0\)/);
  assert.equal(O.xmlText("a\u0001<b>"), "a&lt;b&gt;");
  assert.match(text, /<p:defaultTextStyle>/);
  assert.match(text, /<Slides>2<\/Slides>/);
});

test("a downloaded .pptx reads back in as class slides", async () => {
  const bytes = O.makePptx({title: "Deck", slides: [{layout: "title", title: "Fans & brands", bullets: ["Week 5"], notes: "Hello"},
    {layout: "content", title: "One", bullets: ["a **b**", "c"], notes: ""}]});
  assert.deepEqual(await E.readPptx(bytes), ["Fans & brands\nWeek 5\nSpeaker notes: Hello", "One\na b\nc"]);
});

// ------------------------------------------------------------ designed slides ---
import * as D from "../../app/slide-design.js";

test("the AI's designed slides keep their layouts, diagrams, numbers and theme", () => {
  const raw = {theme: "studio", slides: [
    {layout: "title", title: "Compression", subtitle: "Week 6"},
    {layout: "bullets", title: "What it does", bullets: ["Turns down loud parts", "- Ratio sets how much", "Evens out levels"], image_query: "compressor"},
    {layout: "two_column", title: "Comp vs limiter", left_heading: "Compressor", left: ["2:1 to 10:1"], right_heading: "Limiter", right: ["20:1 or more"]},
    {layout: "diagram", title: "Signal chain", diagram: {type: "flow", items: [{label: "Mic", detail: "sound to signal"}, {label: "Preamp"}, "Compressor"]}},
    {layout: "stats", title: "Numbers", stats: [{value: "4:1", label: "vocal ratio"}, "10 ms | attack"]},
    {layout: "quote", quote: "Less is more.", attribution: "Engineers"},
    {layout: "title", title: "Part two"},
    {layout: "diagram", title: "Too small", diagram: {type: "cycle", items: [{label: "Only one"}]}},
    {layout: "picture", title: "A console", caption: "Faders up", image_query: "mixing console"},
    {layout: "closing", title: "Questions?"},
  ]};
  const s = M.validateSlides(raw);
  assert.equal(M.deckTheme(raw), "studio");
  assert.deepEqual(s.map((x) => x.layout), ["title", "content", "two_column", "diagram", "stats", "quote", "section", "content", "picture", "closing"]);
  assert.equal(s[0].subtitle, "Week 6");
  assert.deepEqual(s[1].bullets, ["Turns down loud parts", "  Ratio sets how much", "Evens out levels"]);
  assert.equal(s[2].heading2, "Limiter");
  assert.deepEqual(s[2].bullets2, ["20:1 or more"]);
  assert.deepEqual(s[3].diagram.items.map((x) => x.label), ["Mic", "Preamp", "Compressor"]);
  assert.deepEqual(s[4].stats[1], {value: "10 ms", label: "attack"});
  assert.equal(s[5].title, "Less is more.");
  assert.equal(s[5].subtitle, "Engineers");
  assert.deepEqual(s[7].bullets, ["Only one"]);
  assert.equal(s[8].subtitle, "Faders up");
  assert.match(M.deckText({slides: s}), /Diagram \(flow\): Mic \(sound to signal\) → Preamp → Compressor/);
  assert.equal(M.deckTheme({theme: "nope"}), "");
});

test("old decks still open: a title slide's subtitle moves out of its bullets", () => {
  const d = M.cleanDeck({title: "Old", slides: [{layout: "title", title: "Old", bullets: ["Course"]}, {layout: "content", title: "A", bullets: ["x"]}]});
  assert.equal(d.slides[0].subtitle, "Course");
  assert.deepEqual(d.slides[0].bullets, []);
  assert.equal(d.theme, "");
  assert.equal(D.getTheme(d.theme), D.THEMES.classic);
});

test("every layout and diagram is planned inside the slide, and drawn as HTML", () => {
  const base = {title: "A title", subtitle: "Sub", bullets: ["One", "  sub", "Two"], heading: "L", heading2: "R", bullets2: ["Three"],
    stats: [{value: "4:1", label: "ratio"}, {value: "10 ms", label: "attack"}], image: "", image_query: ""};
  for (const th of Object.keys(D.THEMES)) for (const l of D.LAYOUTS) for (const dg of D.DIAGRAMS) {
    const s = Object.assign({}, base, {layout: l.id, diagram: {type: dg.id, items: [{label: "Mic", detail: "in"}, {label: "Pre"}, {label: "Comp"}, {label: "EQ"}]}});
    const plan = D.planSlide(s, th, {n: 3, deckTitle: "Deck", section: 1, image: D.takesImage(l.id) ? {w: 4, h: 3} : null, credit: "c"});
    assert.match(plan.bg, /^[0-9A-F]{6}$/);
    for (const it of plan.items) {
      assert.ok(it.x >= -100 && it.y >= -100 && it.x + it.w <= D.W + 100 && it.y + it.h <= D.H + 1, l.id + " " + dg.id + " " + JSON.stringify(it));
      if (it.kind === "text") it.paras.forEach((p) => assert.ok(p.size >= 8 && /^[0-9A-F]{6}$/.test(p.color), l.id));
    }
    if (l.id !== "diagram" && dg.id !== "flow") continue;
    const html = M.slideHtml(s, "blob:x", 3, "credit", {theme: th});
    assert.match(html, /class="slide lay-/);
  }
  assert.ok(D.fitSize([{text: "a much longer line of text that needs to wrap a few times over"}], 200, 60, 40, 8) < D.fitSize([{text: "short"}], 200, 60, 40, 8));
  assert.equal(D.layoutId("comparison"), "two_column");
  assert.equal(D.diagramId("signal chain"), "flow");
});

test("a designed .pptx has the theme, five slide layouts, diagram shapes and editable placeholders", async () => {
  const slides = M.validateSlides({slides: [
    {layout: "title", title: "Deck", subtitle: "Week 6", notes: "Hi"},
    {layout: "section", title: "Part one"},
    {layout: "diagram", title: "Chain", diagram: {type: "cycle", items: [{label: "Listen"}, {label: "Adjust"}, {label: "Compare"}]}},
    {layout: "two_column", title: "Versus", left_heading: "A", left: ["a1"], right_heading: "B", right: ["b1"]},
    {layout: "stats", title: "Numbers", stats: [{value: "4:1", label: "ratio"}]},
  ]});
  const bytes = O.makePptx({title: "Deck", theme: "forest", slides});
  const names = unzipNames(bytes), text = Buffer.from(bytes).toString("utf8");
  for (let i = 1; i <= 5; i++) assert.ok(names.includes("ppt/slideLayouts/slideLayout" + i + ".xml"), "layout " + i);
  assert.match(text, /<p:cSld name="Section Header">/);
  assert.match(text, /srgbClr val="16A34A"/);            // forest accent
  assert.match(text, /typeface="Cambria"/);               // forest heading font
  assert.match(text, /prst="rightArrow"/);                // diagram arrows
  assert.match(text, /<p:ph type="ctrTitle"\/>/);
  assert.match(text, /<p:ph idx="2"\/>/);                 // second column
  assert.match(text, /type="slidenum"/);
  const back = await E.readPptx(bytes);
  assert.equal(back[0], "Deck\nWeek 6\nSpeaker notes: Hi");
  assert.match(back[2], /^Chain\nListen\nAdjust\nCompare/);
});
