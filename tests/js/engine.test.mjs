// Run with: node --test tests/js/engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../../app/engine.js";

const q = (id, opts = {}) => Object.assign({id, subtopic: "EQ and filters", difficulty: 2, answer_index: 0,
  question: "Question " + id + " about things?", choices: ["a", "b", "c", "d"], explanation: "x"}, opts);

function fakeResponse(status, body, headers = {}) {
  return {status, ok: status >= 200 && status < 300, headers: {get: (k) => headers[k] || null},
    json: async () => body, text: async () => JSON.stringify(body), body: null};
}
const settings = (over = {}) => Object.assign({provider: "gemini", label: "Gemini", url: "https://x/v1/chat/completions",
  model: "m", apiKey: "k", needsKey: true}, over);

test("extractJson handles fences, chatter and trailing commas", () => {
  assert.deepEqual(E.extractJson('Sure!\n```json\n{"a": [1, 2]}\n```'), {a: [1, 2]});
  assert.deepEqual(E.extractJson('Answer: {"q": "What is {this}?", "c": [1, 2,],}'), {q: "What is {this}?", c: [1, 2]});
  assert.throws(() => E.extractJson("I cannot do that."));
});

test("validateQuestion accepts letters and rejects bad questions", () => {
  const out = E.validateQuestion({question: "What does CC stand for?", choices: ["A) Control Change", "B) Channel", "C) Clock", "D) Cue"], answer: "A", explanation: "CC."});
  assert.equal(out.answer_index, 0);
  assert.equal(out.choices[0], "Control Change");
  assert.throws(() => E.validateQuestion({question: "Too few choices here?", choices: ["a", "b"], answer_index: 0, explanation: "x"}));
  assert.throws(() => E.validateQuestion({question: "Duplicate choices?", choices: ["a", "a", "b", "c"], answer_index: 0, explanation: "x"}));
});

test("retries when the service is busy (503) then succeeds", async () => {
  const calls = [], waits = [];
  const replies = [fakeResponse(503, {}), fakeResponse(429, {}, {"Retry-After": "7"}),
    fakeResponse(200, {choices: [{message: {content: "OK"}}]})];
  const llm = new E.LLM(settings(), {fetch: async (...a) => { calls.push(a); return replies.shift(); }, sleep: async (s) => waits.push(s)});
  assert.equal(await llm.chat([{role: "user", content: "hi"}]), "OK");
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [2, 7]);
});

test("gives a clear message when still busy after the retries", async () => {
  const llm = new E.LLM(settings(), {fetch: async () => fakeResponse(503, {}), sleep: async () => {}});
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /overloaded/);
});

test("needs a key before calling the AI", async () => {
  const llm = new E.LLM(settings({apiKey: ""}), {fetch: async () => { throw new Error("should not call"); }});
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /API key/);
});

test("model list: Gemini prefixes stripped, non-chat models dropped", () => {
  const out = E.parseModels({data: [{id: "models/gemini-2.5-flash"}, {id: "models/text-embedding-004"}, {id: "models/imagen-3"}, {id: "models/gemini-2.0-flash"}]}, "gemini");
  assert.deepEqual(out.map((m) => m.id), ["gemini-2.0-flash", "gemini-2.5-flash"]);
});

test("model list: OpenRouter shows only free models", () => {
  const out = E.parseModels({data: [{id: "a/paid", pricing: {prompt: "0.001", completion: "0.002"}},
    {id: "b/x:free", pricing: {prompt: "0", completion: "0"}}, {id: "c/zero", pricing: {prompt: "0", completion: "0"}}]}, "openrouter");
  assert.deepEqual(out.map((m) => m.id), ["b/x:free", "c/zero"]);
});

test("listModels calls /models with the key", async () => {
  let seen = null;
  const models = await E.listModels(settings({provider: "groq"}), async (url, opts) => { seen = [url, opts.headers.Authorization];
    return fakeResponse(200, {data: [{id: "llama-3.3-70b-versatile"}, {id: "whisper-large-v3"}]}); });
  assert.deepEqual(seen, ["https://x/v1/models", "Bearer k"]);
  assert.deepEqual(models.map((m) => m.id), ["llama-3.3-70b-versatile"]);
});

test("progress saves, adapts difficulty and schedules reviews", () => {
  const store = new E.Store();
  const p = new E.Progress(store, "live");
  for (let i = 0; i < 3; i++) p.record(q("c" + i), 0, 2);
  assert.equal(new E.Progress(store, "live").difficulty, 3);
  p.record(q("w1"), 1, 3);
  const st = p.data.question_stats;
  assert.equal(st.c0.box, 1);
  assert.equal(st.c0.due, E.addDays(E.todayStr(), 1));
  assert.equal(st.w1.due, E.todayStr());
  assert.deepEqual(p.dueIds(), ["w1"]);
});

test("a lucky guess doesn't push a question further away", () => {
  const s = {};
  E.schedule(s, true, "2026-01-01");
  assert.equal(s.due, "2026-01-02");
  E.schedule(s, true, "2026-01-02");
  assert.equal(s.due, "2026-01-05");
  E.schedule(s, false, "2026-01-05");
  assert.deepEqual([s.box, s.due], [1, "2026-01-05"]);
});

test("review quiz only asks due questions and keeps the level", async () => {
  const store = new E.Store();
  const bank = new E.QuestionBank(store, "midi");
  bank.questions = [q("a"), q("b"), q("c")]; bank.save();
  const p = new E.Progress(store, "midi");
  p.record(bank.byId("a"), 1, 2); p.record(bank.byId("b"), 0, 3);
  const s = new E.QuizSession(store, null, "midi", 10, "review");
  assert.equal(s.length, 1);
  const first = await s.next();
  assert.equal(first.id, "a");
  s.answer(0, 3);
  assert.ok(s.finished);
  assert.equal(new E.Progress(store, "midi").difficulty, E.DIFFICULTY_START);
});

test("streak counts days in a row ending today or yesterday", () => {
  assert.equal(E.streak(new Set(["2026-03-01", "2026-03-02", "2026-03-03"]), "2026-03-03"), 3);
  assert.equal(E.streak(new Set(["2026-03-01", "2026-03-02"]), "2026-03-03"), 2);
  assert.equal(E.streak(new Set(["2026-03-01"]), "2026-03-03"), 0);
});

test("backup round-trips and never includes the key", () => {
  const a = new E.Store();
  E.saveSettings(a, settings({apiKey: "secret-key"}));
  const bank = new E.QuestionBank(a, "sound"); bank.questions = [q("x")]; bank.save();
  new E.Progress(a, "sound").record(q("x"), 0, 2);
  const asg = new E.Assignments(a).add({title: "Live report", brief: "Write about a gig."});
  asg.working_draft = "my draft"; new E.Assignments(a).save(asg);
  const file = JSON.stringify(E.exportBackup(a));
  assert.ok(!file.includes("secret-key"));
  const b = new E.Store();
  const counts = E.importBackup(b, JSON.parse(file));
  assert.equal(counts.topics, 1); assert.equal(counts.questions, 1); assert.equal(counts.assignments, 1);
  assert.ok(counts.modules >= 1);
  assert.equal(new E.Assignments(b).get("live-report").module, "general");
  assert.equal(new E.Assignments(b).get("live-report").working_draft, "my draft");
  assert.equal(new E.Progress(b, "sound").totals().answered, 1);
  assert.throws(() => E.importBackup(b, {hello: 1}), /isn't a Learning Engine backup/);
});

test("import ignores unsafe topic names", () => {
  const b = new E.Store();
  E.importBackup(b, {app: "learning-engine", questions: {"../evil": [q("x")], "ok": [q("y")]}, progress: {}, assignments: {}});
  assert.deepEqual(b.keys("questions:"), ["ok"]);
});

test("streams text chunks from server-sent events", async () => {
  const sse = 'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n\n';
  const llm = new E.LLM(settings(), {fetch: async () => ({status: 200, ok: true, headers: {get: () => null}, text: async () => sse, body: null})});
  let out = "";
  for await (const c of llm.stream([{role: "user", content: "hi"}])) out += c;
  assert.equal(out, "Hello");
});

test("generate fills the bank, one question at a time", async () => {
  const store = new E.Store();
  let n = 0;
  const llm = new E.LLM(settings(), {fetch: async () => fakeResponse(200, {choices: [{message: {content: JSON.stringify({
    question: "Generated question number " + (++n) + "?", choices: ["w", "x", "y", "z"], answer_index: 1, explanation: "Because."})}}]})});
  const res = await E.generate(store, llm, "midi", 3);
  assert.equal(res.added, 3);
  assert.equal(new E.QuestionBank(store, "midi").length, 3);
});

test("assignment export includes draft, notes and feedback", () => {
  const md = E.assignmentMarkdown({title: "T", brief_text: "B", working_draft: "D", notes: "N", drafts: [{ts: "2026-01-01T10:00:00", feedback: "F"}], lessons: {}});
  for (const part of ["# T", "## My notes", "N", "## My current draft", "D", "F"]) assert.ok(md.includes(part), part);
});

// ---- connection problems (the "stuck thinking" bug) ----
const gemini = (over = {}) => settings(Object.assign({provider: "gemini", label: "Google Gemini", model: "gemini-2.5-flash"}, over));

test("a dropped connection is retried like a busy service, then explained", async () => {
  let calls = 0;
  const waits = [];
  const llm = new E.LLM(gemini(), {fetch: async () => { calls++; throw new TypeError("Failed to fetch"); }, sleep: async (s) => waits.push(s)});
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /overloaded or your free daily limit/);
  assert.equal(calls, 4);
  assert.deepEqual(waits, [2, 5, 10]);
});

test("recovers when a retry after a dropped connection works", async () => {
  const replies = [() => { throw new TypeError("Failed to fetch"); }, () => fakeResponse(200, {choices: [{message: {content: "OK"}}]})];
  const llm = new E.LLM(gemini(), {fetch: async () => replies.shift()(), sleep: async () => {}});
  assert.equal(await llm.chat([{role: "user", content: "hi"}]), "OK");
});

test("gives up on a request that never answers instead of hanging", async () => {
  const hang = (url, opts) => new Promise((_, reject) => opts.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const llm = new E.LLM(gemini(), {fetch: hang, sleep: async () => {}, timeoutSec: 0.05});
  const t0 = Date.now();
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /didn't answer within/);
  assert.ok(Date.now() - t0 < 2000);
});

test("Gemini's bad-key reply (HTTP 400) says so clearly", async () => {
  const body = [{error: {code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT"}}];
  const llm = new E.LLM(gemini(), {fetch: async () => fakeResponse(400, body), sleep: async () => {}});
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /rejected your key.*API key not valid/);
});

test("quota errors show Google's own message", async () => {
  const body = {error: {message: "You exceeded your current quota"}};
  const llm = new E.LLM(gemini(), {fetch: async () => fakeResponse(429, body), sleep: async () => {}});
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /free usage limit.*exceeded your current quota/);
});

test("Gemini thinking is turned down, and dropped if a model refuses it", async () => {
  assert.equal(E.reasoningEffort("gemini", "gemini-2.5-flash"), "none");
  assert.equal(E.reasoningEffort("gemini", "gemini-2.5-flash-lite"), "none");
  assert.equal(E.reasoningEffort("gemini", "gemini-2.5-pro"), "low");
  assert.equal(E.reasoningEffort("gemini", "gemini-2.0-flash"), null);
  assert.equal(E.reasoningEffort("groq", "gemini-2.5-flash"), null);
  const sent = [];
  const replies = [fakeResponse(400, {error: {message: "reasoning_effort is not supported for this model"}}),
    fakeResponse(200, {choices: [{message: {content: "OK"}}]})];
  const llm = new E.LLM(gemini({model: "gemini-2.5-pro"}), {fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return replies.shift(); }});
  assert.equal(await llm.chat([{role: "user", content: "hi"}], {maxTokens: 100}), "OK");
  assert.equal(sent[0].reasoning_effort, "low");
  assert.equal(sent[0].max_tokens, 2148);
  assert.equal(sent[1].reasoning_effort, undefined);
});

test("errorMessage handles both error shapes and plain text", () => {
  assert.equal(E.errorMessage('[{"error":{"message":"boom"}}]'), "boom");
  assert.equal(E.errorMessage('{"error":{"message":"bang"}}'), "bang");
  assert.equal(E.errorMessage("<html><b>Bad</b> gateway</html>"), "Bad gateway");
});

test("Gemini model list drops image, audio, live and Gemma models", () => {
  const out = E.parseModels({data: ["models/gemini-2.5-flash", "models/gemini-2.5-flash-image", "models/gemini-2.5-flash-native-audio-dialog",
    "models/gemini-live-2.5-flash", "models/gemma-3-27b-it"].map((id) => ({id}))}, "gemini");
  assert.deepEqual(out.map((m) => m.id), ["gemini-2.5-flash"]);
});

test("a stream that goes quiet stops with a message", async () => {
  const body = {getReader: () => ({read: () => new Promise(() => {}), cancel: async () => {}})};
  const llm = new E.LLM(gemini(), {fetch: async () => ({status: 200, ok: true, headers: {get: () => null}, body}), idleSec: 0.05});
  await assert.rejects((async () => { for await (const c of llm.stream([{role: "user", content: "hi"}])) void c; })(), /stopped answering/);
});

// ---- no-setup AI options ----
test("new users start on Automatic, which needs no key", () => {
  const s = E.loadSettings(new E.Store());
  assert.equal(s.provider, "auto");
  assert.ok(E.isConfigured(s));
});

test("old single-service settings still load, and keys are kept per service", () => {
  const st = new E.Store();
  st.set("settings", {provider: "gemini", url: "", model: "gemini-2.5-flash", apiKey: "old-key"});
  assert.equal(E.loadSettings(st).apiKey, "old-key");
  E.saveSettings(st, {provider: "auto"});
  assert.equal(E.loadSettings(st).provider, "auto");
  assert.equal(E.loadSettings(st, "gemini").apiKey, "old-key");  // not lost by switching
});

test("free shared AI: no model or key sent, waits when asked (402 + Retry-After), whole answers", async () => {
  const sent = [], waits = [];
  const replies = [fakeResponse(402, {error: "slow down"}, {"Retry-After": "40"}),
    fakeResponse(200, {choices: [{message: {content: "Hello there"}}]})];
  const llm = E.makeLLM(E.loadSettings(new E.Store(), "pollinations"),
    {fetch: async (u, o) => { sent.push([u, o]); return replies.shift(); }, sleep: async (s) => waits.push(s)});
  let out = "";
  for await (const c of llm.stream([{role: "user", content: "hi"}])) out += c;
  assert.equal(out, "Hello there");
  assert.equal(sent[0][0], "https://text.pollinations.ai/openai");
  const body = JSON.parse(sent[0][1].body);
  assert.equal(body.model, undefined);
  assert.equal(body.stream, false);
  assert.equal(sent[0][1].headers.Authorization, undefined);
  assert.deepEqual(waits, [40]);
});

test("free shared AI explains when it stays busy", async () => {
  const llm = E.makeLLM(E.loadSettings(new E.Store(), "pollinations"), {fetch: async () => fakeResponse(402, {}), sleep: async () => {}});
  await assert.rejects(llm.chat([{role: "user", content: "hi"}]), /busy with other people/);
});

function fakeChrome(status, reply) {
  const made = [];
  return {made, LanguageModel: {
    availability: async () => status,
    create: async (o) => { made.push(o); return {prompt: async (p) => reply + ":" + p, promptStreaming: async function* () { yield reply; yield "!"; }, destroy() {}}; },
  }};
}

test("Chrome's built-in AI: system and history go in initialPrompts, last message is the prompt", async () => {
  const g = fakeChrome("available", "nano");
  assert.equal(await E.chromeAIStatus(g), "available");
  assert.equal(await E.chromeAIStatus({}), "unavailable");
  const llm = new E.ChromeLLM({}, {global: g});
  const out = await llm.chat([{role: "system", content: "S"}, {role: "assistant", content: "A"}, {role: "user", content: "Q"}]);
  assert.equal(out, "nano:Q");
  assert.deepEqual(g.made[0].initialPrompts, [{role: "system", content: "S"}, {role: "assistant", content: "A"}]);
  let streamed = "";
  for await (const c of llm.stream([{role: "user", content: "x"}])) streamed += c;
  assert.equal(streamed, "nano!");
});

test("Automatic prefers Chrome's AI when this computer has it, else the shared AI", async () => {
  const g = fakeChrome("available", "nano");
  const auto = E.makeLLM(E.loadSettings(new E.Store()), {global: g, store: new E.Store(),
    fetch: async () => { throw new Error("should not call the shared AI"); }});
  assert.ok(auto instanceof E.AutoLLM);
  assert.equal(await auto.chat([{role: "user", content: "Q"}]), "nano:Q");
  assert.equal(auto.describe(), "Chrome's built-in AI");
  const auto2 = E.makeLLM(E.loadSettings(new E.Store()), {global: fakeChrome("unavailable", "x"), store: new E.Store(),
    fetch: async () => fakeResponse(200, {choices: [{message: {content: "shared"}}]})});
  assert.equal(await auto2.chat([{role: "user", content: "Q"}]), "shared");
  assert.match(auto2.describe(), /Pollinations/);
});

test("Automatic falls back to the next option when one fails", async () => {
  const bad = {chat: async () => { throw new E.LLMError("down"); }, async *stream() { throw new E.LLMError("down"); }, describe: () => "bad"};
  const good = {chat: async () => "ok", async *stream() { yield "o"; yield "k"; }, describe: () => "good"};
  const auto = new E.AutoLLM({}, {candidates: [bad, good]});
  assert.equal(await auto.chat([{role: "user", content: "Q"}]), "ok");
  assert.equal(auto.describe(), "good");
  let s = "";
  for await (const c of new E.AutoLLM({}, {candidates: [bad, good]}).stream([{role: "user", content: "Q"}])) s += c;
  assert.equal(s, "ok");
  const allBad = new E.AutoLLM({}, {candidates: [bad]});
  await assert.rejects(allBad.chat([{role: "user", content: "Q"}]), /down/);
});

test("quizzes work end to end on Automatic with JSON questions", async () => {
  const store = new E.Store();
  const q = JSON.stringify({question: "Which message starts a MIDI note?", choices: ["Note On", "Note Off", "CC", "Clock"], answer_index: 0, explanation: "Note On starts it."});
  const llm = E.makeLLM(E.loadSettings(store), {global: {}, store, fetch: async () => fakeResponse(200, {choices: [{message: {content: q}}]})});
  const s = new E.QuizSession(store, llm, "midi", 1);
  const got = await s.next();
  assert.equal(got.choices[0], "Note On");
});

test("private AI says clearly when the computer can't run it", async () => {
  const c = new E.WebLLMClient({}, {importer: async () => { throw new Error("no"); }});
  await assert.rejects(c.chat([{role: "user", content: "hi"}]), /can't run the private AI|WebGPU/);
});

// ------------------------------------------------------------- modules ---

test("first run creates the built-in and starter modules and keeps old work", () => {
  const st = new E.Store();
  new E.Progress(st, "midi").record(q("a"), 0, 2);
  st.set("questions:old-topic", [q("z")]);
  const mods = new E.Modules(st);
  for (const k of ["midi", "sound", "live", "music-business", "creative-labs", "composition", "old-topic"]) assert.ok(mods.has(k), k);
  assert.match(mods.get("live").name, /Live sound practices/);
  assert.equal(new E.Progress(st, "midi").totals().answered, 1);
});

test("modules can be added, renamed, edited and deleted", () => {
  const st = new E.Store(), mods = new E.Modules(st);
  const m = mods.add({name: "Studio Recording", description: "Tracking bands", notes: "Week 1: mics", subtopics: "- mic choice\n- tracking\n- overdubs"});
  assert.equal(m.key, "studio-recording");
  assert.deepEqual(m.subtopics, ["mic choice", "tracking", "overdubs"]);
  assert.throws(() => mods.add({name: "studio recording"}), /already have/);
  assert.throws(() => mods.add({name: "  "}), /name/);
  mods.update(m.key, {name: "Studio recording practice", my_notes: "remember the DI"});
  assert.equal(mods.get(m.key).name, "Studio recording practice");
  assert.equal(mods.get(m.key).my_notes, "remember the DI");
  assert.equal(mods.add({name: "Assignment helper"}).key, "m-assignment-helper");
  new E.QuestionBank(st, m.key).questions = [];
  mods.remove(m.key);
  assert.ok(!mods.has(m.key));
});

test("each assignment lives in exactly one module folder", () => {
  const st = new E.Store(), mods = new E.Modules(st), asg = new E.Assignments(st);
  const comp = asg.add({title: "Film cue", brief: "Write a 1 minute cue.", module: "composition"});
  const biz = asg.add({title: "Release plan", brief: "Plan a single release.", module: "music-business"});
  const loose = asg.add({title: "Essay", brief: "Write an essay.", module: "no-such-module"});
  assert.equal(comp.module, "composition");
  assert.equal(loose.module, "general");
  assert.deepEqual(asg.list("composition").map((a) => a.id), ["film-cue"]);
  assert.deepEqual(asg.list("music-business").map((a) => a.id), ["release-plan"]);
  asg.move("film-cue", "music-business");
  assert.deepEqual(asg.list("music-business").map((a) => a.id), ["film-cue", "release-plan"]);
  assert.deepEqual(asg.list("composition"), []);
  assert.throws(() => asg.move("film-cue", "nope"), /no longer exists/);
  // Deleting a module never deletes its assignments; they move to General.
  assert.equal(mods.remove("music-business"), 2);
  assert.deepEqual(asg.list("general").map((a) => a.id).sort(), ["essay", "film-cue", "release-plan"]);
  // Even deleting General while it holds work keeps the work.
  mods.remove("general");
  assert.ok(mods.has("general"));
  assert.equal(asg.list("general").length, 3);
});

test("assignments saved before modules existed go into General", () => {
  const st = new E.Store();
  st.set("assignments", {old: {id: "old", title: "Old one", brief_text: "brief"}});
  const a = new E.Assignments(st).get("old");
  assert.equal(a.module, "general");
  assert.ok(new E.Modules(st).has("general"));
});

test("a module's notes guide its questions", () => {
  const st = new E.Store();
  const m = new E.Modules(st).add({name: "Live sound lab", description: "Gigs", notes: "We use a Yamaha CL5 desk.", subtopics: ["desk"]});
  const info = E.topicInfo(st, m.key);
  assert.equal(info.contextKind, "notes");
  assert.match(info.context, /CL5/);
  const msg = E.prompts.question(info.name, "desk", 2, [], info.context, info.contextKind)[1].content;
  assert.match(msg, /notes about the student's course/);
  assert.match(msg, /CL5/);
  assert.ok(E.allTopicKeys(st).includes(m.key));
});

test("suggested subtopics are cleaned and checked", () => {
  assert.deepEqual(E.validateSubtopics({subtopics: ["1. Melody", "Harmony", "Harmony", "- Form"]}), ["Melody", "Harmony", "Form"]);
  assert.throws(() => E.validateSubtopics({subtopics: ["one", "two"]}));
  assert.throws(() => E.validateSubtopics({nope: 1}));
});

test("modules and their folders survive a backup", () => {
  const a = new E.Store();
  const m = new E.Modules(a).add({name: "Sync licensing", notes: "brief notes", subtopics: ["fees"]});
  new E.Assignments(a).add({title: "Pitch", brief: "Pitch a track.", module: m.key});
  const b = new E.Store();
  E.importBackup(b, JSON.parse(JSON.stringify(E.exportBackup(a))));
  assert.equal(new E.Modules(b).get(m.key).notes, "brief notes");
  assert.equal(new E.Assignments(b).get("pitch").module, m.key);
  // A backup from the terminal version names folders the browser hasn't seen yet.
  const c = new E.Store();
  E.importBackup(c, {app: "learning-engine", questions: {}, progress: {},
    assignments: {gig: {id: "gig", title: "Gig review", brief_text: "Review a gig.", module: "live-events"}}});
  assert.ok(new E.Modules(c).has("live-events"));
  assert.equal(new E.Assignments(c).get("gig").module, "live-events");
});

test("My learning modules are listed apart from college modules, and survive a backup", () => {
  const st = new E.Store(), mods = new E.Modules(st);
  const college = mods.list().length;
  const m = mods.add({name: "Sidechain compression", subtopics: ["ducking"], section: E.PERSONAL_SECTION});
  assert.ok(E.isPersonal(m));
  assert.deepEqual(mods.list(E.PERSONAL_SECTION).map((x) => x.key), [m.key]);
  assert.equal(mods.list(E.COLLEGE_SECTION).length, college);
  assert.equal(mods.list().length, college + 1);
  assert.equal(E.topicInfo(st, m.key).personal, true);
  assert.ok(E.allTopicKeys(st).includes(m.key));
  // It can be moved to Modules and back.
  mods.update(m.key, {section: E.COLLEGE_SECTION});
  assert.equal(mods.list(E.PERSONAL_SECTION).length, 0);
  mods.update(m.key, {section: E.PERSONAL_SECTION});
  const b = new E.Store();
  E.importBackup(b, JSON.parse(JSON.stringify(E.exportBackup(st))));
  assert.ok(E.isPersonal(new E.Modules(b).get(m.key)));
  // In the download of everything, it's under "My learning".
  assert.ok(E.moduleFiles(st).some((f) => f.path.startsWith("My learning/Sidechain compression/")));
});

test("the AI is told a My learning module is self-study, not a college course", () => {
  const st = new E.Store(), mods = new E.Modules(st);
  const m = mods.add({name: "Bayes theorem", subtopics: ["priors"], section: E.PERSONAL_SECTION});
  const t = E.addTopic(st, m.key, {name: "Intuition"});
  const subject = E.topicSubject(mods.get(m.key), t);
  const learn = E.prompts.learn(subject, {name: "Priors", why: "Where you start"});
  assert.match(learn[0].content, /teaching themselves/);
  assert.doesNotMatch(learn[0].content, /music technology/);
  assert.match(learn[1].content, /learning for myself/);
  const topics = E.prompts.moduleTopics(mods.get(m.key), []);
  assert.match(topics[1].content, /teaching themselves "Bayes theorem"/);
  assert.doesNotMatch(topics[1].content, /college/);
  // College modules keep their music-course prompts.
  const c = mods.add({name: "Mixing", subtopics: ["eq"]});
  assert.match(E.prompts.moduleTopics(c, [])[1].content, /college music student/);
});

test("folder download has one folder per module with only its own assignments", () => {
  const st = new E.Store(), asg = new E.Assignments(st);
  asg.add({title: "Film cue", brief: "Write a cue.", module: "composition"});
  asg.add({title: "Release plan", brief: "Plan it.", module: "music-business"});
  const files = E.moduleFiles(st);
  const paths = files.map((f) => f.path);
  assert.ok(paths.includes("Music composition/Assignments/Film cue.txt"));
  assert.ok(paths.includes("Music business and marketing/Assignments/Release plan.txt"));
  assert.ok(!paths.some((p) => p.startsWith("Music composition/") && p.includes("Release plan")));
  assert.deepEqual(E.moduleFiles(st, "composition").map((f) => f.path), ["Music composition/About this module.txt", "Music composition/Assignments/Film cue.txt"]);
  const zip = E.makeZip(files);
  assert.deepEqual(Array.from(zip.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
  const end = zip.length - 22;
  assert.deepEqual(Array.from(zip.slice(end, end + 4)), [0x50, 0x4b, 0x05, 0x06]);
  assert.equal(zip[end + 10] | (zip[end + 11] << 8), files.length);
  assert.equal(E.safeName('a/b:c?'), "a-b-c-");
});

// ------------------------------------------------- lessons into notes ---

test("a lesson can be saved into the assignment's notes without doubling up", () => {
  const a = {notes: "My own idea.", lessons: {"Gain staging": [{role: "assistant", content: "**Gain** sets the level."}]}};
  assert.ok(!E.lessonSaved(a, "Gain staging"));
  assert.equal(E.lessonToNotes(a, "Gain staging"), 1);
  assert.match(a.notes, /^My own idea\.\n\n## Lesson: Gain staging\n\n\*\*Gain\*\* sets the level\.\n$/);
  assert.ok(E.lessonSaved(a, "Gain staging"));
  assert.equal(E.lessonToNotes(a, "Gain staging"), 0);  // pressing again adds nothing
  // A follow-up adds only the new part.
  a.lessons["Gain staging"].push({role: "user", content: "Why?"}, {role: "assistant", content: "To avoid clipping."});
  assert.ok(!E.lessonSaved(a, "Gain staging"));
  assert.equal(E.lessonToNotes(a, "Gain staging"), 2);
  assert.match(a.notes, /## Lesson: Gain staging\n\n\*\*Gain\*\* sets the level\.\n\nQ: Why\?\n\nTo avoid clipping\.\n$/);
  assert.equal((a.notes.match(/sets the level/g) || []).length, 1);
  // Two lessons for different concepts both stay in the notes.
  a.lessons["Feedback"] = [{role: "assistant", content: "Feedback is a loop."}];
  E.lessonToNotes(a, "Feedback");
  assert.match(a.notes, /Gain staging[\s\S]*Feedback is a loop/);
  const b = {lessons: {}};
  assert.equal(E.lessonToNotes(b, "Nothing"), 0);
  assert.equal(b.notes, undefined);
});

// ---------------------------------------------------------- read aloud ---

test("text is cleaned of Markdown and split into short pieces for reading aloud", () => {
  assert.equal(E.speakableText("## Gain\n**Bold** and *italic* `code` [link](http://x)\n- item"), "Gain.\nBold and italic code link\nitem");
  const long = "This sentence is fine. " + "word ".repeat(80) + "end.";
  const parts = E.speechChunks(long, 120);
  assert.ok(parts.every((p) => p.length <= 121), parts.map((p) => p.length).join(","));
  assert.equal(parts[0], "This sentence is fine.");
  assert.deepEqual(E.speechChunks("```\ncode\n```\n---\n"), []);
});

test("teacher voices skip joke voices and put English and your accent first", () => {
  const voices = [
    {name: "Amelie", lang: "fr-CA", voiceURI: "a", localService: true},
    {name: "Zarvox", lang: "en-US", voiceURI: "z", localService: true},
    {name: "Samantha", lang: "en-US", voiceURI: "s", localService: true},
    {name: "Moira", lang: "en-IE", voiceURI: "m", localService: true},
    {name: "Google UK English Male", lang: "en-GB", voiceURI: "g", localService: false},
    {name: "Daniel (Enhanced)", lang: "en_GB", voiceURI: "d", localService: true},
  ];
  const t = E.teacherVoices(voices, {lang: "en-IE"});
  assert.deepEqual(t.map((x) => x.id), ["m", "s", "d", "g"]);
  assert.equal(t[2].label, "Daniel (enhanced) · British");
  assert.equal(t[3].label, "UK English Male · British · needs internet");
  assert.equal(E.teacherVoices(voices, {lang: "en-GB", allLanguages: true}).length, 5);
});

test("read-aloud settings are remembered", () => {
  const st = new E.Store();
  assert.deepEqual(E.loadSpeech(st), {voice: "", rate: 1, allLanguages: false, mode: "teach"});
  E.saveSpeech(st, {voice: "d", rate: 1.2});
  E.saveSpeech(st, {allLanguages: true});
  assert.deepEqual(E.loadSpeech(st), {voice: "d", rate: 1.2, allLanguages: true, mode: "teach"});
  E.saveSpeech(st, {mode: "read"});
  assert.equal(E.loadSpeech(st).mode, "read");
  E.saveSpeech(st, {rate: 9});
  assert.equal(E.loadSpeech(st).rate, 1);
});

// -------------------------------------------------------------- themes ---

test("every theme in the picker has all its colours in themes.css", async () => {
  const fs = await import("node:fs");
  const css = fs.readFileSync(new URL("../../app/themes.css", import.meta.url), "utf8");
  const tokens = ["bg", "card", "text", "muted", "line", "accent", "accent-text", "good", "good-bg", "bad", "bad-bg", "warn", "warn-bg", "chip"];
  assert.ok(E.THEMES.length >= 15);
  for (const t of E.THEMES.filter((x) => x.key !== "system")) {
    const m = css.match(new RegExp('\\[data-theme="' + t.key + '"\\] \\{([^}]*)\\}'));
    assert.ok(m, t.key);
    for (const tok of tokens) assert.match(m[1], new RegExp("--" + tok + ": #[0-9a-f]{6}"), t.key + " " + tok);
  }
});

test("theme and text size are remembered, with safe defaults", () => {
  const st = new E.Store();
  assert.deepEqual(E.loadTheme(st), {name: "system", size: "normal"});
  E.saveTheme(st, {name: "studio"});
  assert.deepEqual(E.saveTheme(st, {size: "large"}), {name: "studio", size: "large"});
  st.set("theme", {name: "nope", size: "huge"});
  assert.deepEqual(E.loadTheme(st), {name: "system", size: "normal"});
});

test("quiz answers can be added to the module's or assignment's notes, once each", () => {
  const st = new E.Store();
  const r = {id: "q1", question: "What does gain do?", choices: ["Sets input level", "Pans", "Mutes", "EQ"], answer_index: 0, chosen: 2, explanation: "Gain sets the input level."};
  new E.Modules(st).update("live", {my_notes: "My mic list."});
  assert.deepEqual(E.quizToNotes(st, "live", r, "Think of it as the volume at the door."), {added: true, name: new E.Modules(st).get("live").name});
  const notes = new E.Modules(st).get("live").my_notes;
  assert.match(notes, /^My mic list\.\n\n## Quiz: What does gain do\?\n\nAnswer: Sets input level\nI picked: Mutes\n\nGain sets the input level\.\n\nThink of it as the volume at the door\.\n$/);
  assert.equal(E.quizToNotes(st, "live", r).added, false);
  const a = new E.Assignments(st).add({title: "Gig report", brief: "Report.", module: "live"});
  const x = E.quizToNotes(st, E.ASSIGNMENT_PREFIX + a.id, Object.assign({}, r, {chosen: 0}));
  assert.deepEqual(x, {added: true, name: "Gig report"});
  const an = new E.Assignments(st).get(a.id).notes;
  assert.match(an, /## Quiz: What does gain do\?/);
  assert.ok(!/I picked/.test(an));
});

test("quiz results carry the question so it can be saved", async () => {
  const store = new E.Store();
  const bank = new E.QuestionBank(store, "midi"); bank.questions = [q("a", {difficulty: 2})]; bank.save();
  const s = new E.QuizSession(store, null, "midi", 1);
  await s.next();
  const r = s.answer(1, 2);
  assert.equal(r.id, "a"); assert.equal(r.question, "Question a about things?"); assert.deepEqual(r.choices, ["a", "b", "c", "d"]);
  assert.equal(E.quizToNotes(store, "midi", r).added, true);
});

// ------------------------------------------------- teaching it aloud ---

test("reading as written still pauses and stresses like a teacher", () => {
  const plan = E.speechPlan("# Gain staging\n\nSet the **gain** first. Then the fader.\n- Aim for -18 dBFS\n\nNext part.\n[pause]\nDone.");
  assert.deepEqual(plan.map((p) => [p.text, p.key]), [["Gain staging.", true], ["Set the gain first.", true], ["Then the fader.", false],
    ["Aim for -18 decibels full scale", false], ["Next part.", false], ["Done.", false]]);
  assert.equal(plan[0].pause, E.PAUSES.para);       // heading, then a paragraph break
  assert.equal(plan[1].pause, E.PAUSES.key);        // after a key point
  assert.equal(plan[3].pause, E.PAUSES.para);       // list item, then a blank line
  assert.equal(plan[4].pause, E.PAUSES.think);      // [pause] gives time to think
});

test("symbols and short forms are said as words", () => {
  assert.equal(E.spokenWords("At 1 kHz, e.g. a 3 dB cut & 10 ms delay -> 50% wet"),
    "At 1 kilohertz, for example, a 3 decibels cut and 10 milliseconds delay, then 50 percent wet");
});

test("the AI's spoken script becomes segments as each line arrives", () => {
  const r = new E.ScriptReader();
  assert.deepEqual(r.push("So, let's talk about gain.\nKEY: Gain sets the input lev").map((x) => x.text), ["So, let's talk about gain."]);
  const two = r.push("el.\n\n[pause]\n**KEY:** Too much gain clips.\nWhy");
  assert.deepEqual(two.map((x) => [x.text, x.key]), [["Gain sets the input level.", true], ["Too much gain clips.", true]]);
  assert.equal(two[0].pause, E.PAUSES.think);
  assert.deepEqual(r.end().map((x) => x.text), ["Why"]);
  const msgs = E.prompts.spokenLesson("Gain", "text", 2, 3)[1].content;
  assert.match(msgs, /part 2 of 3, so carry on/);
  assert.match(msgs, /KEY:/);
});

test("long text is prepared in parts and prepared lessons are remembered", () => {
  const paras = Array.from({length: 10}, (_, i) => "Paragraph " + i + " " + "x".repeat(900));
  const parts = E.scriptSections(paras.join("\n\n"), 3500);
  assert.ok(parts.length >= 3 && parts.every((p) => p.length <= 5250));
  assert.equal(parts.join("\n\n"), paras.join("\n\n"));
  const st = new E.Store();
  assert.equal(E.cachedScript(st, "T", "body"), null);
  E.cacheScript(st, "T", "body", [{text: "Hi.", key: false, pause: 0}]);
  assert.deepEqual(E.cachedScript(st, "T", "body"), [{text: "Hi.", key: false, pause: 0}]);
  assert.equal(E.cachedScript(st, "T", "body changed"), null);
  for (let i = 0; i < 30; i++) E.cacheScript(st, "T", "b" + i, []);
  assert.equal(Object.keys(st.get("spoken")).length, 25);
});

// ---------------------------------------------------- interactive lessons ---

const step = (n, extra) => Object.assign({teach: "Step " + n + " teaches one idea with a concrete studio example here.", question: "What does step " + n + " say?",
  choices: ["one", "two", "three", "four"], answer_index: 1, explanation: "Because."}, extra);

test("interactive lessons are checked, and broken steps are dropped", () => {
  const out = E.validateLessonSteps({steps: [step(1), step(2, {choices: ["a", "a", "b", "c"]}), step(3, {answer: "C", answer_index: undefined}), step(4, {teach: "short"})], recap: "Recap."});
  assert.equal(out.steps.length, 2);
  assert.equal(out.steps[1].answer_index, 2);
  assert.throws(() => E.validateLessonSteps({steps: [step(1)]}), /at least 2/);
});

test("an interactive lesson asks quick questions between steps", async () => {
  const llm = {chatJson: async (msgs, schema, validate) => {
    assert.match(msgs[1].content, /3 to 5 short steps/);
    return validate({steps: [step(1), step(2), step(3)], recap: "Gain first, then faders."});
  }};
  const m = await E.lessonSteps(llm, {title: "Gig", brief_text: "Brief.", rubric_text: ""}, {name: "Gain", why: "levels"});
  assert.equal(m.shown, 1);
  assert.deepEqual(m.answers, {});
  assert.match(m.content, /### Step 1[\s\S]*\*\*Quick check:\*\* What does step 1 say\?[\s\S]*Answer: two\. Because\.[\s\S]*### Recap/);
  const listen = E.lessonListenText(m);
  assert.match(listen, /Quick question\. What does step 2 say\?\nOption A, one\.[\s\S]*\[pause\]\nThe answer is two/);
  const plan = E.speechPlan(listen);
  assert.ok(plan.some((p) => p.pause === E.PAUSES.think));
  // Saved to notes like any lesson.
  const a = {lessons: {Gain: [m]}};
  assert.equal(E.lessonToNotes(a, "Gain"), 1);
  assert.match(a.notes, /## Lesson: Gain\n\n### Step 1/);
});

// ------------------------------------------------------------ class slides ---

test("pasted slide text is split into slides", () => {
  assert.deepEqual(E.splitSlides("Slide 1: Intro\nWhat is a brand?\n\nSlide 2\nFans\n---\nThird\n12"), ["Intro\nWhat is a brand?", "Fans", "Third"]);
  assert.deepEqual(E.splitSlides("Brand\nidentity\n\n\nWho are your fans?\n"), ["Brand\nidentity", "Who are your fans?"]);
  assert.deepEqual(E.splitSlides("   \n\n"), []);
  assert.equal(E.splitSlides(Array.from({length: 80}, (_, i) => "Slide " + i + "\nx").join("\n")).length, E.MAX_SLIDES);
});

test("Pitch links are recognised", () => {
  assert.ok(E.isPitchUrl("https://pitch.com/v/music-marketing-week-5-abc123"));
  assert.ok(E.isPitchUrl("https://app.pitch.com/app/presentation/x"));
  assert.ok(!E.isPitchUrl("https://notpitch.com/v/x"));
  assert.ok(!E.isPitchUrl("http://pitch.com/v/x"));
  assert.ok(!E.isPitchUrl("pitch.com/v/x"));
});

test("a deck needs slide text and keeps only safe links", () => {
  assert.throws(() => E.newDeck({title: "x", slides: ["", "  "]}), /No slide text/);
  const d = E.newDeck({title: "", source: "javascript:alert(1)", slides: ["Brand", {text: "Fans", remarks: " he said 1000 true fans "}]});
  assert.equal(d.title, "Class slides");
  assert.equal(d.source, "");
  assert.deepEqual(d.slides, [{text: "Brand", remarks: ""}, {text: "Fans", remarks: "he said 1000 true fans"}]);
});

test("slide notes are written a few slides at a time and include class remarks", async () => {
  const seen = [];
  const fake = {chat: async (msgs) => {
    const u = msgs[1].content;
    seen.push(u);
    if (/Key takeaways/.test(u)) return "**Key takeaways:**\n- Fans matter";
    const nums = [...u.matchAll(/^Slide (\d+):/gm)].map((m) => m[1]);
    return nums.map((n) => "## Slide " + n + ": Topic\n**On the slide:** x\nExplained.").join("\n\n");
  }};
  const m = {name: "Music business and marketing", description: "How artists earn and promote."};
  const deck = E.newDeck({title: "Week 5", source: "https://pitch.com/v/week-5", slides: ["One", {text: "Two", remarks: "Teacher: think TikTok"}, "Three", "Four"]});
  const steps = [];
  const block = await E.slideNotes(fake, m, deck, (d, t) => steps.push(d + "/" + t));
  assert.equal(seen.length, 3);  // 2 batches of slides + the overview
  assert.match(seen[0], /^Module: Music business and marketing/);
  assert.match(seen[0], /Slide 2:[\s\S]*My remarks from class:[\s\S]*think TikTok/);
  assert.match(seen[0], /mostly short prompts for discussion/);
  assert.doesNotMatch(seen[0], /Slide 4:/);
  assert.match(seen[1], /Slide 4:/);
  assert.equal(steps.at(-1), "3/3");
  assert.match(block, /^## Class slides: Week 5\n\nSlides: https:\/\/pitch\.com\/v\/week-5\n\n\*\*Key takeaways/);
  assert.match(block, /### Slide 1: Topic[\s\S]*### Slide 4: Topic/);  // headings sit under the class heading
});

test("classes are kept in their module, apart from assignments, and survive a backup", () => {
  const store = new E.Store(E.memoryBackend());
  const mods = new E.Modules(store), key = mods.list()[0].key;
  const deck = E.newDeck({title: "Week 1", source: "https://pitch.com/v/w1", slides: [{text: "Brand", remarks: "fans first"}]});
  E.saveClass(store, key, deck);
  deck.notes = deck.notes_made = "## Class slides: Week 1\n\nNotes.";
  E.saveClass(store, key, deck);
  assert.equal(E.moduleClasses(mods.get(key)).length, 1);
  assert.equal(new E.Assignments(store).list(key).length, 0);
  assert.ok(!E.classNotesEdited(E.getClass(store, key, deck.id)));
  deck.notes += " Mine.";
  assert.ok(E.classNotesEdited(deck));
  // Editing the module elsewhere keeps its classes.
  mods.update(key, {my_notes: "hi"});
  assert.equal(E.getClass(store, key, deck.id).slides[0].remarks, "fans first");
  // Download folder and backup include them.
  const f = E.moduleFiles(store, key).find((x) => /\/Classes\/Week 1\.txt$/.test(x.path));
  assert.ok(f, "class file in the module folder");
  assert.match(f.text, /^# Week 1\n\nSlides: https:\/\/pitch\.com\/v\/w1\n\nNotes\.[\s\S]*### Slide 1\n\nBrand\n\nFrom class: fans first/);
  const backup = JSON.parse(JSON.stringify(E.exportBackup(store)));
  const store2 = new E.Store(E.memoryBackend());
  E.importBackup(store2, backup);
  assert.equal(E.getClass(store2, key, deck.id).title, "Week 1");
  E.removeClass(store, key, deck.id);
  assert.equal(E.moduleClasses(mods.get(key)).length, 0);
  assert.throws(() => E.getClass(store, key, deck.id), /no longer exists/);
});

test("screenshots are read in the order they were taken", () => {
  const files = [{name: "Screenshot 10.png"}, {name: "Screenshot 2.png"}, {name: "screenshot 1.png"}];
  assert.deepEqual(E.sortSlideFiles(files).map((f) => f.name), ["screenshot 1.png", "Screenshot 2.png", "Screenshot 10.png"]);
});

const PADLET_BRIEF = "Composition task 3: Ostinato piece\n\nCriteria:\n1. Compose a 16-bar piece built on an ostinato using Chrome Music Lab Song Maker.\n" +
  "2. Use at least two contrasting textures.\n3. Post a link to your piece on the class Padlet with a 100-word reflection.\n4. Comment on two classmates' Padlet posts.";

test("apps named in a brief are found in the order they appear", () => {
  assert.deepEqual(E.detectTools(PADLET_BRIEF), ["Chrome Music Lab", "Song Maker", "Padlet"]);
  assert.deepEqual(E.detectTools("Write an essay about rhythm."), []);
});

test("a to-do list is made from the brief, with each required app as its own task", async () => {
  const st = new E.Store(), asg = new E.Assignments(st);
  const a = asg.add({title: "Ostinato piece", brief: PADLET_BRIEF, module: "composition"});
  assert.deepEqual(a.todos, []);
  const llm = {chatJson: async (msgs, schema, validate) => {
    assert.match(msgs[1].content, /One task for each criterion/);
    assert.match(msgs[1].content, /each needs its own task: Chrome Music Lab, Song Maker, Padlet/);
    return validate({tasks: [
      {task: "Compose a 16-bar ostinato piece in Song Maker", criterion: "Criterion 1", tool: "Chrome Music Lab"},
      {task: "Use two contrasting textures", criterion: "Criterion 2", tool: "none"},
      {task: "Use two contrasting textures", criterion: "duplicate"},
      "Check the brief and hand in",
    ]});
  }};
  const res = await E.makeTodos(llm, asg, a);
  const saved = asg.get(a.id).todos;
  assert.equal(res.added, saved.length);
  assert.deepEqual(saved.map((t) => t.text), ["Compose a 16-bar ostinato piece in Song Maker", "Use two contrasting textures",
    "Use Padlet as the brief asks (check exactly what to post or make there)", "Check the brief and hand in"]);
  assert.equal(saved[0].tool, "Chrome Music Lab");
  assert.equal(saved[1].tool, "");
  assert.equal(saved[2].tool, "Padlet");
  assert.ok(saved.every((t) => t.id && t.done === false && t.ai === true));
});

test("to-do lists can be ticked, edited, reordered and remade without losing your changes", () => {
  const a = {brief_text: PADLET_BRIEF, todos: []};
  E.mergeTodos(a, [{text: "Task one"}, {text: "Task two"}, {text: "Task three"}]);
  const [one, two, three] = a.todos;
  E.todoOps.toggle(a, one.id);
  E.todoOps.edit(a, two.id, "  Task two, my way ");
  const mine = E.todoOps.add(a, "Ask about the Padlet link");
  assert.equal(mine.tool, "Padlet");
  assert.ok(E.todoOps.move(a, mine.id, -1));
  assert.ok(!E.todoOps.move(a, one.id, -1));
  assert.deepEqual(a.todos.map((t) => t.text), ["Task one", "Task two, my way", "Ask about the Padlet link", "Task three"]);
  assert.deepEqual(E.todoCounts(a), {done: 1, total: 4});
  assert.throws(() => E.todoOps.add(a, "   "), /Type the task/);
  assert.throws(() => E.todoOps.edit(a, one.id, ""), /can't be empty/);
  // Remaking: ticked and hand-made tasks stay, the untouched AI task is replaced.
  const res = E.mergeTodos(a, [{text: "Task one"}, {text: "Brand new task"}]);
  assert.deepEqual(res, {added: 1, kept: 3});
  assert.deepEqual(a.todos.map((t) => t.text), ["Task one", "Task two, my way", "Ask about the Padlet link", "Brand new task"]);
  assert.ok(a.todos[0].done);
  assert.ok(!a.todos.some((t) => t.id === three.id));
  E.todoOps.remove(a, mine.id);
  assert.equal(E.todoOps.clearDone(a), 1);
  assert.deepEqual(a.todos.map((t) => t.text), ["Task two, my way", "Brand new task"]);
});

test("a basic to-do list can be made from the brief without the AI, and is in the export", () => {
  const a = {title: "Ostinato piece", brief_text: PADLET_BRIEF, rubric_text: "", todos: []};
  E.mergeTodos(a, E.todosFromBriefText(a));
  const texts = a.todos.map((t) => t.text);
  assert.equal(texts.length, 5);
  assert.match(texts[0], /^Compose a 16-bar piece/);
  assert.match(texts[2], /class Padlet/);
  assert.equal(a.todos[2].tool, "Padlet");
  assert.equal(a.todos[3].tool, "Padlet");
  assert.match(texts[4], /hand it in/);
  E.todoOps.toggle(a, a.todos[0].id);
  assert.match(E.assignmentMarkdown(a), /## To-do list\n\n- \[x\] Compose a 16-bar[^\n]*\(Chrome Music Lab\)\n- \[ \] Use at least two/);
});

// ------------------------------------------------------- videos and links ---
function resStore() {
  const store = new E.Store(E.memoryBackend());
  const mods = new E.Modules(store);
  const m = mods.add({name: "Live sound", subtopics: ["gain staging", "mic placement"]});
  const asg = new E.Assignments(store);
  const a = asg.add({title: "Festival stage report", brief: "Set up a PA. Post your plan on Padlet.", module: m.key});
  return {store, mods, asg, m, a};
}

test("search links are real search pages, never made-up video addresses", () => {
  const links = E.searchLinks({title: "Gain staging", query: "gain staging live sound explained"});
  assert.deepEqual(links.map((l) => l.site), ["youtube", "wikipedia", "khan", "scholar"]);
  assert.equal(links[0].url, "https://www.youtube.com/results?search_query=gain%20staging%20live%20sound%20explained");
  assert.match(links[1].url, /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?search=Gain%20staging$/);
  const {m} = resStore();
  const r = E.moduleResources(m);
  assert.equal(r.ai, false);
  assert.deepEqual(r.topics.map((t) => t.query), ["Live sound gain staging explained", "Live sound mic placement explained"]);
});

test("AI topics have any links stripped, and per-task searches stick to unchanged tasks", async () => {
  const {store, asg, a} = resStore();
  E.mergeTodos(a, [{text: "Draw the PA signal chain"}, {text: "Post your plan on Padlet", tool: "Padlet"}]);
  asg.save(a);
  let prompt = "";
  const llm = {chatJson: async (msgs, schema, validate) => { prompt = msgs[1].content; return validate({
    topics: [{title: "PA systems", query: "PA system setup explained https://youtu.be/fake123", why: "You set one up."},
      {title: "Signal flow", query: "live sound signal flow tutorial"}, {title: "x", query: "y"}],
    tasks: [{n: 1, query: "how to draw a PA signal flow diagram"}, {n: 9, query: "nonsense task number"}]}); }};
  const res = await E.suggestAssignmentResources(llm, store, a.id);
  assert.match(prompt, /1\. Draw the PA signal chain/);
  assert.match(prompt, /Do NOT write any links/);
  assert.equal(res.tasks, 1);
  const saved = asg.get(a.id), r = E.assignmentResources(saved);
  assert.equal(r.ai, true);
  assert.deepEqual(r.topics.map((t) => t.query), ["PA system setup explained", "live sound signal flow tutorial"]);
  const [t1, t2] = saved.todos;
  assert.equal(E.taskQuery(t1), "how to draw a PA signal flow diagram");
  assert.equal(E.taskQuery(t2), "how to post your plan on Padlet");
  E.todoOps.edit(saved, t1.id, "Draw the stage plot");
  assert.equal(E.taskQuery(saved.todos[0]), "how to draw the stage plot");
  E.resetResourceTopics(store, {kind: "assignment", id: a.id});
  assert.equal(E.assignmentResources(asg.get(a.id)).ai, false);
});

test("saved links: add, edit, delete, and unsafe addresses refused", () => {
  const {store, mods, m} = resStore();
  const owner = {kind: "module", id: m.key};
  const l = E.linkOps.add(store, owner, {url: "www.youtube.com/watch?v=abcdefghijk", note: "watch from 2:10"});
  assert.equal(l.url, "https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(l.title, "youtube.com");
  assert.throws(() => E.linkOps.add(store, owner, {url: "https://www.youtube.com/watch?v=abcdefghijk"}), /already saved/);
  assert.throws(() => E.linkOps.add(store, owner, {url: "javascript:alert(1)"}), /web address/);
  E.linkOps.update(store, owner, l.id, {url: l.url, title: "Gain staging in 5 minutes", note: ""});
  assert.equal(E.moduleResources(mods.get(m.key)).links[0].title, "Gain staging in 5 minutes");
  assert.match(E.moduleText(mods.get(m.key)), /Gain staging in 5 minutes: https:\/\/www\.youtube\.com\/watch\?v=abcdefghijk/);
  E.linkOps.remove(store, owner, l.id);
  assert.equal(E.moduleResources(mods.get(m.key)).links.length, 0);
});

test("videos and links are in backups, and bad links in a backup are dropped", () => {
  const {store, m, a} = resStore();
  E.linkOps.add(store, {kind: "module", id: m.key}, {url: "https://example.com/eq", title: "EQ guide"});
  E.linkOps.add(store, {kind: "assignment", id: a.id}, {url: "https://example.com/pa", title: "PA guide"});
  const data = JSON.parse(JSON.stringify(E.exportBackup(store)));
  data.modules[m.key].resources.links.push({id: "lbad", url: "javascript:alert(1)", title: "bad"});
  const store2 = new E.Store(E.memoryBackend());
  E.importBackup(store2, data);
  assert.deepEqual(E.moduleResources(new E.Modules(store2).get(m.key)).links.map((l) => l.title), ["EQ guide"]);
  assert.deepEqual(E.assignmentResources(new E.Assignments(store2).get(a.id)).links.map((l) => l.title), ["PA guide"]);
});

test("YouTube key search lists real video ids and explains key problems", async () => {
  let asked = "";
  const ok = async (url) => { asked = url; return fakeResponse(200, {items: [
    {id: {videoId: "dQw4w9WgXcQ"}, snippet: {title: "Gain staging &amp; levels", channelTitle: "Sound Co", publishedAt: "2023-02-01T00:00:00Z"}},
    {id: {channelId: "UCxyz"}, snippet: {title: "a channel"}}]}); };
  const vids = await E.youtubeVideos("KEY", "gain staging explained", ok);
  assert.match(asked, /youtube\/v3\/search\?.*q=gain%20staging%20explained&key=KEY/);
  assert.deepEqual(vids, [{id: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Gain staging & levels", channel: "Sound Co", year: "2023"}]);
  await assert.rejects(E.youtubeVideos("BAD", "x", async () => fakeResponse(400, {error: {errors: [{reason: "keyInvalid"}]}})), /didn't accept your key/);
  await assert.rejects(E.youtubeVideos("K", "x", async () => fakeResponse(403, {error: {errors: [{reason: "quotaExceeded"}]}})), /used up today/);
  const store = new E.Store(E.memoryBackend());
  E.saveYouTubeKey(store, " abc ");
  assert.equal(E.loadYouTubeKey(store), "abc");
  assert.equal(JSON.stringify(E.exportBackup(store)).includes("abc"), false);
});

test("the model you pick for Gemini, Groq or OpenRouter is remembered", () => {
  const st = new E.Store();
  E.saveSettings(st, {provider: "gemini", model: "gemini-flash-latest", apiKey: "k"});
  assert.equal(E.loadSettings(st).model, "gemini-flash-latest");
  E.saveSettings(st, {provider: "groq", model: "qwen-x", apiKey: "g"});
  assert.equal(E.loadSettings(st).model, "qwen-x");
  assert.equal(E.loadSettings(st, "gemini").model, "gemini-flash-latest");
  assert.equal(E.loadSettings(new E.Store(), "gemini").model, E.PROVIDERS.gemini.model);  // nothing saved: suggested
});

test("Gemini model list comes from Google's own list, keeping only models that can chat", async () => {
  let seen;
  const body = {models: [
    {name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent", "countTokens"]},
    {name: "models/gemini-3-flash", supportedGenerationMethods: ["generateContent"]},
    {name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"]},
    {name: "models/some-new-thing", supportedGenerationMethods: ["predict"]},
  ]};
  const out = await E.listModels(settings({provider: "gemini", apiKey: "secret"}), async (url, opts) => {
    seen = [url, opts.headers]; return fakeResponse(200, body); });
  assert.ok(seen[0].startsWith("https://generativelanguage.googleapis.com/v1beta/models"));
  assert.deepEqual(seen[1], {"x-goog-api-key": "secret"});
  assert.deepEqual(out.map((m) => m.id), ["gemini-3-flash", "gemini-flash-latest"]);
});

test("a saved model that's no longer offered is swapped for the nearest one", () => {
  const ids = ["gemini-3-flash", "gemini-3-pro", "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-pro-latest"];
  assert.equal(E.nearestModel("gemini-2.5-flash", ids, "gemini"), "gemini-flash-latest");
  assert.equal(E.nearestModel("gemini-2.5-flash-lite", ids, "gemini"), "gemini-flash-lite-latest");
  assert.equal(E.nearestModel("gemini-2.5-pro", ids, "gemini"), "gemini-pro-latest");
  assert.equal(E.nearestModel("gemini-flash-latest", ids, "gemini"), "gemini-flash-latest");
  assert.equal(E.nearestModel("gemini-2.5-flash", ["gemini-2.0-flash", "gemini-3-flash", "gemini-3-flash-preview"], "gemini"), "gemini-3-flash");
  assert.equal(E.nearestModel("mystery", ["b", "gemini-flash-latest"], "gemini"), "gemini-flash-latest");
});

// ------------------------------------------------------------ teach all ---
const taAssign = () => ({id: "a", title: "A", brief_text: "b", notes: "", concepts: [{name: "One", why: "w"}, {name: "Two", why: "w"}, {name: "Three", why: "w"}],
  lessons: {Two: [{role: "assistant", content: "Lesson two"}]}});

test("teachAllStatus counts concepts that still need a lesson", () => {
  const st = E.teachAllStatus(taAssign());
  assert.equal(st.total, 3); assert.equal(st.taught, 1);
  assert.deepEqual(st.left.map((c) => c.name), ["One", "Three"]);
});

test("teachAll teaches in order, skips taught concepts and retries failures", async () => {
  const a = taAssign(), order = [], states = [], waits = [];
  let fails = 1;
  const res = await E.teachAll(a.concepts, {
    isTaught: (c) => !!(a.lessons[c.name] || []).length,
    teach: async (c) => { order.push(c.name); if (c.name === "Three" && fails-- > 0) throw new Error("bad JSON"); a.lessons[c.name] = [{role: "assistant", content: c.name}]; },
    onStatus: (i, s) => states.push(a.concepts[i].name + ":" + s), sleep: async (s) => waits.push(s), gap: 3});
  assert.deepEqual(order, ["One", "Three", "Three"]);
  assert.deepEqual(res.taught, ["One", "Three"]);
  assert.deepEqual(res.skipped, ["Two"]);
  assert.deepEqual(res.failed, []);
  assert.deepEqual(waits, [3, 5]);  // gap before the 2nd concept, then one retry
  assert.ok(states.includes("Three:retrying") && states.at(-1) === "Three:done");
});

test("teachAll gives up on a concept after its retries and moves on", async () => {
  const a = taAssign();
  const res = await E.teachAll(a.concepts, {isTaught: () => false, sleep: async () => {},
    teach: async (c) => { if (c.name === "One") throw new Error("broken reply"); }});
  assert.deepEqual(res.failed.map((f) => f.name), ["One"]);
  assert.deepEqual(res.taught, ["Two", "Three"]);
});

test("teachAll stops at once on errors that would fail every concept", async () => {
  let calls = 0;
  const res = await E.teachAll(taAssign().concepts, {isTaught: () => false, sleep: async () => {},
    teach: async () => { calls++; throw new E.LLMError("The AI service rejected your key. Copy it again."); }});
  assert.equal(calls, 1);
  assert.match(res.stopped, /rejected your key/);
});

test("teachAll can be cancelled between concepts and resumed", async () => {
  const a = taAssign();
  let stop = false;
  const teach = async (c) => { a.lessons[c.name] = [{role: "assistant", content: c.name}]; stop = true; };
  const isTaught = (c) => !!(a.lessons[c.name] || []).length;
  const r1 = await E.teachAll(a.concepts, {isTaught, teach, cancelled: () => stop, sleep: async () => {}});
  assert.ok(r1.cancelled); assert.deepEqual(r1.taught, ["One"]);
  const r2 = await E.teachAll(a.concepts, {isTaught, teach, sleep: async () => {}});
  assert.deepEqual(r2.taught, ["Three"]); assert.deepEqual(r2.skipped, ["One", "Two"]);
});

test("teachOne falls back to a plain lesson when the step format fails", async () => {
  const replies = [fakeResponse(200, {choices: [{message: {content: "not json"}}]}), fakeResponse(200, {choices: [{message: {content: "not json either"}}]}),
    fakeResponse(200, {choices: [{message: {content: "not json at all"}}]}), fakeResponse(200, {choices: [{message: {content: "A plain lesson."}}]})];
  const llm = new E.LLM(settings(), {fetch: async () => replies.length > 1 ? replies.shift() : replies[0], sleep: async () => {}});
  const msg = await E.teachOne(llm, taAssign(), {name: "One", why: "w"});
  assert.equal(msg.role, "assistant");
  assert.ok(!msg.steps);
  assert.equal(msg.content, "A plain lesson.");
});

test("clearing the notes lets lessons be added again", () => {
  const a = taAssign();
  a.lessons.One = [{role: "assistant", content: "Lesson one"}];
  a.lessons.Two = [{role: "assistant", content: "Lesson two"}, {role: "user", content: "Why?"}, {role: "assistant", content: "Because."}];
  a.notes = "";
  assert.deepEqual(E.allLessonsToNotes(a), ["One", "Two"]);
  assert.ok(E.allLessonsSaved(a));
  a.notes = "";  // cleared by hand
  assert.ok(!E.lessonSaved(a, "One") && !E.allLessonsSaved(a));
  assert.deepEqual(E.allLessonsToNotes(a), ["One", "Two"]);
  assert.match(a.notes, /^## Lesson: One\n\nLesson one\n\n## Lesson: Two\n\nLesson two\n\nQ: Why\?\n\nBecause\.\n$/);
  // Deleting one lesson from the notes makes just that one addable, back in its place.
  a.notes = a.notes.replace("## Lesson: One\n\nLesson one\n\n", "My thoughts.\n\n");
  assert.ok(!E.lessonSaved(a, "One") && E.lessonSaved(a, "Two"));
  assert.deepEqual(E.allLessonsToNotes(a), ["One"]);
  assert.match(a.notes, /^My thoughts\.\n\n## Lesson: One\n\nLesson one\n\n## Lesson: Two/);
  // A small tidy-up of saved text doesn't make it look unsaved while its heading is there.
  a.notes = a.notes.replace("Lesson two", "Lesson two (tidied)");
  assert.ok(E.lessonSaved(a, "Two"));
  // Adding again anyway puts a second copy right after the first.
  assert.equal(E.lessonToNotes(a, "One", {again: true}), 1);
  assert.equal((a.notes.match(/## Lesson: One\n/g) || []).length, 2);
  assert.ok(a.notes.lastIndexOf("## Lesson: One") < a.notes.indexOf("## Lesson: Two"));
});

test("follow-ups go under their own lesson and step, not at the bottom", () => {
  const m = {role: "assistant", content: E.lessonStepsMarkdown({steps: [step(1), step(2), step(3)], recap: "Recap."}),
    steps: [step(1), step(2), step(3)], recap: "Recap.", shown: 1, answers: {}};
  const a = taAssign();
  a.notes = "My own note";
  a.lessons.One = [m];
  a.lessons.Two = [{role: "assistant", content: "Lesson two"}];
  E.allLessonsToNotes(a);
  // Asked while on step 1, then while on step 2, then after the recap.
  a.lessons.One.push({role: "user", content: "Step one doubt?", step: 0}, {role: "assistant", content: "Answer one.", step: 0});
  a.lessons.One.push({role: "user", content: "Step two doubt?", step: 1}, {role: "assistant", content: "Answer two.", step: 1});
  assert.ok(!E.lessonSaved(a, "One") && E.lessonPartlySaved(a, "One") && !E.allLessonsSaved(a));
  assert.deepEqual(E.allLessonsToNotes(a), ["One"]);
  a.lessons.One.push({role: "user", content: "Another on step one?", step: 0}, {role: "assistant", content: "Answer three.", step: 0});
  a.lessons.One.push({role: "user", content: "Old style, no step?"}, {role: "assistant", content: "Answer four."});
  assert.equal(E.lessonToNotes(a, "One"), 4);
  const n = a.notes, at = (s) => { const i = n.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at("My own note") < at("## Lesson: One"));
  assert.ok(at("### Step 1") < at("Q: Step one doubt?") && at("Answer one.") < at("Q: Another on step one?") && at("Answer three.") < at("### Step 2"));
  assert.ok(at("### Step 2") < at("Q: Step two doubt?") && at("Answer two.") < at("### Step 3"));
  assert.ok(at("### Recap") < at("Q: Old style, no step?") && at("Answer four.") < at("## Lesson: Two"));
  assert.equal(n.indexOf("(continued)"), -1);
  assert.ok(E.lessonSaved(a, "One") && E.allLessonsSaved(a));
  // Clearing and adding again rebuilds the lesson with each follow-up in place.
  a.notes = "";
  E.allLessonsToNotes(a);
  assert.equal(a.notes, n.replace(/^My own note\n\n/, ""));
});

test("notes saved the old way (follow-ups at the bottom) still count as saved", () => {
  const a = taAssign();
  a.lessons.One = [{role: "assistant", content: "Lesson one"}, {role: "user", content: "Why?"}, {role: "assistant", content: "Because."}];
  a.lessons.Two = [{role: "assistant", content: "Lesson two"}];
  a.saved_lessons = {One: 3, Two: 1};
  a.notes = "## Lesson: One\n\nLesson one\n\n## Lesson: Two\n\nLesson two\n\n## Lesson: One (continued)\n\nQ: Why?\n\nBecause.\n";
  assert.ok(E.allLessonsSaved(a));
  assert.deepEqual(E.allLessonsToNotes(a), []);
  // A new follow-up goes into the first section, not after the old "continued" one.
  a.lessons.One.push({role: "user", content: "And?"}, {role: "assistant", content: "Also this."});
  E.lessonToNotes(a, "One");
  assert.ok(a.notes.indexOf("Q: And?") < a.notes.indexOf("## Lesson: Two"));
});

test("allLessonsToNotes saves every lesson in concept order, once", () => {
  const a = taAssign();
  a.lessons.Three = [{role: "assistant", content: "Lesson three"}];
  a.lessons.One = [{role: "assistant", content: "Lesson one"}];
  a.notes = "My own note\n";
  assert.ok(!E.allLessonsSaved(a));
  assert.deepEqual(E.allLessonsToNotes(a), ["One", "Two", "Three"]);
  assert.ok(a.notes.startsWith("My own note"));
  assert.ok(a.notes.indexOf("## Lesson: One") < a.notes.indexOf("## Lesson: Two") && a.notes.indexOf("## Lesson: Two") < a.notes.indexOf("## Lesson: Three"));
  assert.ok(E.allLessonsSaved(a));
  assert.deepEqual(E.allLessonsToNotes(a), []);  // pressing again adds nothing
  assert.match(E.allLessonsListenText(a), /# One[\s\S]*# Two[\s\S]*# Three/);
});

test("topics divide a module into tabs that can be added, renamed, reordered and deleted", () => {
  const store = new E.Store(E.memoryBackend());
  const mods = new E.Modules(store), key = "music-business";
  assert.deepEqual(E.moduleTopics(mods.get(key)), []);  // modules saved before topics have none and still work
  const a = E.addTopic(store, key, {name: "Copyright", description: "Who owns what"});
  const added = E.addTopics(store, key, ["Royalties", "copyright", {name: "Marketing"}]);
  assert.deepEqual(added.map((t) => t.name), ["Royalties", "Marketing"]);  // "copyright" is already there
  assert.throws(() => E.addTopic(store, key, {name: "ROYALTIES"}), /already has a topic/);
  assert.throws(() => E.addTopic(store, key, {name: "  "}), /name/);
  assert.equal(E.moveTopic(store, key, added[1].id, -1), 1);
  assert.deepEqual(E.moduleTopics(mods.get(key)).map((t) => t.name), ["Copyright", "Marketing", "Royalties"]);
  assert.equal(E.moveTopic(store, key, a.id, -1), 0);  // already first: stays put
  E.updateTopic(store, key, a.id, {name: "Copyright basics", notes: "My notes"});
  assert.throws(() => E.updateTopic(store, key, a.id, {name: "marketing"}), /already has a topic/);
  // Other module edits keep the topics.
  mods.update(key, {my_notes: "hi", subtopics: ["x"]});
  assert.equal(E.getTopic(store, key, a.id).notes, "My notes");
  E.removeTopic(store, key, added[0].id);
  assert.deepEqual(E.moduleTopics(mods.get(key)).map((t) => t.name), ["Copyright basics", "Marketing"]);
  assert.throws(() => E.getTopic(store, key, added[0].id), /no longer exists/);
});

test("a topic has its own key concepts and lessons, which can move between topics", () => {
  const store = new E.Store(E.memoryBackend()), key = "composition";
  const [t1, t2] = E.addTopics(store, key, ["Melody", "Harmony"]);
  const t = E.getTopic(store, key, t1.id);
  assert.equal(E.addTopicConcepts(t, ["Motifs", {name: "Contour", why: "shape"}, "motifs"]), 2);
  t.lessons = {Motifs: [{role: "assistant", content: "A motif is a short idea."}]};
  t.saved_lessons = {Motifs: 0};
  assert.equal(E.lessonToNotes(t, "Motifs"), 1);  // the assignment lesson helpers work on topics
  assert.match(t.notes, /## Lesson: Motifs\n\nA motif is a short idea\./);
  assert.equal(E.teachAllStatus(t).left.map((c) => c.name).join(), "Contour");
  E.saveTopic(store, key, t);
  E.moveTopicConcept(store, key, t1.id, t2.id, "Motifs");
  const a = E.getTopic(store, key, t1.id), b = E.getTopic(store, key, t2.id);
  assert.deepEqual(a.concepts.map((c) => c.name), ["Contour"]);
  assert.equal(a.lessons.Motifs, undefined);
  assert.equal(b.lessons.Motifs[0].content, "A motif is a short idea.");
  assert.ok(!E.lessonSaved(b, "Motifs"));  // its notes stayed in Melody, so Harmony offers to save it
  // Moving into a topic that already has it changes nothing.
  const b2 = E.getTopic(store, key, t2.id); E.addTopicConcepts(b2, ["Contour"]); E.saveTopic(store, key, b2);
  assert.throws(() => E.moveTopicConcept(store, key, t1.id, t2.id, "Contour"), /already has the concept/);
  assert.deepEqual(E.getTopic(store, key, t1.id).concepts.map((c) => c.name), ["Contour"]);
  const taken = E.takeTopicConcept(b2, "Contour");
  assert.equal(taken.concept.name, "Contour");
});

test("notes and assignment concepts can be moved into a topic", () => {
  const store = new E.Store(E.memoryBackend()), key = "midi", mods = new E.Modules(store);
  const [t] = E.addTopics(store, key, ["Messages"]);
  mods.update(key, {my_notes: "Intro.\n\nNote On starts a note.\n\nOther stuff."});
  const notes = mods.get(key).my_notes, s = notes.indexOf("Note On"), e = notes.indexOf("Other");
  const left = E.moveNotesToTopic(store, key, t.id, s, e);
  assert.equal(left, "Intro.\n\nOther stuff.");
  assert.equal(mods.get(key).my_notes, left);
  assert.equal(E.getTopic(store, key, t.id).notes, "Note On starts a note.\n");
  assert.throws(() => E.moveNotesToTopic(store, key, t.id, 3, 3), /Select/);
  E.addToTopicNotes(store, key, t.id, "Class notes here", "Class: Week 1");
  assert.match(E.getTopic(store, key, t.id).notes, /a note\.\n\n## Class: Week 1\n\nClass notes here\n$/);
  const asg = new E.Assignments(store);
  const a = asg.add({title: "MIDI report", brief: "Explain MIDI messages.", module: key});
  a.concepts = [{name: "Note On", why: "starts notes"}];
  a.lessons = {"Note On": [{role: "assistant", content: "Lesson text"}]};
  asg.save(a);
  E.copyConceptToTopic(store, a.id, t.id, "Note On");
  const tp = E.getTopic(store, key, t.id);
  assert.equal(tp.concepts[0].why, "starts notes");
  assert.equal(tp.lessons["Note On"][0].content, "Lesson text");
  assert.equal(asg.get(a.id).concepts.length, 1);  // copied, not moved
  assert.throws(() => E.copyConceptToTopic(store, a.id, t.id, "Note On"), /already has/);
});

test("topics are in the module's folder download and survive a backup, and old backups keep them", () => {
  const store = new E.Store(E.memoryBackend()), key = "live";
  const [t] = E.addTopics(store, key, [{name: "Feedback", description: "Stopping howl"}]);
  const tp = E.getTopic(store, key, t.id);
  E.addTopicConcepts(tp, [{name: "Ringing out", why: "find the frequencies"}]);
  tp.lessons = {"Ringing out": [{role: "assistant", content: "Turn up slowly.", steps: [], recap: ""}]};
  tp.notes = "Watch the monitors.";
  E.saveTopic(store, key, tp);
  const f = E.moduleFiles(store, key).find((x) => /\/Topics\/01 Feedback\.txt$/.test(x.path));
  assert.ok(f, "topic file in the module folder");
  assert.match(f.text, /^# Feedback\n\nStopping howl\n\n## Key concepts\n\n- Ringing out: find the frequencies\n\n## My notes\n\nWatch the monitors\.[\s\S]*Lessons not yet in my notes[\s\S]*Turn up slowly\./);
  assert.match(E.moduleText(new E.Modules(store).get(key)), /## Topics\n\n- Feedback: Stopping howl/);
  const backup = JSON.parse(JSON.stringify(E.exportBackup(store)));
  const store2 = new E.Store(E.memoryBackend());
  E.importBackup(store2, backup);
  const back = E.getTopic(store2, key, t.id);
  assert.equal(back.notes, "Watch the monitors.");
  assert.equal(back.lessons["Ringing out"][0].content, "Turn up slowly.");
  // A backup made before topics existed doesn't wipe the topics in this browser.
  delete backup.modules[key].topics;
  E.importBackup(store2, backup);
  assert.equal(E.moduleTopics(new E.Modules(store2).get(key)).length, 1);
  // Junk in a backup is cleaned up.
  backup.modules[key].topics = [{name: "A"}, {name: "a"}, null, {nope: 1}, {name: "B", concepts: [{name: "C"}, 5], lessons: {C: [{role: "x"}, {role: "user", content: "q"}]}}];
  E.importBackup(store2, backup);
  const ts = E.moduleTopics(new E.Modules(store2).get(key));
  assert.deepEqual(ts.map((x) => x.name), ["A", "B"]);
  assert.deepEqual(ts[1].lessons.C, [{role: "user", content: "q"}]);
});

test("the AI suggests topics and key concepts, and teaches a topic's concept", async () => {
  const store = new E.Store(E.memoryBackend()), key = "music-business";
  E.addTopics(store, key, ["Royalties"]);
  let prompt = "";
  const llm = {chatJson: async (msgs, schema, validate) => {
    prompt = msgs[1].content;
    if (schema.properties.topics) return validate({topics: [{name: "Royalties"}, {name: "Copyright", description: "Owning songs"}, {name: "copyright"}, "Branding"]});
    if (schema.properties.concepts) return validate({concepts: [{name: "PRS", why: "collects"}, {name: "PPL", why: "recordings"}]});
    return validate({steps: [1, 2].map((i) => ({teach: "Step " + i + " teaches one idea with a concrete example from the music industry.", question: "Which body collects royalty number " + i + "?", choices: ["PRS for Music", "The BPI", "Spotify", "A record shop"], answer_index: 0, explanation: "PRS collects for songwriters."})), recap: "r"});
  }};
  const sugg = await E.suggestTopics(llm, store, key);
  assert.deepEqual(sugg.map((t) => t.name), ["Copyright", "Branding"]);  // ones you have are left out
  assert.match(prompt, /Topics they already have \(don't repeat these\): Royalties/);
  const m = new E.Modules(store).get(key), t = E.moduleTopics(m)[0];
  const cs = await E.suggestTopicConcepts(llm, m, t);
  assert.equal(cs.length, 2);
  assert.match(prompt, /Module: Music business and marketing\n[\s\S]*Topic: Royalties/);
  const subject = E.topicSubject(m, t);
  const lesson = await E.lessonSteps(llm, subject, cs[0]);
  assert.equal(lesson.steps.length, 2);
  assert.match(prompt, /Topic: Royalties[\s\S]*how it applies to this topic of my module/);
  assert.doesNotMatch(prompt, /Assignment:|this assignment/);
  assert.match(E.prompts.followup(subject, cs[0], [], "why?")[0].content, /in the topic "Royalties" of the module "Music business and marketing"/);
  assert.match(E.prompts.learn(subject, cs[0])[1].content, /to show I understand it/);
});

// A zip with deflate-compressed entries, like PowerPoint writes.
async function deflatedZip(files) {
  const zlib = await import("node:zlib");
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const u16 = (v) => [v & 0xFF, (v >>> 8) & 0xFF], u32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
  for (const [path, text] of Object.entries(files)) {
    const name = enc.encode(path), raw = enc.encode(text), data = new Uint8Array(zlib.deflateRawSync(raw)), crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const common = [...u16(20), ...u16(0), ...u16(8), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(raw.length), ...u16(name.length), ...u16(0)];
    const local = new Uint8Array([...u32(0x04034b50), ...common]);
    parts.push(local, name, data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
    offset += local.length + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0), n = Object.keys(files).length;
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(n), ...u16(n), ...u32(size), ...u32(offset), ...u16(0)]);
  return new Uint8Array(Buffer.concat(parts.concat(central, [end])));
}

test("class slides can be read from a PowerPoint file, in order, with speaker notes", async () => {
  const P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="r" xmlns:p="p"';
  const sp = (text, ph) => "<p:sp><p:nvSpPr><p:nvPr>" + (ph ? '<p:ph type="' + ph + '"/>' : "") + "</p:nvPr></p:nvSpPr><p:txBody>" +
    text.map((t) => "<a:p><a:r><a:t>" + t + "</a:t></a:r></a:p>").join("") + "</p:txBody></p:sp>";
  const rel = (list) => "<Relationships>" + list.map((r) => '<Relationship Id="' + r[0] + '" Type="http://x/relationships/' + r[1] + '" Target="' + r[2] + '"/>').join("") + "</Relationships>";
  const zip = await deflatedZip({
    "ppt/presentation.xml": "<p:presentation " + P + '><p:sldIdLst><p:sldId id="256" r:id="rId9"/><p:sldId id="257" r:id="rId8"/><p:sldId id="258" r:id="rId7"/></p:sldIdLst></p:presentation>',
    "ppt/_rels/presentation.xml.rels": rel([["rId7", "slide", "slides/slide3.xml"], ["rId8", "slide", "slides/slide1.xml"], ["rId9", "slide", "/ppt/slides/slide2.xml"]]),
    "ppt/slides/slide2.xml": "<p:sld " + P + "><p:cSld><p:spTree>" + sp(["Week 5 &amp; royalties"], "title") + sp(["12"], "sldNum") + "</p:spTree></p:cSld></p:sld>",
    "ppt/slides/_rels/slide2.xml.rels": rel([["rId1", "notesSlide", "../notesSlides/notesSlide1.xml"]]),
    "ppt/notesSlides/notesSlide1.xml": "<p:notes " + P + "><p:cSld><p:spTree>" + sp([""], "sldImg") + sp(["Ask who owns the master"], "body") + sp(["12"], "sldNum") + "</p:spTree></p:cSld></p:notes>",
    "ppt/slides/slide1.xml": "<p:sld " + P + "><p:cSld><p:spTree>" + sp(["Who gets paid?", "Songwriters", "Labels"]) + "</p:spTree></p:cSld></p:sld>",
    "ppt/slides/slide3.xml": "<p:sld " + P + ' show="0"><p:cSld><p:spTree>' + sp(["Hidden"]) + "</p:spTree></p:cSld></p:sld>",
  });
  const texts = await E.readPptx(zip);
  assert.deepEqual(texts, ["Week 5 & royalties\nSpeaker notes: Ask who owns the master", "Who gets paid?\nSongwriters\nLabels"]);
  await assert.rejects(() => E.readPptx(new Uint8Array([1, 2, 3])), /not a zip/);
  // A file chosen in the Classes section goes through the same reader.
  const file = {name: "Week 5.pptx", type: "", arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength)};
  assert.equal((await E.readSlideFiles([file])).length, 2);
  await assert.rejects(() => E.readSlideFiles([{name: "old.key", type: ""}]), /Save it as \.pptx/);
});

test("class slides attached to an assignment reach the AI and move with the module", () => {
  const store = new E.Store(E.memoryBackend());
  const mods = new E.Modules(store), [k1, k2] = mods.list().map((m) => m.key);
  const w1 = E.newDeck({title: "Week 1", slides: [{text: "Brand", remarks: "fans first"}]});
  const w2 = E.newDeck({title: "Week 2", slides: ["Royalties"]});
  E.saveClass(store, k1, w1); E.saveClass(store, k1, w2);
  const asg = new E.Assignments(store), a = asg.add({title: "Essay", brief: "Write about fans.", module: k1});
  assert.equal(E.prompts.brief(asg.get(a.id)).includes("Class slides"), false);
  asg.save(E.linkClass(asg.get(a.id), w1.id));
  let got = asg.get(a.id);
  assert.deepEqual(got.linked_classes.map((d) => d.title), ["Week 1"]);
  assert.match(E.prompts.brief(got), /Class "Week 1":\n"""\nSlide 1: Brand\nFrom class: fans first/);
  assert.match(E.prompts.todos(got, [])[1].content, /background, not extra requirements/);
  // The notes are used once they're made, and always the latest ones.
  w1.notes = "## Class slides: Week 1\n\nFans come first in a brand.";
  E.saveClass(store, k1, w1);
  got = asg.get(a.id);
  assert.match(E.prompts.brief(got), /Fans come first in a brand/);
  assert.match(E.assignmentMarkdown(got), /## Class slides\n\n- Week 1/);
  // Not stored on the assignment itself.
  assert.equal("linked_classes" in (store.get("assignments", {})[a.id]), false);
  // A deleted class drops out; unlinking works.
  asg.save(E.linkClass(asg.get(a.id), w2.id));
  E.removeClass(store, k1, w2.id);
  assert.deepEqual(asg.get(a.id).linked_classes.map((d) => d.title), ["Week 1"]);
  asg.save(E.unlinkClass(asg.get(a.id), w1.id));
  assert.equal(asg.get(a.id).linked_classes.length, 0);
  // Moving to another module clears links to the old module's classes.
  asg.save(E.linkClass(asg.get(a.id), w1.id));
  asg.move(a.id, k2);
  assert.deepEqual(asg.get(a.id).class_ids, []);
});
