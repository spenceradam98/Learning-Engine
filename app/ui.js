// Draws the page and wires up the buttons. All the logic lives in engine.js.
import * as E from "./engine.js";
import * as M from "./media.js";
import * as O from "./office.js";
import * as DE from "./deck-editor.js";

const $ = (id) => document.getElementById(id);
const LETTERS = "ABCD";
const store = new E.Store(window.localStorage);
let SETTINGS = E.loadSettings(store), QUIZ = null, ASSIGN = null, MODELS = null, MOD = null;
// Which list of modules the Modules screen shows: "college" (the Modules tab) or "personal" (the My learning tab).
let SECTION = E.COLLEGE_SECTION;
const assignments = new E.Assignments(store), modules = new E.Modules(store);
// Shows "busy, trying again" while the AI client retries, so nothing looks frozen.
function onRetry(n, total, wait) {
  const b = $("busy-note");
  if (!n) { b.classList.add("hidden"); return; }
  b.textContent = "The AI is busy or asked us to wait. Trying again" + (wait ? " in " + Math.round(wait) + " seconds" : "") +
    " (" + n + " of " + total + ")...";
  b.classList.remove("hidden");
}
function onProgress(text, frac) {
  const b = $("busy-note");
  if (frac != null && frac >= 1) { b.classList.add("hidden"); return; }
  b.textContent = text + (frac != null ? " " + Math.round(frac * 100) + "%" : "");
  b.classList.remove("hidden");
}
// One AI client for the whole page, so Automatic remembers which option worked.
let LLM_CACHE = null, LLM_FOR = "";
function llm() {
  const sig = JSON.stringify(SETTINGS);
  if (!LLM_CACHE || LLM_FOR !== sig) { LLM_CACHE = E.makeLLM(SETTINGS, {onRetry, onProgress, store}); LLM_FOR = sig; }
  return LLM_CACHE;
}

// ---------------------------------------------------------------- helpers ---
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
}
// Tiny, safe Markdown: escapes everything first, then adds headings, bold, italics, code and lists.
function md(text) {
  const lines = esc(text).split("\n");
  let html = "", list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/(^|\W)\*(?!\s)(.+?)\*(?=\W|$)/g, "$1<i>$2</i>");
  const close = () => { if (list) { html += "</" + list + ">"; list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^\s*#{1,6}\s+(.*)/))) { close(); html += "<h3>" + inline(m[1]) + "</h3>"; }
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list !== "ul") { close(); html += "<ul>"; list = "ul"; } html += "<li>" + inline(m[1]) + "</li>"; }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== "ol") { close(); html += "<ol>"; list = "ol"; } html += "<li>" + inline(m[1]) + "</li>"; }
    else if (!line.trim()) close();
    else { close(); html += "<p>" + inline(line) + "</p>"; }
  }
  close();
  return html;
}
function note(el, kind, text) { el.innerHTML = '<div class="note ' + kind + '">' + esc(text) + "</div>"; }
function thinking(el) { el.innerHTML = '<p class="thinking"></p>'; }
function busy(btn, on) { if (btn) btn.disabled = on; }
function safe(fn) {
  return async (...a) => {
    try { return await fn(...a); } catch (e) { console.error(e); showBanner("bad", e.message); }
  };
}
function showBanner(kind, text, actionLabel, action) {
  const b = $("banner");
  b.innerHTML = '<div class="note ' + kind + '">' + esc(text) +
    (actionLabel ? ' <button class="btn secondary" id="banner-act">' + esc(actionLabel) + "</button>" : "") + "</div>";
  if (actionLabel) $("banner-act").onclick = () => { b.innerHTML = ""; action(); };
}
function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], {type: type || "text/plain"}));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function needAI() {
  if (E.isConfigured(SETTINGS)) return false;
  showTab("settings");
  note($("set-msg"), "warn", "First add your free AI key here, then try again.");
  return true;
}

function listenTitle(el) {
  const sec = el.closest("section"), h = el.closest(".card") && el.closest(".card").querySelector("h2, h3");
  return (h && h.textContent.trim()) || (sec && sec.id === "tab-quiz" ? "Explanation" : "Reading aloud");
}
// Streams AI text into `el` as it's written. Returns the full text, or null on error.
async function streamTo(makeIter, el, append) {
  const box = document.createElement("div");
  box.className = "thinking";
  if (!append) el.innerHTML = "";
  el.appendChild(box);
  let text = "";
  try {
    for await (const chunk of makeIter()) {
      text += chunk;
      box.className = "out";
      box.innerHTML = md(text);
    }
    box.className = "out";
    box.innerHTML = md(text);
    if (Speech.supported && text.trim()) {
      const b = document.createElement("button");
      b.className = "btn secondary listen"; b.textContent = "▶ Listen";
      b.onclick = () => Speech.play(listenTitle(el), text);
      box.appendChild(b);
    }
    return text;
  } catch (e) {
    box.className = "";
    note(box, "bad", text ? "Stopped part way: " + e.message : e.message);
    return null;
  }
}

// ------------------------------------------------------------------- tabs ---
function showTab(name) {
  // "My learning" is the Modules screen showing your own modules instead of your college ones.
  if (name === "learn" || name === "assign") SECTION = name === "learn" ? E.PERSONAL_SECTION : E.COLLEGE_SECTION;
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  const shown = name === "learn" ? "assign" : name;
  document.querySelectorAll("main > section").forEach((s) => s.classList.toggle("hidden", s.id !== "tab-" + shown));
  if (name === "quiz") { loadToday(); loadTopics(); }
  if (name === "review") loadReview();
  if (name === "generate") loadTopics();
  if (name === "assign" || name === "learn") loadModules();
  if (name === "settings") { fillSettings(); fillThemes(); fillSpeech(); fillPixabay(); }
  if (name === "slides") slidesHome();
}
$("nav").addEventListener("click", (e) => { if (e.target.dataset.tab) showTab(e.target.dataset.tab); });

function showStatus() {
  $("ai").textContent = !E.isConfigured(SETTINGS) ? "AI: not set up yet" : SETTINGS.keyless ? "AI: " + SETTINGS.label
    : "AI: " + (SETTINGS.provider === "local" ? "local model" : SETTINGS.model);
}

// --------------------------------------------------------- today & topics ---
function loadToday() {
  const s = E.stats(store);
  $("st-streak").textContent = s.streak;
  $("st-today").textContent = s.answeredToday;
  $("st-due").textContent = s.dueTotal;
  $("st-due-list").innerHTML = s.due.length
    ? '<p class="muted">Spaced review brings back questions just before you\'d forget them. Questions you miss come back today; ones you get right come back after 1, 3, 7, 14 then 30 days.</p>' +
      s.due.map((r) => '<div class="list-item"><div>' + esc(r.name) + ' <span class="pill">' + r.due + ' due</span></div><button class="btn secondary" data-review="' + esc(r.key) + '">Review now</button></div>').join("")
    : '<p class="muted">' + (s.studiedToday ? "Nothing due for review. Nice work today." : "Nothing due for review. Take a quiz to keep your streak going.") + "</p>";
}
$("st-due-list").addEventListener("click", (e) => { if (e.target.dataset.review) startQuiz(e.target.dataset.review, "review"); });

function topicRows() {
  return E.allTopicKeys(store).map((key) => {
    const info = E.topicInfo(store, key);
    return Object.assign({key, name: info.name, personal: !!info.personal, questions: new E.QuestionBank(store, key).length}, new E.Progress(store, key).totals());
  });
}
function loadTopics() {
  const rows = topicRows();
  const opts = (list) => list.map((t) => '<option value="' + esc(t.key) + '">' + esc(t.name) + "</option>").join("");
  const isAsg = (t) => t.key.startsWith(E.ASSIGNMENT_PREFIX);
  const mods = rows.filter((t) => !isAsg(t) && !t.personal), mine = rows.filter((t) => !isAsg(t) && t.personal), asg = rows.filter(isAsg);
  for (const sel of [$("quiz-topic"), $("gen-topic")]) {
    const keep = sel.value;
    sel.innerHTML = '<optgroup label="Modules">' + opts(mods) + "</optgroup>" + (mine.length ? '<optgroup label="My learning">' + opts(mine) + "</optgroup>" : "") +
      (asg.length ? '<optgroup label="Assignments">' + opts(asg) + "</optgroup>" : "");
    if (keep && rows.some((t) => t.key === keep)) sel.value = keep;
  }
  $("topics-table").innerHTML = "<table><tr><th>Topic</th><th>Questions</th><th>Level</th><th>Answered</th><th>Accuracy</th></tr>" +
    rows.map((t) => "<tr><td>" + esc(t.name) + "</td><td>" + t.questions + "</td><td>" + t.difficulty + "/5</td><td>" +
      t.answered + "</td><td>" + (t.answered ? Math.round(t.accuracy * 100) + "%" : "-") + "</td></tr>").join("") + "</table>";
}

// ------------------------------------------------------------------- quiz ---
async function startQuiz(topic, mode) {
  showTab("quiz");
  const msg = $("quiz-setup-msg");
  if (mode !== "review" && needAI()) return;
  const key = topic || $("quiz-topic").value;
  msg.innerHTML = "";
  try {
    if (key.startsWith(E.ASSIGNMENT_PREFIX)) {
      thinking(msg);
      await E.concepts(llm(), assignments, assignments.get(key.slice(E.ASSIGNMENT_PREFIX.length)));
      msg.innerHTML = "";
    }
    const s = new E.QuizSession(store, llm(), key, Math.max(1, Math.min(50, +$("quiz-n").value || 10)), mode);
    if (mode === "review" && !s.length) { note(msg, "good", "Nothing due for review in that topic."); return; }
    QUIZ = {s};
    if (!s.bank.length) note(msg, "warn", "No saved questions yet, so they'll be made as you go.");
    $("quiz-title").textContent = (mode === "review" ? "Review: " : "") + s.info.name;
    $("quiz-box").classList.remove("hidden");
    $("quiz-setup").classList.add("hidden");
    $("today-card").classList.add("hidden");
    nextQuestion();
  } catch (e) { note(msg, "bad", e.message); }
}
async function nextQuestion() {
  const body = $("quiz-body"), s = QUIZ.s;
  thinking(body);
  try {
    const q = await s.next();
    if (!q) return showSummary(s.summary());
    QUIZ.chosen = null;
    $("quiz-meta").textContent = "Question " + (s.results.length + 1) + "/" + s.length + (s.mode === "review" ? " · review" : " · level " + s.difficulty + "/5");
    body.innerHTML = '<p class="muted">' + esc(q.subtopic || "") + "</p><h3>" + esc(q.question) + "</h3>" +
      q.choices.map((c, i) => '<button class="choice" data-i="' + i + '"><b>' + LETTERS[i] + "</b>" + esc(c) + "</button>").join("") +
      '<div id="conf" class="hidden"><label>How sure were you?</label><div class="btns">' +
      '<button class="btn secondary" data-c="1">Guessing</button><button class="btn secondary" data-c="2">Fairly sure</button>' +
      '<button class="btn secondary" data-c="3">Certain</button></div></div><div id="quiz-result"></div>';
  } catch (e) {
    body.innerHTML = "";
    note(body, "bad", e.message);
    body.insertAdjacentHTML("beforeend", '<div class="btns"><button class="btn" id="quiz-retry">Try again</button></div>');
  }
}
$("quiz-body").addEventListener("click", async (e) => {
  const choice = e.target.closest(".choice"), conf = e.target.closest("[data-c]");
  if (!QUIZ) return;
  if (choice && QUIZ.chosen === null) {
    QUIZ.chosen = +choice.dataset.i;
    document.querySelectorAll(".choice").forEach((b) => { b.disabled = true; b.style.opacity = b === choice ? 1 : 0.6; });
    $("conf").classList.remove("hidden");
  } else if (conf && !conf.disabled) {
    document.querySelectorAll("[data-c]").forEach((b) => (b.disabled = true));
    try { showAnswer(QUIZ.s.answer(QUIZ.chosen, +conf.dataset.c)); } catch (err) { note($("quiz-result"), "bad", err.message); }
  } else if (e.target.id === "quiz-next") {
    if (QUIZ.s.finished) showSummary(QUIZ.s.summary()); else nextQuestion();
  } else if (e.target.id === "quiz-retry") nextQuestion();
});
async function showAnswer(r) {
  document.querySelectorAll(".choice").forEach((b, i) => {
    b.style.opacity = 1;
    if (i === r.answer_index) b.classList.add("right");
    else if (i === r.chosen) b.classList.add("wrong");
  });
  $("conf").classList.add("hidden");
  const out = $("quiz-result");
  let html = '<div class="note ' + (r.correct ? "good" : "bad") + '">' + (r.correct ? "Correct! " : "Not quite. ") + esc(r.explanation) + "</div>";
  if (r.change === "up") html += '<div class="note good">Three in a row. Moving up to level ' + r.difficulty + ".</div>";
  if (r.change === "down") html += '<div class="note warn">Dropping to level ' + r.difficulty + " so we can rebuild the basics.</div>";
  html += '<div class="btns" style="margin-top:6px"><button class="btn secondary" id="quiz-note">📝 Add to my notes</button>' +
    (Speech.supported ? '<button class="btn secondary" id="quiz-listen">▶ Listen to the answer</button>' : "") + '</div><div id="quiz-note-msg"></div>';
  html += '<div id="reexplain"></div>';
  out.innerHTML = html;
  const key = QUIZ.s.key;
  let extra = "";
  if ($("quiz-listen")) {
    $("quiz-listen").onclick = () => Speech.play("Quiz answer", r.question + "\n\nThe answer is " + r.choices[r.answer_index] + ".\n\n" + r.explanation);
  }
  $("quiz-note").onclick = () => {
    try {
      flushModNotes();
      const x = E.quizToNotes(store, key, r, extra);
      $("quiz-note").disabled = true;
      $("quiz-note").textContent = "✓ In my notes";
      note($("quiz-note-msg"), "good", (x.added ? "Added to your notes for " : "Already in your notes for ") + x.name + "." +
        (key.startsWith(E.ASSIGNMENT_PREFIX) ? " Find them in the assignment's My notes tab." : " Find them in Modules > " + x.name + "."));
    } catch (e) { note($("quiz-note-msg"), "bad", e.message); }
  };
  if (r.reexplain && E.isConfigured(SETTINGS)) {
    const box = $("reexplain");
    box.innerHTML = "<h3>Let's go over this again</h3>";
    extra = (await streamTo(() => QUIZ.s.reexplain(), box, true)) || "";
  }
  out.insertAdjacentHTML("beforeend", '<div class="btns"><button class="btn" id="quiz-next">' + (QUIZ.s.finished ? "See results" : "Next question") + "</button></div>");
  $("quiz-next").focus();
}
function showSummary(s) {
  $("quiz-meta").textContent = "Finished";
  $("quiz-body").innerHTML = "<h3>You got " + s.correct + "/" + s.answered + " right</h3>" +
    (s.mode === "review" ? "<p>Review done. Missed ones will come back again soon.</p>" : "<p>Level " + s.start_difficulty + " → " + s.end_difficulty + "</p>") +
    (s.weak_spots.length ? "<p>Weakest right now: " + s.weak_spots.map((w) => esc(w.subtopic)).join(", ") + "</p>" : "") +
    '<div class="btns"><button class="btn" id="quiz-again">Done</button>' +
    (s.answered ? '<button class="btn secondary" id="quiz-note-wrong">📝 Add the ones I missed to my notes</button><button class="btn secondary" id="quiz-note-all">📝 Add all ' + s.answered + " to my notes</button>" : "") +
    '</div><div id="quiz-sum-msg"></div>';
  $("quiz-again").onclick = resetQuiz;
  const sess = QUIZ.s, addMany = (list) => {
    try {
      flushModNotes();
      let n = 0, name = "";
      for (const r of list) { const x = E.quizToNotes(store, sess.key, r); if (x.added) n++; name = x.name; }
      note($("quiz-sum-msg"), "good", list.length ? "Added " + n + " question" + (n === 1 ? "" : "s") + " to your notes for " + name + "." +
        (list.length > n ? " " + (list.length - n) + " were already there." : "") : "You didn't miss any. Nice work.");
    } catch (e) { note($("quiz-sum-msg"), "bad", e.message); }
  };
  if ($("quiz-note-all")) {
    $("quiz-note-all").onclick = () => addMany(sess.results);
    $("quiz-note-wrong").onclick = () => addMany(sess.results.filter((r) => !r.correct));
  }
  QUIZ = null;
}
function resetQuiz() {
  QUIZ = null;
  $("quiz-box").classList.add("hidden");
  $("quiz-setup").classList.remove("hidden");
  $("today-card").classList.remove("hidden");
  $("quiz-setup-msg").innerHTML = "";
  loadToday(); loadTopics(); maybeRemindBackup();
}
$("quiz-start").onclick = () => startQuiz();
$("quiz-stop").onclick = () => { if (QUIZ && QUIZ.s.results.length) return showSummary(QUIZ.s.summary()); resetQuiz(); };

// --------------------------------------------------------------- generate ---
async function runGenerate(key, n, level, onMsg) {
  return E.generate(store, llm(), key, n, {level, onProgress: onMsg});
}
$("gen-go").onclick = async () => {
  if (needAI()) return;
  const btn = $("gen-go"), n = Math.max(1, Math.min(20, +$("gen-n").value || 10));
  busy(btn, true);
  $("gen-result").innerHTML = "";
  $("gen-status").classList.remove("hidden");
  $("gen-bar").max = n; $("gen-bar").value = 0;
  $("gen-msg").textContent = "Starting...";
  try {
    const x = await runGenerate($("gen-topic").value, n, $("gen-level").value || null, (done, total, msg) => {
      $("gen-bar").value = done;
      $("gen-msg").textContent = done < total ? "Question " + (done + 1) + "/" + total + ": " + msg : "Done";
    });
    note($("gen-result"), "good", "Added " + x.added + " new questions (" + x.total + " in the bank)." +
      (x.duplicates ? " " + x.duplicates + " repeats skipped." : "") + (x.failed ? " " + x.failed + " couldn't be made." : ""));
  } catch (e) { note($("gen-result"), "bad", e.message); }
  $("gen-status").classList.add("hidden");
  busy(btn, false);
  loadTopics();
};

// ----------------------------------------------------------------- review ---
function loadReview() {
  const el = $("review-body");
  const reports = E.progressKeys(store).map((k) => E.report(store, k)).filter((r) => r.subtopics.length);
  if (!reports.length) { el.innerHTML = '<div class="card"><h2>Weak spots</h2><p>No quiz history yet. Take a quiz first.</p></div>'; return; }
  el.innerHTML = reports.map((r, i) => {
    const rows = r.subtopics.map((s) => {
      const pct = Math.round(s.mastery * 100), col = s.mastery < 0.45 ? "var(--bad)" : s.mastery < 0.6 ? "var(--warn)" : "var(--good)";
      return "<tr><td>" + esc(s.subtopic) + '</td><td><div class="bar"><span style="width:' + pct + "%;background:" + col + '"></span></div></td><td>' + pct + "%</td><td>" + s.correct + "/" + s.seen + "</td></tr>";
    }).join("");
    const misses = r.misses.slice(0, 5).map((m) => "<li>" + esc(m.question) + ' <span class="muted">(answer: ' + esc(m.answer) + ")</span></li>").join("");
    return '<div class="card"><h2>' + esc(r.name) + '</h2><p class="muted">' + r.totals.answered + " answered · " + Math.round(r.totals.accuracy * 100) +
      "% correct · level " + r.totals.difficulty + "/5</p><table><tr><th>Subtopic</th><th>Confidence</th><th></th><th>Right/seen</th></tr>" + rows + "</table>" +
      (misses ? "<h3>Recently missed</h3><ul>" + misses + "</ul>" : "") +
      (r.weak.length ? '<div class="btns"><button class="btn" data-plan="' + i + '">Make me a study plan</button></div><div></div>'
        : '<div class="note good">No weak spots right now. Nice work.</div>') + "</div>";
  }).join("");
  el.querySelectorAll("[data-plan]").forEach((b) => {
    b.onclick = async () => {
      if (needAI()) return;
      busy(b, true);
      await streamTo(() => E.studyPlan(llm(), reports[+b.dataset.plan]), b.parentNode.nextElementSibling);
      busy(b, false);
    };
  });
}

// ---------------------------------------------------------------- modules ---
// Each module is a folder: its own questions, progress, notes and assignments.
// Opening a module from elsewhere (an assignment, a link) shows the tab of its section.
function setSection(sec) {
  SECTION = sec;
  const tab = sec === E.PERSONAL_SECTION ? "learn" : "assign";
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
}
function loadModules() {
  flushModNotes();
  flushTopicNotes();
  MOD = null;
  $("assign-detail").classList.add("hidden");
  $("mod-view").classList.add("hidden");
  $("mod-list-view").classList.remove("hidden");
  const mine = SECTION === E.PERSONAL_SECTION;
  $("mod-list-title").textContent = mine ? "My learning" : "Your modules";
  $("mod-list-intro").textContent = mine
    ? "Modules for things you're learning for yourself, kept apart from your college subjects. One can be a whole course, or just one focused concept. Each works like a college module: topics with Teach me lessons, quizzes, spaced review, videos and links, and your own notes."
    : "Each module is a folder for one class subject. It keeps its own questions, progress, notes and assignments.";
  $("mod-new").textContent = mine ? "Add something to learn" : "Add a module";
  $("mf-title").textContent = mine ? "Add something to learn" : "Add a module";
  $("mf-name").placeholder = mine ? "e.g. Sidechain compression" : "e.g. Studio recording";
  $("mf-desc").placeholder = mine ? "e.g. What it is, how to set it up, and when to use it in a mix" : "e.g. Recording bands in the studio, from mic choice to the final mix";
  $("mf-notes-label").textContent = mine ? "Notes or sources to learn from (optional)" : "Course notes or syllabus (optional)";
  $("mf-notes").placeholder = mine ? "Paste anything you want it to follow: an article, your own notes, what you already know." : "Paste the module outline, learning outcomes or your class notes. Questions will follow them.";
  const today = E.todayStr();
  $("mod-list").innerHTML = modules.list(SECTION).map((m) => {
    const n = assignments.list(m.key).length, bank = new E.QuestionBank(store, m.key).length, p = new E.Progress(store, m.key);
    const due = p.dueIds(today).length, t = p.totals(), nt = E.moduleTopics(m).length;
    const bits = [mine ? nt + (nt === 1 ? " topic" : " topics") : n + (n === 1 ? " assignment" : " assignments"), bank + " questions"];
    if (t.answered) bits.push(Math.round(t.accuracy * 100) + "% correct");
    if (due) bits.push(due + " due");
    return '<button class="folder" data-mod="' + esc(m.key) + '"><b>' + esc(m.name) + '</b><span class="muted">' + esc(bits.join(" · ")) + "</span>" +
      (m.description ? '<span class="muted">' + esc(m.description) + "</span>" : "") + "</button>";
  }).join("") || '<p class="muted">' + (mine ? "Nothing here yet. Add something you want to learn: a skill, a subject, or one idea you want to really understand."
    : "No modules yet. Add one for each class subject.") + "</p>";
}
$("mod-list").addEventListener("click", (e) => { const f = e.target.closest("[data-mod]"); if (f) openModule(f.dataset.mod); });
$("mod-new").onclick = () => { $("mod-form").classList.remove("hidden"); $("mf-msg").innerHTML = ""; $("mf-name").focus(); };
$("mf-cancel").onclick = () => $("mod-form").classList.add("hidden");
$("mf-save").onclick = async () => {
  const btn = $("mf-save"), msg = $("mf-msg");
  let m;
  try {
    m = modules.add({name: $("mf-name").value, description: $("mf-desc").value, notes: $("mf-notes").value, subtopics: $("mf-subs").value, section: SECTION});
  } catch (e) { note(msg, "bad", e.message); return; }
  if (!m.subtopics.length) {
    busy(btn, true);
    msg.innerHTML = '<p class="thinking">Asking the AI to suggest subtopics</p>';
    let subs = null;
    try { if (E.isConfigured(SETTINGS)) subs = await E.suggestSubtopics(llm(), m); } catch (e) { console.warn(e); }
    onRetry(0);
    modules.update(m.key, {subtopics: subs || ["key ideas of " + m.name, "terms and definitions", "practical skills"]});
    busy(btn, false);
  }
  ["mf-name", "mf-desc", "mf-notes", "mf-subs"].forEach((id) => ($(id).value = ""));
  msg.innerHTML = "";
  $("mod-form").classList.add("hidden");
  loadTopics();
  openModule(m.key);
};

function openModule(key) {
  flushModNotes();
  flushTopicNotes();
  const m = modules.get(key);
  MOD = key;
  setSection(E.moduleSection(m));
  const mine = E.isPersonal(m);
  $("mv-back").textContent = mine ? "← My learning" : "← All modules";
  $("mv-section").classList.toggle("hidden", !mine);
  $("mv-quiz").textContent = mine ? "Quiz me on this" : "Quiz this module";
  $("mv-edit").textContent = mine ? "Edit" : "Edit module";
  $("mv-notes-title").textContent = mine ? "My notes" : "My notes for this module";
  // Your own learning has no assignments or class slides, unless it was moved here from Modules with some.
  $("mv-assign-card").classList.toggle("hidden", mine && !assignments.list(key).length);
  $("classes-card").classList.toggle("hidden", mine && !E.moduleClasses(m).length);
  $("mod-list-view").classList.add("hidden");
  $("assign-detail").classList.add("hidden");
  $("mod-view").classList.remove("hidden");
  $("me-form").classList.add("hidden");
  $("assign-form").classList.add("hidden");
  $("mv-msg").innerHTML = "";
  $("mv-title").textContent = m.name;
  $("mv-desc").textContent = m.description || "";
  const p = new E.Progress(store, key), t = p.totals(), due = p.dueIds().length;
  $("mv-stats").textContent = new E.QuestionBank(store, key).length + " questions saved · level " + t.difficulty + "/5" +
    (t.answered ? " · " + Math.round(t.accuracy * 100) + "% correct" : "") + (due ? " · " + due + " due for review" : "") +
    " · subtopics: " + (m.subtopics || []).join(", ");
  $("mv-review").classList.toggle("hidden", !due);
  $("mv-notes").value = m.my_notes || "";
  $("mv-notes-saved").textContent = m.my_notes ? "saved" : "";
  $("af-mod").textContent = m.name;
  const list = assignments.list(key);
  $("assign-list").innerHTML = list.length ? list.map((a) =>
    '<div class="list-item"><div><b>' + esc(a.title) + '</b><div class="muted">' + esc([a.course, a.due ? "due " + a.due : ""].filter(Boolean).join(" · ")) +
    '</div></div><button class="btn secondary" data-open="' + esc(a.id) + '">Open</button></div>').join("")
    : '<p class="muted">No assignments in this module yet. Add one and paste in the brief.</p>';
  resetClasses();
  modRes.render();
  $("tp-form").classList.add("hidden");
  $("mv-notes-msg").innerHTML = "";
  renderTopics();
}
$("mv-back").onclick = () => loadModules();
$("mv-quiz").onclick = () => startQuiz(MOD);
$("mv-review").onclick = () => startQuiz(MOD, "review");
$("mv-gen").onclick = () => { const k = MOD; showTab("generate"); $("gen-topic").value = k; };
$("mv-zip").onclick = safe(() => {
  flushModNotes();
  const m = modules.get(MOD);
  download(E.safeName(m.name) + ".zip", E.makeZip(E.moduleFiles(store, MOD)), "application/zip");
});
$("mv-edit").onclick = () => {
  const m = modules.get(MOD);
  $("me-name").value = m.name; $("me-desc").value = m.description || ""; $("me-notes").value = m.notes || "";
  $("me-subs").value = (m.subtopics || []).join("\n");
  $("me-section").value = E.moduleSection(m);
  $("me-msg").innerHTML = "";
  $("me-form").classList.remove("hidden");
  $("me-name").focus();
};
$("me-cancel").onclick = () => $("me-form").classList.add("hidden");
$("me-save").onclick = () => {
  try {
    const subs = E.cleanSubtopics($("me-subs").value);
    if (!subs.length) throw new Error("Add at least one subtopic, one per line.");
    const moved = $("me-section").value !== E.moduleSection(modules.get(MOD));
    modules.update(MOD, {name: $("me-name").value, description: $("me-desc").value, notes: $("me-notes").value, subtopics: subs, section: $("me-section").value});
    loadTopics();
    openModule(MOD);
    note($("mv-msg"), "good", moved ? "Saved, and moved to " + (SECTION === E.PERSONAL_SECTION ? "My learning." : "Modules.") : "Saved.");
  } catch (e) { note($("me-msg"), "bad", e.message); }
};
$("me-suggest").onclick = async () => {
  if (needAI()) return;
  const btn = $("me-suggest");
  busy(btn, true);
  thinking($("me-msg"));
  try {
    const subs = await E.suggestSubtopics(llm(), {name: $("me-name").value || modules.get(MOD).name, description: $("me-desc").value, notes: $("me-notes").value});
    $("me-subs").value = subs.join("\n");
    note($("me-msg"), "good", "Here are some suggestions. Change them if you like, then click Save changes.");
  } catch (e) { note($("me-msg"), "bad", e.message); }
  onRetry(0);
  busy(btn, false);
};
$("me-delete").onclick = () => {
  const m = modules.get(MOD), n = assignments.list(MOD).length, nc = E.moduleClasses(m).length;
  if (!confirm('Delete the module "' + m.name + '" and its questions and progress' + (nc ? ", and its " + nc + " class" + (nc === 1 ? "" : "es") + " (slides and notes)," : "") + ' from this browser?' +
    (n ? " Its " + n + " assignment" + (n === 1 ? "" : "s") + " will be kept in the General folder." : ""))) return;
  modules.remove(MOD);
  MOD = null;
  loadTopics();
  loadModules();
};
// "My notes" for a module, autosaved like assignment notes.
const flushModNotes = (() => {
  let timer = null, key = null;
  const flush = () => {
    if (timer === null) return;
    clearTimeout(timer); timer = null;
    try {
      if (key && modules.has(key)) modules.update(key, {my_notes: $("mv-notes").value});
      $("mv-notes-saved").textContent = "saved " + new Date().toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    } catch (e) { $("mv-notes-saved").textContent = e.message; }
  };
  $("mv-notes").addEventListener("input", () => {
    key = MOD;
    $("mv-notes-saved").textContent = "saving...";
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  });
  $("mv-notes").addEventListener("blur", flush);
  window.addEventListener("pagehide", flush);
  return flush;
})();

// ---------------------------------------------------------------- topics ---
// A module can be divided into topics. Each topic has its own tab with its own
// key concepts (each with a "Teach me" lesson) and its own notes.
const TOPIC_SEL = {};  // the open topic tab for each module this visit
let TT = null;  // Teach all running on a topic: {mod, id, name, cancel, current, done, total}
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
function curTopic() {
  if (!MOD || !modules.has(MOD)) return null;
  const ts = E.moduleTopics(modules.get(MOD));
  return ts.find((t) => t.id === TOPIC_SEL[MOD]) || ts[0] || null;
}
function topicOptions(excludeId, first) {
  const ts = MOD && modules.has(MOD) ? E.moduleTopics(modules.get(MOD)) : [];
  return (first ? '<option value="">' + esc(first) + "</option>" : "") +
    ts.filter((t) => t.id !== excludeId).map((t) => '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>").join("");
}
// Saves a change to the open topic, re-reading it first so nothing typed elsewhere is lost.
function changeTopic(change, mod, id) {
  mod = mod || MOD; id = id || TOPIC_SEL[mod];
  const t = E.getTopic(store, mod, id);
  const out = change(t);
  E.saveTopic(store, mod, t);
  return out;
}
function renderTopics(keepMsg) {
  flushTopicNotes();
  if (!MOD) return;
  const m = modules.get(MOD), ts = E.moduleTopics(m), t = curTopic();
  if (t) TOPIC_SEL[MOD] = t.id;
  $("tp-intro").classList.toggle("hidden", ts.length > 0);
  $("tp-from-subs").classList.toggle("hidden", !(m.subtopics || []).length || ts.length > 0);
  if (!keepMsg) $("tp-msg").innerHTML = "";
  $("tp-tabs").innerHTML = ts.map((x) => '<button role="tab" data-topic="' + esc(x.id) + '" aria-selected="' + (x.id === t.id) + '"' + (x.id === t.id ? ' class="active"' : "") + ">" +
    esc(x.name) + ((x.concepts || []).length ? '<span class="count">' + x.concepts.length + "</span>" : "") + "</button>").join("");
  $("tp-tabs").classList.toggle("hidden", !ts.length);
  const showMove = ts.length > 0;
  $("mv-notes-move").classList.toggle("hidden", !showMove);
  if (showMove) $("mv-notes-topic").innerHTML = topicOptions();
  if (!t) { $("tp-panel").innerHTML = ""; return; }
  const i = ts.findIndex((x) => x.id === t.id), running = TT && TT.mod === MOD && TT.id === t.id;
  $("tp-panel").innerHTML = '<div class="topic-head"><div><h3>' + esc(t.name) + "</h3>" + (t.description ? '<div class="muted">' + esc(t.description) + "</div>" : "") + "</div>" +
    '<div class="btns"><button class="btn secondary" data-tp="left"' + (i === 0 ? " disabled" : "") + ' title="Move this tab left">◀</button>' +
    '<button class="btn secondary" data-tp="right"' + (i === ts.length - 1 ? " disabled" : "") + ' title="Move this tab right">▶</button>' +
    '<button class="btn secondary" data-tp="edit">Rename</button><button class="btn secondary" data-tp="delete">Delete</button></div></div>' +
    '<div id="tp-edit" class="hidden"><div class="row"><div><label for="tp-edit-name">Topic name</label><input id="tp-edit-name" maxlength="80"></div>' +
    '<div><label for="tp-edit-desc">What it covers</label><input id="tp-edit-desc" maxlength="300"></div></div>' +
    '<div class="btns"><button class="btn" data-tp="edit-save">Save</button><button class="btn secondary" data-tp="edit-cancel">Cancel</button></div></div>' +
    "<h3>Key concepts</h3>" +
    '<div id="tt-bar"></div><div id="tp-concepts"></div>' +
    '<div class="row" style="margin-top:8px"><div><input id="tp-concept-new" maxlength="100" placeholder="Add a key concept, e.g. Mechanical royalties"></div>' +
    '<div style="flex:0 0 auto"><button class="btn secondary" data-tp="concept-add">Add concept</button></div></div>' +
    '<div class="btns"><button class="btn secondary" data-tp="concepts-ai">' + ((t.concepts || []).length ? "Suggest more key concepts with AI" : "Suggest key concepts with AI") + "</button></div>" +
    '<div id="tp-concept-msg"></div>' +
    '<h3>Notes for this topic <span class="saved-at" id="tp-notes-saved">' + (t.notes ? "saved" : "") + "</span></h3>" +
    '<div class="btns" style="margin-top:0"><button class="btn secondary listen' + (Speech.supported ? "" : " hidden") + '" data-tp="notes-listen">▶ Listen to these notes</button></div>' +
    '<textarea id="tp-notes" style="min-height:200px" placeholder="Your notes for this topic. Lessons you save from the key concepts above are added here. Saves automatically.">' + esc(t.notes || "") + "</textarea>";
  renderTopicConcepts(t);
  if (running) renderTopicTeachAll();
}
function renderTopicConcepts(t) {
  const el = $("tp-concepts"), lessons = t.lessons || {}, others = topicOptions(t.id, "Move to...");
  el.innerHTML = (t.concepts || []).length ? t.concepts.map((c, i) => '<div class="concept" data-i="' + i + '"><div class="list-item"><div><b>' + esc(c.name) + "</b>" +
    '<span class="pill ta-state hidden"></span>' + (c.why ? '<div class="muted">' + esc(c.why) + "</div>" : "") + "</div>" +
    '<div class="concept-tools">' + ext(E.youtubeSearchUrl(c.name + " explained"), "▶ Videos", "btn secondary") +
    '<button class="btn secondary" data-act="toggle">' + ((lessons[c.name] || []).length ? "Show my lesson" : "Teach me") + "</button>" +
    (E.moduleTopics(modules.get(MOD)).length > 1 ? '<select data-act="moveto" aria-label="Move ' + esc(c.name) + ' to another topic">' + others + "</select>" : "") +
    '<button class="btn secondary" data-act="remove" title="Remove this concept" aria-label="Remove ' + esc(c.name) + '">✕</button></div></div>' +
    '<div class="lesson hidden"></div></div>').join("")
    : '<p class="muted">No key concepts yet. Add your own below, or let the AI suggest some from the topic and its notes.</p>';
  renderTopicTeachAll();
  if (TT && TT.mod === MOD && TT.id === t.id) Object.entries(TT.states).forEach(([name, st]) => showTopicConceptState(name, st));
}
function topicBox(i) { return $("tp-concepts").querySelector('.concept[data-i="' + i + '"]'); }
function topicBoxByName(t, name) { const i = (t.concepts || []).findIndex((c) => c.name === name); return i < 0 ? null : topicBox(i); }
function showTopicConceptState(name, st) {
  const t = curTopic(), box = t && topicBoxByName(t, name);
  if (!box) return;
  const pill = box.querySelector(".ta-state");
  pill.className = "pill ta-state " + st + (TA_LABELS[st] ? "" : " hidden");
  pill.textContent = TA_LABELS[st] || "";
}
function renderTopicLesson(i) {
  const t = curTopic(), box = topicBox(i), c = t.concepts[i], msgs = (t.lessons || {})[c.name] || [];
  const saved = E.lessonSaved(t, c.name), partly = E.lessonPartlySaved(t, c.name);
  const lesson = box.querySelector(".lesson");
  lesson.classList.remove("hidden");
  lesson.innerHTML = '<div class="chat lesson-body">' + lessonHtml(msgs) + "</div>" +
    '<div class="row"><div><input class="follow" placeholder="Ask a follow-up question..."></div>' +
    '<div style="flex:0 0 auto"><button class="btn secondary" data-act="ask">Ask</button></div></div>' +
    '<div class="btns"><button class="btn" data-act="save"' + (saved ? " disabled" : "") + ">" +
    (saved ? "✓ Saved in this topic's notes" : partly ? "Add the new part to this topic's notes" : "Save to this topic's notes") + "</button>" +
    (saved ? '<button class="btn secondary" data-act="save-again" title="Adds another copy of this lesson to this topic\'s notes">Add to these notes again</button>' : "") +
    '<button class="btn secondary" data-act="listen">▶ Listen</button>' +
    '<button class="btn secondary" data-act="again">Teach me again</button></div><div class="lesson-msg"></div>';
  box.querySelector('[data-act="toggle"]').textContent = "Hide lesson";
  renderTopicTeachAll();
}
async function teachTopic(i) {
  if (needAI()) return;
  const mod = MOD, t = curTopic(), id = t.id, c = t.concepts[i], box = topicBox(i), lesson = box.querySelector(".lesson");
  const here = () => MOD === mod && TOPIC_SEL[mod] === id && topicBox(i);
  lesson.classList.remove("hidden");
  box.querySelector('[data-act="toggle"]').textContent = "Hide lesson";
  lesson.innerHTML = '<div class="chat lesson-body"><p class="thinking">Your teacher is planning a step-by-step lesson</p></div>';
  const keep = (msg) => changeTopic((x) => { x.lessons = x.lessons || {}; x.lessons[c.name] = [msg]; x.saved_lessons = x.saved_lessons || {}; x.saved_lessons[c.name] = 0; }, mod, id);
  const subject = E.topicSubject(modules.get(mod), t);
  try {
    keep(await E.lessonSteps(llm(), subject, c));
    onRetry(0);
    if (here()) renderTopicLesson(i);
    return;
  } catch (e) { console.warn("interactive lesson failed, teaching in one go", e); }
  lesson.innerHTML = '<div class="chat lesson-body"></div>';
  const text = await streamTo(() => llm().stream(E.prompts.learn(subject, c), {temperature: 0.6, maxTokens: 600}), lesson.querySelector(".lesson-body"), true);
  if (text) { keep({role: "assistant", content: text}); if (here()) renderTopicLesson(i); }
}
async function askTopicFollowup(i) {
  const box = topicBox(i), input = box.querySelector(".follow"), q = input ? input.value.trim() : "";
  if (!q || needAI()) return;
  input.value = "";
  const mod = MOD, t = curTopic(), id = t.id, c = t.concepts[i], out = box.querySelector(".lesson-body");
  const history = ((t.lessons || {})[c.name] || []).slice();
  out.insertAdjacentHTML("beforeend", '<div class="me">' + esc(q) + "</div>");
  box.querySelectorAll("button").forEach((b) => busy(b, true));
  const text = await streamTo(() => llm().stream(E.prompts.followup(E.topicSubject(modules.get(mod), t), c, history, q), {temperature: 0.6, maxTokens: 450}), out, true);
  if (text) changeTopic((x) => { x.lessons = x.lessons || {}; x.lessons[c.name] = history.concat([{role: "user", content: q}, {role: "assistant", content: text}]); }, mod, id);
  box.querySelectorAll("button").forEach((b) => busy(b, false));
  if (text && MOD === mod && TOPIC_SEL[mod] === id) renderTopicLesson(i);
}
function topicNotesChanged(t, msgEl, text) {
  $("tp-notes").value = t.notes || "";
  $("tp-notes-saved").textContent = "saved";
  msgEl.innerHTML = '<div class="note good">' + esc(text) + ' <button class="btn secondary" data-go-tnotes="1">Go to the notes</button></div>';
  msgEl.querySelector("[data-go-tnotes]").onclick = () => $("tp-notes").scrollIntoView({behavior: "smooth", block: "center"});
}
function renderTopicTeachAll() {
  const bar = $("tt-bar"), t = curTopic();
  if (!bar || !t) return;
  if (!(t.concepts || []).length) { bar.innerHTML = ""; return; }
  const st = E.teachAllStatus(t), mine = TT && TT.mod === MOD && TT.id === t.id, other = (TT && !mine) || TA;
  const anyLesson = Object.values(t.lessons || {}).some((m) => (m || []).length), saved = E.allLessonsSaved(t);
  const label = !st.left.length ? "✓ Every concept has a lesson" : st.taught ? "Teach the other " + plural(st.left.length, "concept") : "Teach all " + plural(st.total, "concept");
  bar.innerHTML = '<div class="btns" style="margin-top:0">' +
    (mine ? '<button class="btn secondary" data-tp="tt-cancel"' + (TT.cancel ? " disabled" : "") + ">" + (TT.cancel ? "Stopping after this concept..." : "Stop after this concept") + "</button>"
      : '<button class="btn" data-tp="tt-go"' + (other || !st.left.length ? " disabled" : "") + (other ? ' title="Teach all is already running somewhere else"' : "") + ">" + label + "</button>") +
    (anyLesson ? '<button class="btn secondary" data-tp="tt-save"' + (saved ? " disabled" : "") + ">" + (saved ? "✓ All lessons are in this topic's notes" : "Save all lessons to this topic's notes") + "</button>" : "") +
    (anyLesson && Speech.supported ? '<button class="btn secondary listen" data-tp="tt-listen">▶ Listen to all lessons</button>' : "") + "</div>" +
    (mine ? '<progress value="' + TT.done + '" max="' + TT.total + '"></progress><p class="muted">' + esc(TT.current ? "Teaching " + (TT.done + 1) + " of " + TT.total + ": " + TT.current + "..." : TT.done + " of " + TT.total + " done...") + "</p>" : "") +
    '<div id="tt-msg">' + (TT_MSG && TT_MSG.id === t.id ? TT_MSG.html : "") + "</div>";
}
let TT_MSG = null;
async function runTopicTeachAll() {
  if (needAI() || TT || TA) return;
  const mod = MOD, t = curTopic(), id = t.id, concepts = (t.concepts || []).slice();
  const slow = !!(E.PROVIDERS[SETTINGS.provider] || {}).slow;
  TT = {mod, id, cancel: false, current: "", states: {}, done: 0, total: E.teachAllStatus(t).left.length};
  TT_MSG = null;
  const here = () => MOD === mod && TOPIC_SEL[mod] === id && $("tt-bar");
  renderTopicTeachAll();
  const res = await E.teachAll(concepts, {
    gap: slow ? 30 : 1,
    isTaught: (c) => ((E.getTopic(store, mod, id).lessons || {})[c.name] || []).length > 0,
    cancelled: () => TT.cancel,
    teach: async (c) => {
      const msg = await E.teachOne(llm(), E.topicSubject(modules.get(mod), E.getTopic(store, mod, id)), c);
      changeTopic((x) => { x.lessons = x.lessons || {}; x.lessons[c.name] = [msg]; x.saved_lessons = x.saved_lessons || {}; x.saved_lessons[c.name] = 0; }, mod, id);
    },
    onStatus: (i, state) => {
      const name = concepts[i].name;
      if (state === "skipped") return;
      TT.states[name] = state;
      if (state === "teaching") TT.current = name;
      if (state === "done" || state === "failed") { TT.done++; TT.current = ""; }
      if (!here()) return;
      showTopicConceptState(name, state);
      if (state === "done") {
        const box = topicBoxByName(curTopic(), name);
        if (box) { if (box.querySelector(".lesson").classList.contains("hidden")) box.querySelector('[data-act="toggle"]').textContent = "Show my lesson"; else renderTopicLesson(+box.dataset.i); }
      }
      renderTopicTeachAll();
    }});
  onRetry(0);
  TT = null;
  const bits = [];
  if (res.taught.length) bits.push("Taught " + plural(res.taught.length, "concept") + ". Open each one to work through its steps.");
  if (res.failed.length) bits.push("Couldn't teach " + res.failed.map((f) => f.name).join(", ") + (res.stopped ? ": " + res.stopped : ". Press the button again to try again."));
  if (res.cancelled) bits.push("Stopped. Press the button again to carry on with the rest.");
  if (!bits.length) bits.push("Every concept already had a lesson.");
  TT_MSG = {id, html: '<div class="note ' + (res.failed.length ? (res.taught.length ? "warn" : "bad") : "good") + '">' + esc(bits.join(" ")) + "</div>"};
  if (here()) renderTopicTeachAll();
}
$("tp-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-topic]");
  if (!b) return;
  TOPIC_SEL[MOD] = b.dataset.topic;
  renderTopics();
});
$("tp-new").onclick = () => { $("tp-form").classList.remove("hidden"); $("tp-msg").innerHTML = ""; $("tp-name").focus(); };
$("tp-cancel").onclick = () => $("tp-form").classList.add("hidden");
$("tp-add").onclick = () => {
  try {
    const t = E.addTopic(store, MOD, {name: $("tp-name").value, description: $("tp-desc").value});
    $("tp-name").value = ""; $("tp-desc").value = "";
    $("tp-form").classList.add("hidden");
    TOPIC_SEL[MOD] = t.id;
    renderTopics();
  } catch (e) { note($("tp-msg"), "bad", e.message); }
};
$("tp-name").addEventListener("keydown", (e) => { if (e.key === "Enter") $("tp-add").click(); });
$("tp-from-subs").onclick = () => {
  const added = E.addTopics(store, MOD, modules.get(MOD).subtopics || []);
  if (added.length) TOPIC_SEL[MOD] = added[0].id;
  renderTopics(true);
  note($("tp-msg"), "good", "Made " + plural(added.length, "topic") + " from this module's subtopics. Rename, reorder or delete any of them.");
};
$("tp-suggest").onclick = async () => {
  if (needAI()) return;
  const btn = $("tp-suggest"), mod = MOD, msg = $("tp-msg");
  busy(btn, true);
  msg.innerHTML = '<p class="thinking">Reading this module\'s notes, classes and assignments</p>';
  try {
    const sugg = await E.suggestTopics(llm(), store, mod);
    if (MOD !== mod) return;
    if (!sugg.length) { note(msg, "warn", "The AI only suggested topics you already have."); return; }
    msg.innerHTML = '<div class="note good">Tick the topics you want, then click Add. You can rename them afterwards.</div><div class="topic-picks">' +
      sugg.map((t, i) => '<label><input type="checkbox" checked data-i="' + i + '"><span><b>' + esc(t.name) + "</b>" + (t.description ? '<br><span class="muted">' + esc(t.description) + "</span>" : "") + "</span></label>").join("") +
      '</div><div class="btns"><button class="btn" id="tp-picks-add">Add the ticked topics</button><button class="btn secondary" id="tp-picks-cancel">Cancel</button></div>';
    $("tp-picks-cancel").onclick = () => { msg.innerHTML = ""; };
    $("tp-picks-add").onclick = () => {
      const picked = Array.from(msg.querySelectorAll("input[type=checkbox]:checked")).map((x) => sugg[+x.dataset.i]);
      try {
        const added = E.addTopics(store, mod, picked);
        if (added.length) TOPIC_SEL[mod] = added[0].id;
        renderTopics(true);
        note(msg, "good", "Added " + plural(added.length, "topic") + ".");
      } catch (e) { note(msg, "bad", e.message); }
    };
  } catch (e) { note(msg, "bad", e.message); }
  finally { onRetry(0); busy(btn, false); }
};
$("tp-panel").addEventListener("change", (e) => {
  if (e.target.dataset.act !== "moveto" || !e.target.value) return;
  const t = curTopic(), c = t.concepts[+e.target.closest(".concept").dataset.i], to = e.target.value;
  try {
    E.moveTopicConcept(store, MOD, t.id, to, c.name);
    renderTopics();
    const dest = E.getTopic(store, MOD, to);
    note($("tp-concept-msg"), "good", 'Moved "' + c.name + '" (and its lesson) to ' + dest.name + ".");
  } catch (err) { e.target.value = ""; note($("tp-concept-msg"), "bad", err.message); }
});
$("tp-panel").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.classList.contains("follow")) askTopicFollowup(+e.target.closest(".concept").dataset.i);
  if (e.target.id === "tp-concept-new") $("tp-panel").querySelector('[data-tp="concept-add"]').click();
});
$("tp-panel").addEventListener("click", safe(async (e) => {
  const tb = e.target.closest("[data-tp]");
  const t = curTopic();
  if (!t) return;
  if (tb) {
    const act = tb.dataset.tp;
    if (act === "left" || act === "right") { E.moveTopic(store, MOD, t.id, act === "left" ? -1 : 1); renderTopics(); }
    else if (act === "edit") { $("tp-edit").classList.remove("hidden"); $("tp-edit-name").value = t.name; $("tp-edit-desc").value = t.description || ""; $("tp-edit-name").focus(); }
    else if (act === "edit-cancel") $("tp-edit").classList.add("hidden");
    else if (act === "edit-save") {
      try { E.updateTopic(store, MOD, t.id, {name: $("tp-edit-name").value, description: $("tp-edit-desc").value}); renderTopics(); }
      catch (err) { note($("tp-concept-msg"), "bad", err.message); }
    } else if (act === "delete") {
      if (TT && TT.mod === MOD && TT.id === t.id) { note($("tp-concept-msg"), "warn", "Stop Teach all on this topic first."); return; }
      const n = (t.concepts || []).length, hasNotes = !!(t.notes || "").trim();
      if (!confirm('Delete the topic "' + t.name + '"' + (n || hasNotes ? " with " + [n ? plural(n, "key concept") + " and their lessons" : "", hasNotes ? "its notes" : ""].filter(Boolean).join(" and ") : "") +
        "? This can't be undone. (Download this folder first if you want a copy.)")) return;
      flushTopicNotes();
      E.removeTopic(store, MOD, t.id);
      delete TOPIC_SEL[MOD];
      renderTopics();
    } else if (act === "concept-add") {
      const v = $("tp-concept-new").value;
      if (!v.trim()) return;
      const n = changeTopic((x) => E.addTopicConcepts(x, [v]));
      if (!n) { note($("tp-concept-msg"), "warn", (t.concepts || []).length >= E.MAX_TOPIC_CONCEPTS ? "A topic can have up to " + E.MAX_TOPIC_CONCEPTS + " key concepts." : "This topic already has that concept."); return; }
      renderTopics();
      $("tp-concept-new").focus();
    } else if (act === "concepts-ai") {
      if (needAI()) return;
      flushTopicNotes();
      const mod = MOD, id = t.id;
      busy(tb, true);
      $("tp-concept-msg").innerHTML = '<p class="thinking">Working out the key concepts</p>';
      try {
        const cs = await E.suggestTopicConcepts(llm(), modules.get(mod), E.getTopic(store, mod, id));
        const n = changeTopic((x) => E.addTopicConcepts(x, cs), mod, id);
        if (MOD === mod && TOPIC_SEL[mod] === id) { renderTopics(); note($("tp-concept-msg"), n ? "good" : "warn", n ? "Added " + plural(n, "key concept") + ". Click Teach me on any of them, or Teach all." : "No new concepts: this topic already has the ones suggested."); }
      } catch (err) { if ($("tp-concept-msg")) note($("tp-concept-msg"), "bad", err.message); busy(tb, false); }
      onRetry(0);
    } else if (act === "notes-listen") {
      flushTopicNotes();
      Speech.play(t.name + ": notes", E.getTopic(store, MOD, t.id).notes || "There are no notes for this topic yet.");
    } else if (act === "tt-go") runTopicTeachAll();
    else if (act === "tt-cancel") { if (TT) { TT.cancel = true; renderTopicTeachAll(); } }
    else if (act === "tt-save") {
      flushTopicNotes();
      const added = changeTopic((x) => E.allLessonsToNotes(x));
      const fresh = E.getTopic(store, MOD, t.id);
      renderTopicConcepts(fresh);
      topicNotesChanged(fresh, $("tt-msg"), added.length ? "Added " + plural(added.length, "lesson") + " to this topic's notes." : "All your lessons were already in this topic's notes.");
    } else if (act === "tt-listen") Speech.play(t.name + ": all lessons", E.allLessonsListenText(t));
    return;
  }
  const btn = e.target.closest("[data-act]"), box = e.target.closest(".concept");
  if (!btn || !box || btn.tagName === "SELECT") return;
  const i = +box.dataset.i, c = t.concepts[i], lesson = box.querySelector(".lesson"), act = btn.dataset.act;
  const has = ((t.lessons || {})[c.name] || []).length > 0;
  if (act === "toggle") {
    if (!lesson.classList.contains("hidden")) { lesson.classList.add("hidden"); btn.textContent = has ? "Show my lesson" : "Teach me"; return; }
    if (has) renderTopicLesson(i);
    else if (TT && TT.mod === MOD && TT.id === t.id && TT.current === c.name) {
      lesson.classList.remove("hidden"); btn.textContent = "Hide lesson";
      lesson.innerHTML = '<p class="thinking">Teach all is teaching this one now. It will appear here when it\'s ready</p>';
    } else teachTopic(i);
  } else if (act === "remove") {
    const saved = E.lessonSaved(t, c.name) || !has;
    if (!confirm('Remove "' + c.name + '" from this topic?' + (saved ? "" : " Its lesson isn't in this topic's notes yet and will be lost."))) return;
    changeTopic((x) => E.takeTopicConcept(x, c.name));
    renderTopics();
  } else if (act === "again") {
    if (!E.lessonSaved(t, c.name) && !confirm("Teach this again from scratch? The current lesson isn't in this topic's notes yet, so it will be replaced. (Click Cancel, then Save to this topic's notes, to keep it.)")) return;
    teachTopic(i);
  } else if (act === "save" || act === "save-again") {
    flushTopicNotes();
    const added = changeTopic((x) => E.lessonToNotes(x, c.name, {again: act === "save-again"}));
    renderTopicLesson(i);
    topicNotesChanged(E.getTopic(store, MOD, t.id), box.querySelector(".lesson-msg"), added ? "Saved to this topic's notes." : "Already in this topic's notes.");
  } else if (act === "listen") {
    const msgs = (t.lessons || {})[c.name] || [];
    Speech.play(c.name, ["# " + c.name].concat(msgs.map((m) => m.role === "user" ? "You asked: " + m.content : m.steps ? E.lessonListenText(m) : m.content)).join("\n\n"));
  } else if (act === "pick" || act === "skip" || act === "next") {
    const mi = +btn.dataset.m, si = +btn.dataset.s, ch = act === "skip" ? -1 : +btn.dataset.c;
    changeTopic((x) => {
      const m = x.lessons[c.name][mi];
      if (act === "next") m.shown = Math.min((m.shown || 1) + 1, m.steps.length);
      else { m.answers = m.answers || {}; if (m.answers[si] == null) m.answers[si] = ch; }
    });
    renderTopicLesson(i);
    if (act === "next") { const steps = box.querySelectorAll(".step"); if (steps.length) steps[steps.length - 1].scrollIntoView({behavior: "smooth", block: "start"}); }
    else { const nb = box.querySelector('[data-act="next"]'); if (nb) nb.focus(); }
  } else if (act === "ask") askTopicFollowup(i);
}));
// A topic's notes, autosaved like the module's own notes.
const flushTopicNotes = (() => {
  let timer = null, where = null;
  const flush = () => {
    if (timer === null) return;
    clearTimeout(timer); timer = null;
    const el = $("tp-notes"), lbl = $("tp-notes-saved");
    try {
      if (where && el) E.updateTopic(store, where.mod, where.id, {notes: el.value});
      if (lbl) lbl.textContent = "saved " + new Date().toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    } catch (e) { if (lbl) lbl.textContent = e.message; }
  };
  $("tp-panel").addEventListener("input", (e) => {
    if (e.target.id !== "tp-notes") return;
    where = {mod: MOD, id: TOPIC_SEL[MOD]};
    $("tp-notes-saved").textContent = "saving...";
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  });
  $("tp-panel").addEventListener("focusout", (e) => { if (e.target.id === "tp-notes") flush(); });
  window.addEventListener("pagehide", flush);
  return flush;
})();
// Moves the text selected in "My notes for this module" into a topic's notes.
$("mv-notes-move-go").onclick = () => {
  const ta = $("mv-notes"), id = $("mv-notes-topic").value, msg = $("mv-notes-msg");
  if (!id) return;
  if (ta.selectionStart === ta.selectionEnd) { note(msg, "warn", "First select (highlight) the part of your notes you want to move, then click Move to topic."); return; }
  flushModNotes();
  try {
    if (modules.get(MOD).my_notes !== ta.value) modules.update(MOD, {my_notes: ta.value});
    ta.value = E.moveNotesToTopic(store, MOD, id, ta.selectionStart, ta.selectionEnd);
    $("mv-notes-saved").textContent = "saved";
    TOPIC_SEL[MOD] = id;
    renderTopics();
    note(msg, "good", "Moved to the notes of " + E.getTopic(store, MOD, id).name + ".");
  } catch (e) { note(msg, "bad", e.message); }
};

// ------------------------------------------------------------ assignments ---
$("assign-list").addEventListener("click", (e) => { if (e.target.dataset.open) openAssignment(e.target.dataset.open); });
$("assign-new").onclick = () => { $("assign-form").classList.remove("hidden"); $("af-msg").innerHTML = ""; $("af-title").focus(); };
$("af-cancel").onclick = () => $("assign-form").classList.add("hidden");
$("af-save").onclick = () => {
  try {
    const a = assignments.add({title: $("af-title").value, course: $("af-course").value, due: $("af-due").value,
      brief: $("af-brief").value, rubric: $("af-rubric").value, module: MOD});
    ["af-title", "af-course", "af-due", "af-brief", "af-rubric"].forEach((id) => ($(id).value = ""));
    $("assign-form").classList.add("hidden");
    $("af-msg").innerHTML = "";
    openAssignment(a.id);
  } catch (e) { note($("af-msg"), "bad", e.message); }
};
function reloadAssign() { ASSIGN = assignments.get(ASSIGN.id); return ASSIGN; }
function saveAssign(change) {
  const a = reloadAssign();  // re-read so two tabs don't overwrite each other's changes
  change(a);
  assignments.save(a);
  ASSIGN = a;
}
function openAssignment(id) {
  flushModNotes();
  flushTopicNotes();
  ASSIGN = assignments.get(id);
  MOD = ASSIGN.module;
  $("mod-list-view").classList.add("hidden");
  $("mod-view").classList.add("hidden");
  $("assign-detail").classList.remove("hidden");
  $("ad-back").textContent = "← Back to " + modules.get(MOD).name;
  setSection(E.moduleSection(modules.get(MOD)));
  $("ad-move").innerHTML = modules.list().filter((m) => !E.isPersonal(m) || m.key === MOD).map((m) => '<option value="' + esc(m.key) + '">' + esc(m.name) + "</option>").join("");
  $("ad-move").value = MOD;
  $("ad-move-msg").innerHTML = "";
  $("ad-title").textContent = ASSIGN.title;
  $("ad-meta").textContent = [ASSIGN.course, ASSIGN.due ? "due " + ASSIGN.due : ""].filter(Boolean).join(" · ");
  $("ad-brief-text").innerHTML = "<h3>Brief</h3>" + md(ASSIGN.brief_text) + (ASSIGN.rubric_text ? "<h3>Rubric</h3>" + md(ASSIGN.rubric_text) : "");
  $("aw-out").innerHTML = ""; $("aq-msg").innerHTML = "";
  $("aw-draft").value = ASSIGN.working_draft || "";
  $("aw-notes").value = ASSIGN.notes || "";
  $("aw-draft-saved").textContent = ASSIGN.working_draft ? "saved" : "";
  $("aw-notes-saved").textContent = ASSIGN.notes ? "saved" : "";
  renderSaved();
  renderWriteExtras();
  $("td-msg").innerHTML = ""; $("td-new").value = ""; $("td-basic").classList.add("hidden");
  renderTodos();
  asgRes.render();
  try { renderAsgClasses(); } catch (e) { console.error(e); }
  showSub("learn");
  $("ta-msg").innerHTML = "";
  $("ta-bar").classList.add("hidden");
  loadConcepts(false);
}
function renderSaved() {
  const bits = [];
  if (ASSIGN.outline) bits.push('<details><summary>Your plan</summary><div class="out">' + md(ASSIGN.outline) + "</div></details>");
  (ASSIGN.hints || []).slice().reverse().forEach((h) => bits.push("<details><summary>Hints: " + esc(h.stuck.slice(0, 60)) +
    '</summary><div class="out">' + md(h.text) + "</div></details>"));
  (ASSIGN.drafts || []).slice().reverse().forEach((d) => bits.push("<details><summary>Feedback from " + esc(String(d.ts).replace("T", " ")) +
    '</summary><div class="out">' + md(d.feedback) + "</div></details>"));
  $("aw-saved").innerHTML = bits.join("") || "Nothing saved yet.";
}
// Autosave: saves a moment after you stop typing, and when you leave the page.
function autosave(textareaId, field, labelId) {
  let timer = null;
  const flush = () => {
    if (timer === null || !ASSIGN) return;
    clearTimeout(timer); timer = null;
    try {
      const v = $(textareaId).value;
      saveAssign((a) => { a[field] = v; });
      $(labelId).textContent = "saved " + new Date().toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    } catch (e) { $(labelId).textContent = e.message; }
  };
  $(textareaId).addEventListener("input", () => {
    $(labelId).textContent = "saving...";
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  });
  $(textareaId).addEventListener("blur", flush);
  window.addEventListener("pagehide", flush);
  return flush;
}
const flushDraft = autosave("aw-draft", "working_draft", "aw-draft-saved");
const flushNotes = autosave("aw-notes", "notes", "aw-notes-saved");

// Each concept keeps its own lesson box, so opening another lesson never wipes one you're reading.
async function loadConcepts(refresh) {
  const el = $("ad-concepts");
  if (!E.isConfigured(SETTINGS) && !(ASSIGN.concepts || []).length) {
    el.innerHTML = '<p class="muted">Add your AI key in Settings and the key concepts will appear here.</p>';
    return;
  }
  thinking(el);
  try {
    const cs = await E.concepts(llm(), assignments, reloadAssign(), refresh);
    const lessons = ASSIGN.lessons || {};
    el.innerHTML = cs.map((c, i) => '<div class="concept" data-i="' + i + '"><div class="list-item"><div><b>' + esc(c.name) + '</b><span class="pill ta-state hidden"></span><div class="muted">' + esc(c.why) +
      '</div></div><div class="btns" style="margin-top:0;flex:0 0 auto">' + ext(E.youtubeSearchUrl(c.name + " explained"), "▶ Videos", "btn secondary") +
      '<button class="btn secondary" data-act="toggle">' + ((lessons[c.name] || []).length ? "Show my lesson" : "Teach me") + "</button></div></div>" +
      '<div class="lesson hidden"></div></div>').join("") +
      '<div class="btns"><button class="btn secondary" id="ad-reconcepts">Re-analyse the brief</button></div>';
    $("ad-reconcepts").onclick = () => {
      if (TA && TA.id === ASSIGN.id) { note($("ta-msg"), "warn", "Wait for Teach all to finish (or stop it) before re-analysing the brief."); return; }
      if (!needAI()) loadConcepts(true);
    };
    renderTeachAll();
    if (TA && TA.id === ASSIGN.id) Object.entries(TA.states).forEach(([name, st]) => showConceptState(name, st));
  } catch (e) { note(el, "bad", e.message); }
}
function conceptBox(i) { return $("ad-concepts").querySelector('.concept[data-i="' + i + '"]'); }
function lessonHtml(msgs) {
  return msgs.map((m, mi) => m.role === "user" ? '<div class="me">' + esc(m.content) + "</div>" : m.steps ? stepsHtml(m, mi) : '<div class="out">' + md(m.content) + "</div>").join("");
}
// An interactive lesson: one step at a time, each with a quick check question.
function stepsHtml(m, mi) {
  const shown = Math.min(m.shown || 1, m.steps.length), answers = m.answers || {};
  let html = '<p class="muted step-progress">Step ' + shown + " of " + m.steps.length + "</p>";
  for (let i = 0; i < shown; i++) {
    const st = m.steps[i], picked = answers[i];
    html += '<div class="step"><div class="out">' + md(st.teach) + '</div><div class="check"><b>Quick check:</b> ' + esc(st.question) +
      st.choices.map((c, j) => '<button class="choice' + (picked != null ? (j === st.answer_index ? " right" : j === picked ? " wrong" : "") : "") +
        '" data-act="pick" data-m="' + mi + '" data-s="' + i + '" data-c="' + j + '"' + (picked != null ? " disabled" : "") + "><b>" + "ABCD"[j] + "</b>" + esc(c) + "</button>").join("");
    if (picked != null) html += '<div class="note ' + (picked === st.answer_index ? "good" : picked === -1 ? "warn" : "bad") + '">' + (picked === st.answer_index ? "Yes! " : picked === -1 ? "Skipped. The answer is " + esc(st.choices[st.answer_index]) + ". " : "Not quite. ") + esc(st.explanation) + "</div>";
    html += "</div></div>";
    if (i === shown - 1) {
      if (picked == null) html += '<div class="btns"><button class="btn secondary" data-act="skip" data-m="' + mi + '" data-s="' + i + '">Skip this question</button></div>';
      else if (shown < m.steps.length) html += '<div class="btns"><button class="btn" data-act="next" data-m="' + mi + '">Continue to step ' + (shown + 1) + "</button></div>";
    }
  }
  const finished = shown >= m.steps.length && answers[m.steps.length - 1] != null;
  if (finished) {
    const right = m.steps.filter((st, i) => answers[i] === st.answer_index).length;
    html += '<div class="out"><h3>Recap</h3>' + md(m.recap || "") + '</div><p class="muted">You got ' + right + " of " + m.steps.length + " quick checks right.</p>";
  }
  return '<div class="steps">' + html + "</div>";
}
function updateStep(i, mi, change) {
  const c = ASSIGN.concepts[i];
  saveAssign((a) => { const m = a.lessons[c.name][mi]; change(m); });
  renderLesson(i);
}
// Draws one lesson with its buttons. `streaming` leaves room for text still arriving.
function renderLesson(i) {
  const box = conceptBox(i), c = ASSIGN.concepts[i], msgs = (ASSIGN.lessons || {})[c.name] || [];
  const saved = E.lessonSaved(ASSIGN, c.name), partly = E.lessonPartlySaved(ASSIGN, c.name);
  const lesson = box.querySelector(".lesson");
  lesson.innerHTML = '<div class="chat lesson-body">' + lessonHtml(msgs) + "</div>" +
    '<div class="row"><div><input class="follow" placeholder="Ask a follow-up question..."></div>' +
    '<div style="flex:0 0 auto"><button class="btn secondary" data-act="ask">Ask</button></div></div>' +
    '<div class="btns"><button class="btn" data-act="save"' + (saved ? " disabled" : "") + ">" +
    (saved ? "✓ Saved in my notes" : partly ? "Add the new part to my notes" : "Save to my notes") + "</button>" +
    (saved ? '<button class="btn secondary" data-act="save-again" title="Adds another copy of this lesson to your notes">Add to my notes again</button>' : "") +
    '<button class="btn secondary" data-act="listen">▶ Listen</button>' +
    '<button class="btn secondary" data-act="slides">Make teaching slides</button>' +
    '<button class="btn secondary" data-act="again">Teach me again</button>' +
    (modules.has(ASSIGN.module) && E.moduleTopics(modules.get(ASSIGN.module)).length ? '<button class="btn secondary" data-act="totopic">Add to a module topic</button>' : "") +
    '</div><div class="lesson-msg"></div>';
  box.querySelector('[data-act="toggle"]').textContent = "Hide lesson";
  renderTeachAll();
}
$("ad-concepts").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]"), box = e.target.closest(".concept");
  if (!btn || !box || !ASSIGN) return;
  const i = +box.dataset.i, c = ASSIGN.concepts[i], lesson = box.querySelector(".lesson");
  const act = btn.dataset.act, has = ((reloadAssign().lessons || {})[c.name] || []).length > 0;
  if (act === "toggle") {
    if (!lesson.classList.contains("hidden")) {
      lesson.classList.add("hidden");
      btn.textContent = has ? "Show my lesson" : "Teach me";
      return;
    }
    lesson.classList.remove("hidden");
    if (has) renderLesson(i);
    else if (TA && TA.id === ASSIGN.id && TA.current === c.name) {
      btn.textContent = "Hide lesson";
      lesson.innerHTML = '<p class="thinking">Teach all is teaching this one now. It will appear here when it\'s ready</p>';
    } else teach(i);
  } else if (act === "again") {
    if (!E.lessonSaved(ASSIGN, c.name) && !confirm("Teach this again from scratch? The current lesson isn't in your notes yet, so it will be replaced. (Click Cancel, then Save to my notes, to keep it.)")) return;
    teach(i);
  } else if (act === "save") {
    saveLessonToNotes(i);
  } else if (act === "slides") {
    slidesFromLessons(ASSIGN.id, [c.name]);
  } else if (act === "save-again") {
    saveLessonToNotes(i, true);
  } else if (act === "listen") {
    const msgs = (ASSIGN.lessons || {})[c.name] || [];
    Speech.play(c.name, ["# " + c.name].concat(msgs.map((m) => m.role === "user" ? "You asked: " + m.content : m.steps ? E.lessonListenText(m) : m.content)).join("\n\n"));
  } else if (act === "pick" || act === "skip") {
    const mi = +btn.dataset.m, si = +btn.dataset.s, ch = act === "skip" ? -1 : +btn.dataset.c;
    updateStep(i, mi, (m) => { m.answers = m.answers || {}; if (m.answers[si] == null) m.answers[si] = ch; });
    const nb = box.querySelector('[data-act="next"]');
    if (nb) nb.focus();
  } else if (act === "next") {
    const mi = +btn.dataset.m;
    updateStep(i, mi, (m) => { m.shown = Math.min((m.shown || 1) + 1, m.steps.length); });
    const steps = box.querySelectorAll(".step");
    if (steps.length) steps[steps.length - 1].scrollIntoView({behavior: "smooth", block: "start"});
  } else if (act === "show") {
    renderLesson(i);
  } else if (act === "ask") {
    askFollowup(i);
  } else if (act === "totopic") {
    // Copies this concept and its lesson into one of the module's topics.
    const msg = box.querySelector(".lesson-msg"), ts = E.moduleTopics(modules.get(ASSIGN.module));
    msg.innerHTML = '<div class="row" style="align-items:flex-end"><div><label>Copy "' + esc(c.name) + '" and its lesson into the topic</label><select data-totopic="1">' +
      ts.map((t) => '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>").join("") + '</select></div>' +
      '<div style="flex:0 0 auto"><button class="btn" data-act="totopic-go">Copy</button></div></div>';
  } else if (act === "totopic-go") {
    const msg = box.querySelector(".lesson-msg"), id = msg.querySelector("[data-totopic]").value;
    try {
      const t = E.copyConceptToTopic(store, ASSIGN.id, id, c.name);
      note(msg, "good", 'Copied to the topic "' + t.name + '" in ' + modules.get(ASSIGN.module).name + ". It stays here too.");
    } catch (err) { note(msg, "bad", err.message); }
  }
});
$("ad-concepts").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("follow")) askFollowup(+e.target.closest(".concept").dataset.i);
});
function saveLessonToNotes(i, again) {
  flushNotes();  // keep anything typed in the notes box a moment ago
  const c = ASSIGN.concepts[i];
  let added = 0;
  saveAssign((a) => { added = E.lessonToNotes(a, c.name, {again: !!again}); });
  $("aw-notes").value = ASSIGN.notes || "";
  $("aw-notes-saved").textContent = "saved";
  renderLesson(i);
  const msg = conceptBox(i).querySelector(".lesson-msg");
  msg.innerHTML = '<div class="note good">' + (added ? "Saved to this assignment's notes. " : "Already in your notes. ") +
    '<button class="btn secondary" data-go-notes="1">Open my notes</button></div>';
  msg.querySelector("[data-go-notes]").onclick = () => showSub("notes");
}
// ------------------------------------------------------------ teach all ---
// Teaches every key concept that has no lesson yet, one after another, saving
// each lesson as it's made. It keeps going if you open another tab or
// assignment, and pressing it again after a stop carries on where it left off.
let TA = null;  // the run in progress: {id, title, cancel, current, states, done, total}
function conceptBoxByName(name) {
  const i = (ASSIGN.concepts || []).findIndex((c) => c.name === name);
  return i < 0 ? null : conceptBox(i);
}
const TA_LABELS = {teaching: "Teaching...", retrying: "Trying again...", done: "✓ Taught", failed: "Couldn't teach", skipped: ""};
function showConceptState(name, st) {
  const box = conceptBoxByName(name);
  if (!box) return;
  const pill = box.querySelector(".ta-state");
  pill.className = "pill ta-state " + st + (TA_LABELS[st] ? "" : " hidden");
  pill.textContent = TA_LABELS[st] || "";
}
function renderTeachAll() {
  const bar = $("ta-bar");
  if (!ASSIGN || !(ASSIGN.concepts || []).length) { bar.classList.add("hidden"); return; }
  bar.classList.remove("hidden");
  const st = E.teachAllStatus(ASSIGN), mine = TA && TA.id === ASSIGN.id, other = TA && !mine;
  const go = $("ta-go"), anyLesson = Object.values(ASSIGN.lessons || {}).some((m) => (m || []).length);
  go.classList.toggle("hidden", !!mine);
  go.disabled = !!other || !st.left.length;
  go.textContent = !st.left.length ? "✓ Every concept has a lesson" : st.taught ? "Teach the other " + st.left.length + " concept" + (st.left.length === 1 ? "" : "s")
    : "Teach all " + st.total + " concepts";
  go.title = other ? "Teach all is still running on " + TA.title : "";
  $("ta-cancel").classList.toggle("hidden", !mine);
  $("ta-progress").classList.toggle("hidden", !mine);
  const saved = E.allLessonsSaved(ASSIGN);
  $("ta-save").classList.toggle("hidden", !anyLesson);
  $("ta-save").disabled = saved;
  $("ta-save").textContent = saved ? "✓ All lessons are in my notes" : "Save all lessons to my notes";
  $("ta-listen").classList.toggle("hidden", !anyLesson || !Speech.supported);
  $("ta-slides").classList.toggle("hidden", !anyLesson);
  if (other && !$("ta-msg").innerHTML) note($("ta-msg"), "warn", "Teach all is still running on \"" + TA.title + "\". You can start it here when that finishes.");
  if (mine) showTeachAllProgress();
}
function showTeachAllProgress() {
  $("ta-bar-fill").max = TA.total; $("ta-bar-fill").value = TA.done;
  $("ta-text").textContent = TA.current ? "Teaching " + (TA.done + 1) + " of " + TA.total + ": " + TA.current + (TA.retry ? " (" + TA.retry + ")" : "") + "..." : TA.done ? TA.done + " of " + TA.total + " done. Starting the next one..." : "Getting ready...";
  $("ta-cancel").disabled = TA.cancel;
  $("ta-cancel").textContent = TA.cancel ? "Stopping after this concept..." : "Stop after this concept";
}
async function runTeachAll() {
  if (needAI() || TA) return;
  const id = ASSIGN.id, concepts = (ASSIGN.concepts || []).slice();
  const here = () => ASSIGN && ASSIGN.id === id;
  const left = E.teachAllStatus(ASSIGN).left.length;
  const slow = !!(E.PROVIDERS[SETTINGS.provider] || {}).slow;
  TA = {id, title: ASSIGN.title, cancel: false, current: "", retry: "", states: {}, done: 0, total: left};
  $("ta-msg").innerHTML = "";
  renderTeachAll();
  const res = await E.teachAll(concepts, {
    gap: slow ? 30 : 1,  // the free shared AI allows about one request every 45 seconds
    isTaught: (c) => ((assignments.get(id).lessons || {})[c.name] || []).length > 0,
    cancelled: () => TA.cancel,
    teach: async (c) => {
      const msg = await E.teachOne(llm(), assignments.get(id), c);
      const a = assignments.get(id);
      a.lessons = a.lessons || {}; a.lessons[c.name] = [msg];
      a.saved_lessons = a.saved_lessons || {}; a.saved_lessons[c.name] = 0;
      assignments.save(a);
      if (here()) ASSIGN = a;
    },
    onStatus: (i, state, info) => {
      const name = concepts[i].name;
      if (state === "skipped") return;
      TA.states[name] = state;
      if (state === "teaching") { TA.current = name; if (info.attempt === 1) TA.retry = ""; }
      if (state === "retrying") TA.retry = "that didn't work, trying again in " + info.wait + " seconds";
      if (state === "done" || state === "failed") { TA.done++; TA.current = ""; TA.retry = ""; }
      if (!here()) return;
      showConceptState(name, state);
      if (state === "done") {
        const box = conceptBoxByName(name);
        if (box) {
          const lesson = box.querySelector(".lesson");
          if (lesson.classList.contains("hidden")) box.querySelector('[data-act="toggle"]').textContent = "Show my lesson";
          else renderLesson(+box.dataset.i);
        }
      }
      showTeachAllProgress();
    }});
  onRetry(0);
  TA = null;
  if (!here()) { if (ASSIGN) { $("ta-msg").innerHTML = ""; renderTeachAll(); } return; }
  reloadAssign();
  renderTeachAll();
  const bits = [];
  if (res.taught.length) bits.push("Taught " + res.taught.length + " concept" + (res.taught.length === 1 ? "" : "s") + ". Open each one to work through its steps.");
  if (res.failed.length) bits.push("Couldn't teach " + res.failed.map((f) => f.name).join(", ") + (res.stopped ? ": " + res.stopped : ". Press the button again to try " + (res.failed.length === 1 ? "it" : "them") + " again."));
  if (res.cancelled) bits.push("Stopped. Press the button again to carry on with the rest.");
  if (!bits.length) bits.push("Every concept already had a lesson.");
  const kind = res.failed.length ? (res.taught.length ? "warn" : "bad") : "good";
  $("ta-msg").innerHTML = '<div class="note ' + kind + '">' + esc(bits.join(" ")) +
    (!E.allLessonsSaved(ASSIGN) && Object.keys(ASSIGN.lessons || {}).length ? ' <button class="btn secondary" data-ta-save="1">Save all lessons to my notes</button>' : "") + "</div>";
  const sb = $("ta-msg").querySelector("[data-ta-save]");
  if (sb) sb.onclick = saveAllToNotes;
}
// The notes may have changed (cleared or edited), so redraw the "saved" buttons from them.
function refreshLessonButtons() {
  flushNotes();
  reloadAssign();
  if (!TA) $("ta-msg").innerHTML = "";  // an old "Added to your notes" may no longer be true
  renderTeachAll();
  document.querySelectorAll("#ad-concepts .concept").forEach((box) => { if (!box.querySelector(".lesson").classList.contains("hidden") && box.querySelector(".lesson-body")) renderLesson(+box.dataset.i); });
}
function saveAllToNotes() {
  flushNotes();  // keep anything typed in the notes box a moment ago
  let added = [];
  saveAssign((a) => { added = E.allLessonsToNotes(a); });
  $("aw-notes").value = ASSIGN.notes || "";
  $("aw-notes-saved").textContent = "saved";
  renderTeachAll();
  document.querySelectorAll("#ad-concepts .concept").forEach((box) => { if (!box.querySelector(".lesson").classList.contains("hidden") && box.querySelector(".lesson-body")) renderLesson(+box.dataset.i); });
  $("ta-msg").innerHTML = '<div class="note good">' + (added.length ? "Added " + added.length + " lesson" + (added.length === 1 ? "" : "s") + " to this assignment's notes. " : "All your lessons were already in your notes. ") +
    '<button class="btn secondary" data-go-notes="1">Open my notes</button></div>';
  $("ta-msg").querySelector("[data-go-notes]").onclick = () => showSub("notes");
}
$("ta-go").onclick = () => runTeachAll();
$("ta-cancel").onclick = () => { if (TA) { TA.cancel = true; showTeachAllProgress(); } };
$("ta-save").onclick = saveAllToNotes;
$("ta-slides").onclick = () => slidesFromLessons(ASSIGN.id, M.lessonNames(reloadAssign()));
$("ta-listen").onclick = () => Speech.play(ASSIGN.title + ": all lessons", E.allLessonsListenText(reloadAssign()));

async function teach(i) {
  if (needAI()) return;
  const c = ASSIGN.concepts[i], box = conceptBox(i), lesson = box.querySelector(".lesson");
  lesson.classList.remove("hidden");
  box.querySelector('[data-act="toggle"]').textContent = "Hide lesson";
  lesson.innerHTML = '<div class="chat lesson-body"><p class="thinking">Your teacher is planning a step-by-step lesson</p></div>';
  const keep = (msg) => saveAssign((a) => { a.lessons = a.lessons || {}; a.lessons[c.name] = [msg]; a.saved_lessons = a.saved_lessons || {}; a.saved_lessons[c.name] = 0; });
  // Interactive lesson first; if the AI can't manage the format, a normal lesson instead.
  try {
    keep(await E.lessonSteps(llm(), ASSIGN, c));
    onRetry(0);
    renderLesson(i);
    return;
  } catch (e) { console.warn("interactive lesson failed, teaching in one go", e); }
  lesson.innerHTML = '<div class="chat lesson-body"></div>';
  const text = await streamTo(() => llm().stream(E.prompts.learn(ASSIGN, c), {temperature: 0.6, maxTokens: 600}), lesson.querySelector(".lesson-body"), true);
  if (text) {
    keep({role: "assistant", content: text});
    renderLesson(i);
  } else if (((ASSIGN.lessons || {})[c.name] || []).length) {
    lesson.insertAdjacentHTML("beforeend", '<div class="btns"><button class="btn secondary" data-act="show">Show my saved lesson</button></div>');
  }
}
// The step you're on when you ask a follow-up, so it's saved under that step in
// your notes. Nothing once the lesson is finished (it then goes after the recap).
function followupStep(history) {
  const m = history.find((x) => x.steps);
  if (!m) return {};
  const shown = Math.min(m.shown || 1, m.steps.length), answers = m.answers || {};
  return shown >= m.steps.length && answers[m.steps.length - 1] != null ? {} : {step: shown - 1};
}
async function askFollowup(i) {
  const box = conceptBox(i), input = box.querySelector(".follow");
  const q = input ? input.value.trim() : "";
  if (!q || needAI()) return;
  input.value = "";
  const c = ASSIGN.concepts[i], out = box.querySelector(".lesson-body");
  const history = ((reloadAssign().lessons || {})[c.name] || []).slice();
  const step = followupStep(history);
  out.insertAdjacentHTML("beforeend", '<div class="me">' + esc(q) + "</div>");
  box.querySelectorAll("button").forEach((b) => busy(b, true));
  const text = await streamTo(() => llm().stream(E.prompts.followup(ASSIGN, c, history, q), {temperature: 0.6, maxTokens: 450}), out, true);
  if (text) saveAssign((a) => { a.lessons = a.lessons || {}; a.lessons[c.name] = history.concat([Object.assign({role: "user", content: q}, step), Object.assign({role: "assistant", content: text}, step)]); });
  box.querySelectorAll("button").forEach((b) => busy(b, false));
  if (text) renderLesson(i);
}

async function coach(btn, messages, maxTokens, after) {
  if (needAI()) return;
  busy(btn, true);
  const text = await streamTo(() => llm().stream(messages, {temperature: 0.5, maxTokens}), $("aw-out"));
  busy(btn, false);
  if (text && after) { after(text); renderSaved(); }
}
$("aw-plan").onclick = (e) => coach(e.target, E.prompts.outline(ASSIGN), 700, (t) => saveAssign((a) => { a.outline = t; }));
$("aw-hint").onclick = (e) => {
  const stuck = $("aw-stuck").value.trim();
  if (stuck) coach(e.target, E.prompts.hint(ASSIGN, stuck), 400, (t) => saveAssign((a) => { (a.hints = a.hints || []).push({stuck, text: t, ts: E.nowIso()}); }));
};
$("aw-feedback").onclick = (e) => {
  flushDraft();
  const draft = $("aw-draft").value;
  if (!draft.trim()) { note($("aw-out"), "warn", "Write or paste your draft in the box first."); return; }
  coach(e.target, E.prompts.feedback(ASSIGN, draft + figureNote()), 800, (t) => saveAssign((a) => { (a.drafts = a.drafts || []).push({text: draft, feedback: t, ts: E.nowIso()}); }));
};
$("ad-export").onclick = () => {
  flushDraft(); flushNotes(); flushDeck();
  const a = reloadAssign();
  download(E.safeName(a.title) + ".txt", [E.assignmentMarkdown(a), M.imagesMarkdown(a), M.deckMarkdown(M.cleanDeck(a.deck))].filter(Boolean).join("\n"));
};
$("aq-go").onclick = () => startQuiz(E.ASSIGNMENT_PREFIX + ASSIGN.id);
$("aq-gen").onclick = async () => {
  if (needAI()) return;
  const btn = $("aq-gen");
  busy(btn, true);
  thinking($("aq-msg"));
  try {
    await E.concepts(llm(), assignments, reloadAssign());
    const x = await runGenerate(E.ASSIGNMENT_PREFIX + ASSIGN.id, 5, null, (d, t) => { $("aq-msg").innerHTML = '<p class="muted">Making question ' + Math.min(d + 1, t) + " of " + t + "...</p>"; });
    note($("aq-msg"), "good", "Added " + x.added + " questions (" + x.total + " in this assignment's bank).");
  } catch (e) { note($("aq-msg"), "bad", e.message); }
  busy(btn, false);
};
$("ad-back").onclick = () => { flushDraft(); flushNotes(); flushDeck(); const k = reloadAssign().module; ASSIGN = null; openModule(k); };
$("ad-move-go").onclick = () => {
  try {
    flushDraft(); flushNotes(); flushDeck();
    const a = assignments.move(ASSIGN.id, $("ad-move").value);
    ASSIGN = assignments.get(a.id); MOD = a.module;
    renderAsgClasses();
    $("ad-back").textContent = "← Back to " + modules.get(MOD).name;
    note($("ad-move-msg"), "good", "Moved to " + modules.get(MOD).name + ".");
  } catch (e) { note($("ad-move-msg"), "bad", e.message); }
};
$("ad-delete").onclick = () => {
  if (!confirm("Delete this assignment, its drafts, notes and quiz questions from this browser?")) return;
  const k = ASSIGN.module, pics = M.cleanImages(ASSIGN.images).map((x) => x.id);
  assignments.remove(ASSIGN.id);
  if (pics.length) M.mediaStore.remove(pics).catch(() => {});
  ASSIGN = null;
  openModule(k);
};
// ------------------------------------------- class slides in an assignment ---
// Classes from this module's Classes section can be attached to an assignment.
// Their notes show in the Learn tab, and the AI uses them for lessons, the
// to-do list, the writing coach and videos and links.
// If the browser still has an older copy of index.html (it can keep one for a
// few minutes after an update), these boxes aren't in it: add them here, so a
// stale page never stops the rest of the app from working.
function ensureEl(id, make) {
  let el = $(id);
  if (!el) { el = document.createElement("div"); el.id = id; try { make(el); } catch (e) { /* page layout unknown: keep it detached */ } }
  return el;
}
ensureEl("ad-classes", (el) => { el.className = "class-links"; $("ad-meta").after(el); });
ensureEl("ad-classes-msg", (el) => $("ad-classes").after(el));
ensureEl("ad-class-notes", (el) => $("ad-learn").prepend(el));
function renderAsgClasses() {
  if (!ASSIGN) return;
  const a = ASSIGN, all = E.moduleClasses(modules.get(a.module)), linked = a.linked_classes || [];
  const free = all.filter((d) => !linked.some((x) => x.id === d.id));
  let html = '<span class="muted">Class slides:</span>' + linked.map((d) => '<span class="pill">' + esc(d.title) +
    '<button data-act="unlink" data-id="' + esc(d.id) + '" title="Take these class slides off this assignment" aria-label="Remove ' + esc(d.title) + '">×</button></span>').join("");
  if (free.length) html += '<select id="ad-class-pick" aria-label="Attach class slides"><option value="">＋ Attach class slides...</option>' +
    free.map((d) => '<option value="' + esc(d.id) + '">' + esc(d.title) + "</option>").join("") + "</select>";
  else if (!all.length) html += '<span class="muted">none yet.</span> <button class="btn secondary" data-act="goclasses">Add class slides in ' + esc(modules.get(a.module).name) + "</button>";
  $("ad-classes").innerHTML = html;
  $("ad-class-notes").innerHTML = linked.map((d) => {
    const hasNotes = !!(d.notes || "").trim();
    const body = hasNotes ? md(E.classBody(d)) : '<p class="muted">No notes made from these slides yet: the AI uses the slide text for now. ' +
      "Open them in Classes and click Make notes for fuller help.</p>" + d.slides.map((sl, i) => "<p><b>Slide " + (i + 1) + ":</b> " + esc(sl.text || "(no text)") +
      (sl.remarks ? '<br><span class="muted">From class: ' + esc(sl.remarks) + "</span>" : "") + "</p>").join("");
    return '<details data-id="' + esc(d.id) + '"><summary><b>From class: ' + esc(d.title) + '</b> <span class="muted">(' + d.slides.length + " slide" +
      (d.slides.length === 1 ? "" : "s") + (hasNotes ? " · notes" : "") + ')</span></summary><div class="out">' + body + "</div>" +
      '<div class="btns"><button class="btn secondary listen" data-act="listen">▶ Listen</button><button class="btn secondary" data-act="openclass">Open in Classes</button></div></details>';
  }).join("");
}
function goToClass(id) {
  flushDraft(); flushNotes(); flushDeck();
  const k = reloadAssign().module;
  ASSIGN = null;
  openModule(k);
  if (id) { try { openClass(id); } catch (e) { /* the class was deleted */ } }
  else { $("sl-box").open = true; $("classes-card").scrollIntoView({behavior: "smooth", block: "start"}); }
}
$("ad-classes").addEventListener("change", (e) => {
  if (e.target.id !== "ad-class-pick" || !e.target.value || !ASSIGN) return;
  const id = e.target.value;
  saveAssign((a) => E.linkClass(a, id));
  reloadAssign();
  renderAsgClasses();
  const d = (ASSIGN.linked_classes || []).find((x) => x.id === id);
  note($("ad-classes-msg"), "good", "Attached " + (d ? d.title : "the class slides") + ". The AI now uses them in new lessons, the to-do list and the writing coach." +
    ((ASSIGN.concepts || []).length ? " To have the key concepts redone with them, click Re-analyse the brief." : ""));
});
$("ad-classes").addEventListener("click", (e) => {
  const act = e.target.dataset.act;
  if (act === "unlink") {
    saveAssign((a) => E.unlinkClass(a, e.target.dataset.id));
    reloadAssign();
    renderAsgClasses();
    $("ad-classes-msg").innerHTML = "";
  } else if (act === "goclasses") goToClass(null);
});
$("ad-class-notes").addEventListener("click", (e) => {
  const act = e.target.dataset.act, box = e.target.closest("details[data-id]");
  if (!act || !box || !ASSIGN) return;
  const d = (ASSIGN.linked_classes || []).find((x) => x.id === box.dataset.id);
  if (!d) return;
  if (act === "listen") Speech.play("Class: " + d.title, E.classBody(d));
  if (act === "openclass") goToClass(d.id);
});

// ------------------------------------------------ pictures and presentations ---
// Pictures live in IndexedDB (media.js); the assignment keeps the list of them.
// Slides are kept on the assignment as a.deck.
const pics = () => M.cleanImages(ASSIGN && ASSIGN.images);
function figureNote() {
  const list = pics();
  return list.length ? "\n\n[My pictures: " + list.map((x, i) => "Figure " + (i + 1) + (x.caption ? ": " + x.caption : " (no caption)")).join("; ") + "]" : "";
}
function renderWriteExtras() {
  renderNeeds();
  setMode(ASSIGN.coach_mode === "deck" ? "deck" : "text");
  $("im-msg").innerHTML = "";
  renderImages();
  loadDeck();
}
function renderNeeds() {
  const n = M.mediaNeeds(ASSIGN), bits = [];
  if (n.images) bits.push('<div class="note warn need"><b>The brief asks for pictures or screenshots.</b> <span class="muted">“' + esc(n.images.quote) +
    '”</span> <button class="linkish" data-go="images">Add them</button></div>');
  if (n.presentation) bits.push('<div class="note ' + (n.presentation.kind === "required" ? "warn" : "good") + ' need"><b>' +
    (n.presentation.kind === "required" ? "The brief asks for a presentation." : "The brief says a presentation is an option.") + '</b> <span class="muted">“' +
    esc(n.presentation.quote) + '”</span> <button class="linkish" data-go="deck">Make slides</button></div>');
  $("aw-needs").innerHTML = bits.join("");
}
$("aw-needs").addEventListener("click", (e) => {
  const go = e.target.dataset.go;
  if (go === "deck") setMode("deck", true);
  if (go === "images") { setMode("text", true); $("im-drop").scrollIntoView({behavior: "smooth", block: "center"}); $("im-drop").focus({preventScroll: true}); }
});
function setMode(mode, save) {
  document.querySelectorAll("#aw-mode button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("aw-text").classList.toggle("hidden", mode !== "text");
  $("aw-deck").classList.toggle("hidden", mode !== "deck");
  if (save && ASSIGN && ASSIGN.coach_mode !== mode) saveAssign((a) => { a.coach_mode = mode; });
}
$("aw-mode").addEventListener("click", (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode, true); });

// ---- pictures
async function renderImages() {
  const list = pics(), id = ASSIGN.id, refs = M.figureRefs($("aw-draft").value);
  $("im-count").textContent = list.length ? list.length + (list.length === 1 ? " picture" : " pictures") : "";
  const urls = await DE.pictureUrls(list.map((x) => x.id));
  if (!ASSIGN || ASSIGN.id !== id) return;
  $("im-list").innerHTML = list.map((x, i) => '<div class="fig" data-i="' + i + '">' +
    (urls[x.id] ? '<img src="' + esc(urls[x.id]) + '" alt="' + esc(x.caption || "Figure " + (i + 1)) + '">' : '<div class="fig-missing">Picture not in this browser. Restore the backup it came from.</div>') +
    '<div class="fig-body"><div><b>Figure ' + (i + 1) + "</b> " + (refs.has(i + 1) ? '<span class="pill">in my draft</span>' : '<span class="pill muted-pill">goes at the end</span>') +
    ' <span class="muted">' + x.w + " × " + x.h + "</span></div>" +
    '<input class="fig-cap" data-i="' + i + '" maxlength="300" placeholder="Caption, e.g. My EQ settings on the vocal bus" value="' + esc(x.caption) + '">' +
    '<div class="fig-ctl"><button data-act="place" data-i="' + i + '">Put in my draft</button><button data-act="up" data-i="' + i + '"' + (i ? "" : " disabled") +
    ' aria-label="Move up">↑</button><button data-act="down" data-i="' + i + '"' + (i < list.length - 1 ? "" : " disabled") + ' aria-label="Move down">↓</button>' +
    '<button data-act="del" data-i="' + i + '">Delete</button></div></div></div>').join("");
}
async function addPictures(files, placeInDraft) {
  files = Array.from(files || []).filter((f) => f && /^image\//.test(f.type));
  if (!files.length) { note($("im-msg"), "warn", "No pictures found. Copy a screenshot, or choose PNG or JPEG files."); return; }
  DE.askPersist();
  const added = [], problems = [];
  $("im-msg").innerHTML = '<p class="muted">Adding ' + files.length + (files.length === 1 ? " picture" : " pictures") + "...</p>";
  for (const f of files) {
    if (pics().length + added.length >= M.MAX_IMAGES) { problems.push("An assignment can hold " + M.MAX_IMAGES + " pictures."); break; }
    try {
      added.push(await DE.storePicture(f));
    } catch (e) { problems.push(e.message); }
  }
  if (added.length) {
    flushDraft();
    const start = pics().length;
    saveAssign((a) => { a.images = M.cleanImages(a.images).concat(added); });
    if (placeInDraft) insertMarkers(added.map((x, i) => start + i + 1));
  }
  if (problems.length) note($("im-msg"), "bad", problems.join(" "));
  else note($("im-msg"), "good", "Added " + (added.length === 1 ? "Figure " + pics().length : added.length + " pictures") +
    (placeInDraft ? " where your cursor was in the draft." : ". Add a caption, then click Put in my draft to choose where it goes."));
  renderImages(); renderDeck();
}
let lastCursor = null;
$("aw-draft").addEventListener("blur", () => { lastCursor = [$("aw-draft").selectionStart, $("aw-draft").selectionEnd]; });
function insertMarkers(nums) {
  const ta = $("aw-draft"), v = ta.value;
  const [s, e] = document.activeElement === ta ? [ta.selectionStart, ta.selectionEnd] : lastCursor || [v.length, v.length];
  const before = v.slice(0, s), after = v.slice(e);
  const text = (before && !before.endsWith("\n") ? "\n" : "") + nums.map(M.figureMarker).join("\n") + (after.startsWith("\n") ? "" : "\n");
  ta.value = before + text + after;
  const pos = (before + text).length;
  ta.setSelectionRange(pos, pos);
  lastCursor = [pos, pos];
  ta.dispatchEvent(new Event("input"));
  flushDraft();
}
function renumber(res) {
  flushDraft();
  saveAssign((a) => { a.images = res.images; a.working_draft = M.renumberFigures(a.working_draft, res.map); });
  $("aw-draft").value = ASSIGN.working_draft || "";
  renderImages(); renderDeck();
}
$("im-list").addEventListener("click", async (e) => {
  const act = e.target.dataset.act, i = Number(e.target.dataset.i);
  if (!act) return;
  const list = pics();
  if (act === "place") { insertMarkers([i + 1]); renderImages(); note($("im-msg"), "good", "Put [Figure " + (i + 1) + "] in your draft. Move that line to wherever the picture should go."); }
  else if (act === "up" || act === "down") renumber(M.moveImage(list, i, act === "up" ? i - 1 : i + 1));
  else if (act === "del") {
    if (!confirm("Delete Figure " + (i + 1) + "? Its [Figure " + (i + 1) + "] marker comes out of your draft and the other figures are renumbered.")) return;
    const gone = list[i].id;
    renumber(M.removeImage(list, i));
    asgDeck.dropPicture(gone);
    M.mediaStore.remove([gone]).catch(() => {});
    DE.forgetPicture(gone);
  }
});
let capTimer = null;
function saveCaption(input) {
  const i = Number(input.dataset.i), v = input.value;
  saveAssign((a) => { const l = M.cleanImages(a.images); if (l[i]) { l[i].caption = v; a.images = l; } });
}
$("im-list").addEventListener("input", (e) => {
  if (!e.target.classList.contains("fig-cap")) return;
  clearTimeout(capTimer);
  const t = e.target;
  capTimer = setTimeout(() => { saveCaption(t); renderDeck(); }, 500);
});
$("im-list").addEventListener("change", (e) => { if (e.target.classList.contains("fig-cap")) { clearTimeout(capTimer); saveCaption(e.target); renderDeck(); } });
$("im-file").onchange = (e) => { const f = Array.from(e.target.files); e.target.value = ""; addPictures(f, false); };
function clipboardImages(e) {
  const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
  return items.filter((it) => it.kind === "file" && /^image\//.test(it.type)).map((it) => it.getAsFile()).filter(Boolean);
}
// Paste a screenshot into the draft: it becomes the next figure, placed at the cursor.
// (Copying from Word gives text and a picture of it; then the text wins.)
$("aw-draft").addEventListener("paste", (e) => {
  const files = clipboardImages(e);
  if (!files.length || (e.clipboardData.getData("text/plain") || "").trim()) return;
  e.preventDefault();
  const ta = $("aw-draft");
  lastCursor = [ta.selectionStart, ta.selectionEnd];
  addPictures(files, true);
});
$("im-drop").addEventListener("paste", (e) => { const files = clipboardImages(e); if (files.length) { e.preventDefault(); addPictures(files, false); } });
["dragenter", "dragover"].forEach((ev) => $("im-drop").addEventListener(ev, (e) => { e.preventDefault(); $("im-drop").classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => $("im-drop").addEventListener(ev, () => $("im-drop").classList.remove("over")));
$("im-drop").addEventListener("drop", (e) => { e.preventDefault(); addPictures(e.dataTransfer.files, false); });
$("im-paste").onclick = async () => {
  if (!navigator.clipboard || !navigator.clipboard.read) { note($("im-msg"), "warn", "This browser can't read the clipboard from a button. Click the box above and press Ctrl+V (⌘V on a Mac)."); return; }
  try {
    const files = [];
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => /^image\//.test(t));
      if (type) files.push(new File([await item.getType(type)], "pasted." + type.split("/")[1], {type}));
    }
    if (!files.length) { note($("im-msg"), "warn", "There's no picture on the clipboard. Take a screenshot to the clipboard first (Windows: Win+Shift+S; Mac: Ctrl+Shift+Cmd+4)."); return; }
    addPictures(files, false);
  } catch (err) { note($("im-msg"), "warn", "The browser didn't allow reading the clipboard. Click the box above and press Ctrl+V (⌘V on a Mac) instead."); }
};
// Re-checks which figures are placed as you type.
let refsTimer = null;
$("aw-draft").addEventListener("input", () => { clearTimeout(refsTimer); refsTimer = setTimeout(() => { if (ASSIGN && pics().length) renderImages(); }, 900); });

$("aw-docx").onclick = safe(async () => {
  flushDraft();
  const a = reloadAssign(), blocks = M.draftBlocks(a);
  if (!(a.working_draft || "").trim() && !pics().length) { note($("im-msg"), "warn", "Write your draft or add pictures first."); return; }
  for (const b of blocks) if (b.kind === "fig") b.image = await DE.pictureData(b.id);
  download(E.safeName(a.title) + ".docx", O.makeDocx({title: a.title, blocks}), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  note($("im-msg"), "good", "Downloaded. It opens in Word, Pages, Google Docs and LibreOffice, with your pictures where you put [Figure] markers.");
});
$("aw-print").onclick = safe(async () => {
  flushDraft();
  const a = reloadAssign();
  DE.printPage(M.draftHtml(a, await DE.pictureUrls(pics().map((x) => x.id))));
});

// ---- the assignment's presentation (its own deck, kept on the assignment)
const editorHelpers = {esc, note, safe, busy, download, safeName: E.safeName, llm: () => llm(), needAI, onRetry,
  stream: (mk, el) => streamTo(mk, el), speak: (t, x) => Speech.play(t, x), pixabayKey: () => M.loadPixabayKey(store)};
const asgDeck = DE.deckEditor($("aw-deck-editor"), editorHelpers);
function loadDeck() {
  const id = ASSIGN.id;
  asgDeck.open({
    load: () => M.cleanDeck(assignments.get(id).deck),
    save: (d) => saveAssign((a) => { a.deck = d; }),
    defaultTitle: () => ASSIGN.title, subtitle: () => ASSIGN.course || "",
    figures: () => pics(),
    generators: [
      {label: "Make slides from my draft and notes", primary: true,
        check: () => { flushDraft(); flushNotes(); const a = reloadAssign(); return (a.working_draft || "").trim() || (a.notes || "").trim() ? "" :
          "Your draft and notes are empty, so there's nothing of yours to make slides from yet. Use Plan slides from the brief to get a structure, or write your draft first."; },
        prompt: (n) => { const a = reloadAssign(); return M.slidePrompts.fromWork(a, [a.working_draft ? "MY DRAFT:\n" + a.working_draft : "", a.notes ? "MY NOTES:\n" + a.notes : ""].filter(Boolean).join("\n\n"), n); },
        after: " Check each one and make it yours."},
      {label: "Plan slides from the brief", prompt: (n) => M.slidePrompts.plan(reloadAssign(), n)},
    ],
    feedback: (d) => M.slidePrompts.feedback(reloadAssign(), d),
    onFeedback: (text, d) => { saveAssign((a) => { (a.drafts = a.drafts || []).push({text: M.deckText(d), feedback: "**Feedback on my slides**\n\n" + text, ts: E.nowIso()}); }); renderSaved(); },
  });
}
function renderDeck() { asgDeck.refresh(); }
function flushDeck() { asgDeck.flush(); }


// ------------------------------------------------------------ teaching slides ---
// Decks made from lessons or a topic, stored apart from assignments (store key
// "decks"), so they never mix with an assignment's presentation.
const teachDecks = new M.TeachingDecks(store);
const teachEd = DE.deckEditor($("ts-editor"), editorHelpers);
let TS_OPEN = null;
function slidesHome(pickAsg, pickNames) {
  teachEd.flush();
  const asgs = assignments.list().filter((a) => M.lessonNames(a).length);
  const modName = (k) => { try { return modules.get(k).name; } catch (e) { return ""; } };
  const keep = pickAsg !== undefined ? pickAsg : $("ts-asg").value;
  $("ts-asg").innerHTML = '<option value="">' + (asgs.length ? "Choose an assignment with lessons" : "No lessons yet: use a topic below") + "</option>" +
    asgs.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.title) + (modName(a.module) ? " (" + esc(modName(a.module)) + ")" : "") + "</option>").join("");
  $("ts-asg").value = asgs.some((a) => a.id === keep) ? keep : "";
  renderTsLessons(pickNames);
  renderTsList();
  if (!TS_OPEN) { $("ts-home").classList.remove("hidden"); $("ts-open").classList.add("hidden"); }
}
function renderTsLessons(pick) {
  const id = $("ts-asg").value;
  if (!id) { $("ts-lessons").innerHTML = ""; return; }
  const names = M.lessonNames(assignments.get(id)), ticked = new Set(pick || names);
  $("ts-lessons").innerHTML = '<p class="muted" style="margin:8px 0 0">Lessons to use:</p>' + names.map((n) => '<label class="check"><input type="checkbox" value="' + esc(n) + '"' +
    (ticked.has(n) ? " checked" : "") + "> <span>" + esc(n) + "</span></label>").join("");
}
$("ts-asg").onchange = () => renderTsLessons();
function renderTsList() {
  const list = teachDecks.list();
  $("ts-list").innerHTML = list.length ? list.map((d) => '<div class="list-item"><div><b>' + esc(d.title || "Untitled slides") + '</b><div class="muted">' +
    d.slides.length + (d.slides.length === 1 ? " slide" : " slides") + " · " + esc(deckFrom(d)) + " · " + esc(String(d.updated_at || d.created_at).slice(0, 10)) + "</div></div>" +
    '<div class="btns" style="margin-top:0;flex:0 0 auto"><button class="btn secondary" data-open="' + esc(d.id) + '">Open</button></div></div>').join("")
    : '<p class="muted">None yet. Make some above, or click <b>Make teaching slides</b> under any lesson in an assignment\'s Learn tab.</p>';
}
function deckFrom(d) {
  const s = d.source || {};
  if (s.kind === "lessons") {
    let t = ""; try { t = assignments.get(s.assignment).title; } catch (e) { t = "a deleted assignment"; }
    return "from " + (s.lessons.length === 1 ? "the lesson " + s.lessons[0] : s.lessons.length + " lessons") + " in " + t;
  }
  return s.topic ? "about " + s.topic : "made by hand";
}
$("ts-list").addEventListener("click", (e) => { if (e.target.dataset.open) openTeachingDeck(e.target.dataset.open); });
function teachingPrompt(id, n) {
  const d = teachDecks.get(id), s = d.source || {};
  let source = "", context = "";
  if (s.kind === "lessons") {
    let a;
    try { a = assignments.get(s.assignment); } catch (e) { throw new Error("The assignment these lessons came from was deleted, so they can't be used again. Edit the slides by hand, or make new ones about a topic."); }
    source = M.lessonSource(a, s.lessons);
    if (!source.trim()) throw new Error("Those lessons are empty now. Teach them again in the assignment's Learn tab first.");
    context = a.title + (a.course ? ", " + a.course : "");
  } else {
    try { const m = modules.get(s.module); context = m.name + (m.description ? ": " + m.description : ""); } catch (e) { /* no module */ }
  }
  return M.slidePrompts.teaching({source, topic: s.topic, audience: s.audience || "teach", n, context});
}
function openTeachingDeck(id, opts) {
  opts = opts || {};
  let d;
  try { d = teachDecks.get(id); } catch (e) { TS_OPEN = null; slidesHome(); return; }
  TS_OPEN = id;
  $("ts-home").classList.add("hidden"); $("ts-open").classList.remove("hidden");
  $("ts-from").textContent = "Teaching slides " + deckFrom(d) + ".";
  teachEd.open({
    load: () => teachDecks.get(id),
    save: (nd) => { const cur = teachDecks.get(id); teachDecks.save(Object.assign(cur, nd, {id, source: cur.source, created_at: cur.created_at})); },
    defaultTitle: () => (d.source && (d.source.topic || (d.source.lessons || [])[0])) || "Teaching slides",
    extraControls: '<label class="check"><input type="checkbox" class="ts-autopics"' + (opts.pictures === false ? "" : " checked") + "> <span>Add pictures automatically when making slides</span></label>",
    generators: [{label: "Make the slides again", primary: false, prompt: (n) => teachingPrompt(id, n),
      autoPictures: () => { const c = $("ts-editor").querySelector(".ts-autopics"); return !c || c.checked; }}],
  });
  if (opts.n) { const sel = $("ts-editor").querySelector(".dk-n"); if (sel) sel.value = opts.n; }
  if (opts.make) teachEd.run(0);
}
$("ts-back").onclick = () => { teachEd.flush(); TS_OPEN = null; slidesHome(); };
$("ts-delete").onclick = () => {
  const d = teachDecks.get(TS_OPEN);
  if (!confirm("Delete \"" + (d.title || "these slides") + "\" and its pictures?")) return;
  const gone = teachDecks.remove(TS_OPEN);
  if (gone.length) M.mediaStore.remove(gone).catch(() => {});
  gone.forEach(DE.forgetPicture);
  TS_OPEN = null;
  slidesHome();
};
$("ts-make").onclick = () => {
  if (needAI()) return;
  const asg = $("ts-asg").value, names = Array.from($("ts-lessons").querySelectorAll("input:checked")).map((x) => x.value), topic = $("ts-topic").value.trim();
  const audience = $("ts-aud").value;
  let source;
  if (asg && names.length) source = {kind: "lessons", assignment: asg, lessons: names, audience, module: assignments.get(asg).module};
  else if (topic) source = {kind: "topic", topic, audience, module: MOD || ""};
  else { note($("ts-msg"), "warn", "Tick at least one lesson, or type a topic."); return; }
  $("ts-msg").innerHTML = "";
  const d = teachDecks.add({title: "", slides: [], source});
  $("ts-topic").value = "";
  openTeachingDeck(d.id, {make: true, n: $("ts-n").value, pictures: $("ts-pics").checked});
};
// From an assignment's Learn tab: straight to new slides made from those lessons.
function slidesFromLessons(asgId, names) {
  if (!names.length) return;
  if (needAI()) return;
  flushDraft(); flushNotes(); flushDeck();
  const d = teachDecks.add({title: "", slides: [], source: {kind: "lessons", assignment: asgId, lessons: names, audience: "teach", module: assignments.get(asgId).module}});
  TS_OPEN = d.id;
  showTab("slides");
  openTeachingDeck(d.id, {make: true});
}

// ------------------------------------------------------------ to-do list ---
// A checklist made from the brief. Every change saves straight away.
function changeTodos(change) {
  let out;
  saveAssign((a) => { out = change(a); });
  renderTodos();
  return out;
}
function renderTodos() {
  if (!ASSIGN) return;
  const list = ASSIGN.todos || [], c = E.todoCounts(ASSIGN);
  $("td-count").textContent = c.total ? c.done + " of " + c.total + " done" : "";
  $("ad-todo-tab").textContent = c.total ? "To-do list (" + c.done + "/" + c.total + ")" : "To-do list";
  $("td-make").textContent = c.total ? "Update from the brief" : "Make my to-do list from the brief";
  $("td-clear").classList.toggle("hidden", !c.done);
  $("td-listen").classList.toggle("hidden", !c.total);
  const tools = E.detectTools([ASSIGN.brief_text, ASSIGN.rubric_text].join("\n"));
  $("td-tools").classList.toggle("hidden", !tools.length);
  $("td-tools").innerHTML = tools.length ? "This brief asks you to use: " + tools.map((t) => '<span class="pill">' + esc(t) + "</span>").join(" ") : "";
  $("td-list").innerHTML = list.length ? list.map((t, i) =>
    '<li class="todo' + (t.done ? " done" : "") + '" data-id="' + esc(t.id) + '">' +
    '<input type="checkbox" data-act="tick" aria-label="Done"' + (t.done ? " checked" : "") + ">" +
    '<div class="todo-body"><div class="todo-text" data-act="edit" title="Click to edit">' + esc(t.text) + "</div>" +
    '<div class="todo-meta">' + (t.tool ? '<span class="tool">' + esc(t.tool) + "</span>" : "") +
      (t.criterion ? "<span>From the brief: " + esc(t.criterion) + "</span>" : "") +
      (!t.done && E.taskQuery(t) ? ext(E.youtubeSearchUrl(E.taskQuery(t)), "▶ Find a lesson", "find-lesson") : "") + "</div></div>" +
    '<div class="todo-ctl"><button data-act="up" title="Move up" aria-label="Move up"' + (i ? "" : " disabled") + ">↑</button>" +
    '<button data-act="down" title="Move down" aria-label="Move down"' + (i < list.length - 1 ? "" : " disabled") + ">↓</button>" +
    '<button data-act="del" title="Delete" aria-label="Delete">✕</button></div></li>').join("")
    : '<li class="muted">No tasks yet. Click the button above to make them from the brief, or add your own below.</li>';
}
function editTodo(li) {
  const id = li.dataset.id, t = (ASSIGN.todos || []).find((x) => x.id === id), box = li.querySelector(".todo-text");
  if (!t || !box) return;
  box.outerHTML = '<input class="todo-edit" value="' + esc(t.text) + '">';
  const input = li.querySelector(".todo-edit");
  input.focus();
  input.select();
  let finished = false;
  const finish = (keep) => {
    if (finished) return;
    finished = true;
    try { if (keep) changeTodos((a) => E.todoOps.edit(a, id, input.value)); else renderTodos(); }
    catch (e) { note($("td-msg"), "warn", e.message); renderTodos(); }
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); else if (e.key === "Escape") finish(false); });
  input.addEventListener("blur", () => finish(true));
}
$("td-list").addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"), li = e.target.closest(".todo");
  if (!el || !li || !ASSIGN) return;
  const id = li.dataset.id, act = el.dataset.act;
  try {
    if (act === "tick") changeTodos((a) => E.todoOps.toggle(a, id, el.checked));
    else if (act === "edit") editTodo(li);
    else if (act === "up" || act === "down") {
      changeTodos((a) => E.todoOps.move(a, id, act === "up" ? -1 : 1));
      const b = $("td-list").querySelector('.todo[data-id="' + CSS.escape(id) + '"] [data-act="' + act + '"]');
      if (b && !b.disabled) b.focus();
    } else if (act === "del") changeTodos((a) => E.todoOps.remove(a, id));
  } catch (err) { note($("td-msg"), "bad", err.message); renderTodos(); }
});
function addTodo() {
  const v = $("td-new").value;
  try { changeTodos((a) => E.todoOps.add(a, v)); $("td-new").value = ""; $("td-msg").innerHTML = ""; }
  catch (e) { note($("td-msg"), "warn", e.message); }
  $("td-new").focus();
}
$("td-add").onclick = addTodo;
$("td-new").addEventListener("keydown", (e) => { if (e.key === "Enter") addTodo(); });
function todoResultNote(res) {
  note($("td-msg"), "good", res.added ? "Added " + res.added + " task" + (res.added === 1 ? "" : "s") + " from the brief." +
    (res.kept ? " Kept " + res.kept + " you'd ticked, added or edited." : "") : "Your list already covers everything in the brief.");
}
$("td-make").onclick = async () => {
  if (needAI()) return;
  const btn = $("td-make");
  busy(btn, true);
  $("td-basic").classList.add("hidden");
  $("td-msg").innerHTML = '<p class="thinking"></p>';
  try {
    const res = await E.makeTodos(llm(), assignments, reloadAssign());
    renderTodos();
    todoResultNote(res);
  } catch (e) {
    note($("td-msg"), "bad", e.message + " You can try again, or make a basic list from the brief's own bullet points.");
    $("td-basic").classList.remove("hidden");
  }
  onRetry(0);
  busy(btn, false);
};
$("td-basic").onclick = () => {
  let res;
  changeTodos((a) => { res = E.mergeTodos(a, E.todosFromBriefText(a)); });
  $("td-basic").classList.add("hidden");
  todoResultNote(res);
};
$("td-clear").onclick = () => {
  const n = changeTodos((a) => E.todoOps.clearDone(a));
  note($("td-msg"), "good", "Removed " + n + " ticked task" + (n === 1 ? "" : "s") + ".");
};
$("td-listen").onclick = () => {
  const list = (reloadAssign().todos || []).filter((t) => !t.done);
  Speech.play("To-do: " + ASSIGN.title, list.length ? "# Still to do\n\n" + list.map((t) => "- " + t.text + (t.tool ? ", using " + t.tool : "") + ".").join("\n") : "Everything on your to-do list is done.");
};

function showSub(name) {
  if (name === "learn" && ASSIGN) refreshLessonButtons();
  document.querySelectorAll("#ad-nav button").forEach((b) => b.classList.toggle("active", b.dataset.sub === name));
  ["learn", "todo", "res", "notes", "write", "aquiz", "brief"].forEach((s) => $("ad-" + s).classList.toggle("hidden", s !== name));
}
$("ad-nav").addEventListener("click", (e) => { if (e.target.dataset.sub) showSub(e.target.dataset.sub); });

// ---------------------------------------------------------------- classes ---
// A module's Classes: the teacher's slides from each class, turned into study
// notes. Kept apart from the module's assignments.
let SLDECK = null;
const PITCH_HELP = "The app can't open Pitch links by itself (Pitch only shows slides inside its own page). " +
  "Open the deck: if there's a download button, download the PDF and add it below. If not, take a screenshot of each slide " +
  "(on a Mac: Cmd+Shift+4, then drag over the slide) and add them all below, in order.";
$("sl-link").addEventListener("input", () => {
  const v = $("sl-link").value.trim(), box = $("sl-link-help");
  if (!v) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.className = "note " + (E.isPitchUrl(v) ? "warn" : "bad");
  box.innerHTML = E.isPitchUrl(v) ? esc(PITCH_HELP) + ' <a href="' + esc(v) + '" target="_blank" rel="noopener noreferrer">Open the deck in Pitch ↗</a>'
    : "That doesn't look like a Pitch link (it should start with https://pitch.com/). You can still add the slides below.";
});
$("sl-read").onclick = async () => {
  const files = $("sl-files").files, pasted = $("sl-paste").value;
  if (!(files && files.length) && !pasted.trim()) { note($("sl-msg"), "warn", "Add the PowerPoint (.pptx), the PDF or screenshots of the slides, or paste their text."); return; }
  const btn = $("sl-read"), key = MOD;
  busy(btn, true);
  try {
    let texts = [];
    if (files && files.length) texts = await E.readSlideFiles(files, (m) => { $("sl-msg").innerHTML = '<p class="muted">' + esc(m) + "</p>"; });
    if (pasted.trim()) texts = texts.concat(E.splitSlides(pasted));
    const deck = E.newDeck({title: $("sl-title").value, source: $("sl-link").value, slides: texts});
    const empty = deck.slides.filter((s) => !s.text).length;
    E.saveClass(store, key, deck);
    $("sl-files").value = ""; $("sl-paste").value = ""; $("sl-title").value = ""; $("sl-link").value = ""; $("sl-link-help").classList.add("hidden");
    $("sl-box").open = false;
    $("sl-msg").innerHTML = "";
    if (MOD !== key) return;
    openClass(deck.id, "Read " + deck.slides.length + " slide" + (deck.slides.length === 1 ? "" : "s") + "." +
      (empty ? " " + empty + " had no words I could read: add a line about what they showed, or leave them." : "") +
      " Check them, add what was said in class if you like, then click Make notes.");
  } catch (e) { note($("sl-msg"), "bad", e.message); }
  busy(btn, false);
};
function openClass(id, message) {
  flushClass();
  SLDECK = JSON.parse(JSON.stringify(E.getClass(store, MOD, id)));
  const d = SLDECK, hasNotes = !!(d.notes || "").trim();
  let html = '<div class="slide-editor"><div class="list-item"><h3 style="margin:0">' + esc(d.title) + ' <span class="saved-at" id="sl-saved">saved</span></h3>' +
    '<button class="btn secondary" id="sl-close">Close</button></div>' +
    (d.source ? '<p class="muted" style="margin:4px 0 0"><a href="' + esc(d.source) + '" target="_blank" rel="noopener noreferrer">Open the slides ↗</a></p>' : "") +
    (message ? '<div class="note good">' + esc(message) + "</div>" : "") +
    '<div class="btns"><button class="btn" id="sl-make">' + (hasNotes ? "Make the notes again" : "Make notes from these slides") + "</button>" +
    '<button class="btn secondary listen" id="sl-listen"' + (hasNotes ? "" : " disabled") + ">▶ Listen to these notes</button>" +
    (hasNotes && E.moduleTopics(modules.get(MOD)).length ? '<button class="btn secondary" id="sl-totopic">Add these notes to a topic</button>' : "") + "</div>" +
    '<div id="sl-make-msg"></div>' +
    '<div id="sl-notes-box"' + (hasNotes ? "" : ' class="hidden"') + '><label for="sl-notes">Notes for this class (you can edit them; they save automatically)</label>' +
    '<textarea id="sl-notes" style="min-height:320px">' + esc(d.notes || "") + "</textarea></div>" +
    "<details id=\"sl-slides\"" + (hasNotes ? "" : " open") + "><summary><b>Slides and what was said in class</b> <span class=\"muted\">(" + d.slides.length + " slides)</span></summary>" +
    '<p class="muted">Fix any text that came out wrong. Under each slide you can add what your teacher or the class said: the notes will include it. You can come back and add more after class, then make the notes again.</p>';
  d.slides.forEach((s, i) => {
    html += '<div class="slide-item" data-i="' + i + '"><div class="list-item"><b>Slide ' + (i + 1) + '</b><button class="btn secondary" data-act="del">Remove</button></div>' +
      '<textarea data-k="text" aria-label="Slide ' + (i + 1) + ' text" style="min-height:60px">' + esc(s.text) + "</textarea>" +
      '<textarea data-k="remarks" aria-label="Slide ' + (i + 1) + ' class remarks" style="min-height:44px" placeholder="What was said in class about this slide (optional)">' + esc(s.remarks || "") + "</textarea></div>";
  });
  html += "</details></div>";
  $("sl-editor").innerHTML = html;
  renderClasses();
  $("sl-editor").scrollIntoView({behavior: "smooth", block: "start"});
}
let classTimer = null, classMod = null;
function flushClass() {
  clearTimeout(classTimer);
  if (classTimer === null || !SLDECK || !classMod) { classTimer = null; return; }
  classTimer = null;
  try { E.saveClass(store, classMod, SLDECK); if ($("sl-saved")) $("sl-saved").textContent = "saved"; }
  catch (e) { if ($("sl-saved")) $("sl-saved").textContent = e.message; }
}
$("sl-editor").addEventListener("input", (e) => {
  if (!SLDECK) return;
  const box = e.target.closest(".slide-item");
  if (box) SLDECK.slides[+box.dataset.i][e.target.dataset.k] = e.target.value;
  else if (e.target.id === "sl-notes") SLDECK.notes = e.target.value;
  else return;
  if ($("sl-saved")) $("sl-saved").textContent = "saving...";
  clearTimeout(classTimer);
  classMod = MOD;
  classTimer = setTimeout(flushClass, 700);
});
$("sl-editor").addEventListener("focusout", () => flushClass());
window.addEventListener("pagehide", () => flushClass());
function closeClass() { flushClass(); SLDECK = null; $("sl-editor").innerHTML = ""; renderClasses(); }
$("sl-editor").addEventListener("click", safe(async (e) => {
  const t = e.target;
  if (t.dataset.act === "del") {
    const i = +t.closest(".slide-item").dataset.i;
    if (SLDECK.slides.length <= 1) { note($("sl-make-msg"), "warn", "A class needs at least one slide. To remove the whole class, use Delete in the list above."); return; }
    flushClass();
    SLDECK.slides.splice(i, 1);
    E.saveClass(store, MOD, SLDECK);
    openClass(SLDECK.id);
    $("sl-slides").open = true;
  } else if (t.id === "sl-close") {
    closeClass();
  } else if (t.id === "sl-totopic") {
    flushClass();
    $("sl-make-msg").innerHTML = '<div class="row" style="align-items:flex-end"><div><label for="sl-topic">Copy this class\'s notes to the end of the topic</label><select id="sl-topic">' +
      E.moduleTopics(modules.get(MOD)).map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + "</option>").join("") + "</select></div>" +
      '<div style="flex:0 0 auto"><button class="btn" id="sl-topic-go">Copy</button></div></div>';
  } else if (t.id === "sl-topic-go") {
    const id = $("sl-topic").value;
    try {
      const notes = (SLDECK.notes || "").trim();
      const tp = E.addToTopicNotes(store, MOD, id, /^## /.test(notes) ? notes : "## Class: " + SLDECK.title + "\n\n" + notes);
      renderTopics();
      note($("sl-make-msg"), "good", 'Copied into the notes of the topic "' + tp.name + '". The class keeps its own copy too.');
    } catch (err) { note($("sl-make-msg"), "bad", err.message); }
  } else if (t.id === "sl-listen") {
    flushClass();
    Speech.play("Class notes: " + SLDECK.title, SLDECK.notes || "");
  } else if (t.id === "sl-make") {
    if (needAI()) return;
    flushClass();
    if (E.classNotesEdited(SLDECK) && !confirm("You've edited these notes. Making them again replaces your edits. Continue? (Click Cancel and copy anything you want to keep first.)")) return;
    const deck = SLDECK, key = MOD;
    deck.slides = deck.slides.map((s) => ({text: E.cleanSlideText(s.text), remarks: String(s.remarks || "").trim()}));
    busy(t, true);
    const msg = $("sl-make-msg");
    try {
      const block = await E.slideNotes(llm(), modules.get(key), deck, (done, total) => {
        msg.innerHTML = '<p class="thinking"></p><p class="muted">Writing your notes: part ' + Math.min(done + 1, total) + " of " + total + "...</p>";
      });
      const fresh = E.getClass(store, key, deck.id);  // keep any remarks typed while the AI was writing
      fresh.notes = block; fresh.notes_made = block;
      E.saveClass(store, key, fresh);
      if (MOD === key && SLDECK && SLDECK.id === deck.id) openClass(deck.id, "Your notes for this class are ready below.");
    } catch (err) { note(msg, "bad", err.message); busy(t, false); }
  }
}));
function renderClasses() {
  const decks = (MOD && modules.has(MOD) ? E.moduleClasses(modules.get(MOD)) : []).slice().reverse();
  $("sl-decks").innerHTML = decks.length ? decks.map((d) => '<div class="list-item" data-id="' + esc(d.id) + '"><div><b>' + esc(d.title) + '</b><div class="muted">' +
    d.slides.length + " slide" + (d.slides.length === 1 ? "" : "s") + ((d.notes || "").trim() ? " · notes made" : " · no notes yet") +
    (d.slides.some((s) => s.remarks) ? " · with class remarks" : "") + '</div></div><div class="btns" style="margin-top:0">' +
    (SLDECK && SLDECK.id === d.id ? '<span class="muted">open below</span>' : '<button class="btn secondary" data-act="open">Open</button>') +
    '<button class="btn secondary" data-act="remove">Delete</button></div></div>').join("")
    : '<p class="muted">No classes yet. Add the slides from your first class above.</p>';
}
$("sl-decks").addEventListener("click", (e) => {
  const row = e.target.closest("[data-id]"), act = e.target.dataset.act;
  if (!row || !act) return;
  const id = row.dataset.id;
  if (act === "open") openClass(id);
  if (act === "remove") {
    if (!confirm("Delete this class: its slides, your class remarks and its notes?")) return;
    if (SLDECK && SLDECK.id === id) { SLDECK = null; clearTimeout(classTimer); classTimer = null; $("sl-editor").innerHTML = ""; }
    E.removeClass(store, MOD, id);
    renderClasses();
  }
});
function resetClasses() {
  flushClass();
  SLDECK = null;
  ["sl-msg", "sl-editor"].forEach((id) => ($(id).innerHTML = ""));
  $("sl-link-help").classList.add("hidden");
  $("sl-box").open = false;
  renderClasses();
}

// ------------------------------------------------------- videos and links ---
// One box shows a module's or an assignment's recommended searches and saved
// links. The searches are links to YouTube's (and others') search pages, so they
// always open real results. With a YouTube key, "Show top videos" lists actual
// videos from YouTube's own search.
const safeHref = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "#");
const ext = (u, text, cls) => '<a href="' + esc(safeHref(u)) + '" target="_blank" rel="noopener noreferrer"' + (cls ? ' class="' + cls + '"' : "") + ">" + text + "</a>";
const VIDEO_CACHE = new Map();
function resBox(el, getOwner) {
  const st = {editing: null};
  const owner = () => getOwner();
  const data = () => {
    const o = owner();
    if (o.kind === "module") return {res: E.moduleResources(modules.get(o.id)), from: "this module's subtopics"};
    const a = assignments.get(o.id), m = modules.has(a.module) ? modules.get(a.module) : null;
    return {res: E.assignmentResources(a, m), from: (a.concepts || []).length ? "this assignment's key concepts" : "the module's subtopics"};
  };
  const msg = (kind, text) => note(el.querySelector('[data-role="msg"]'), kind, text);
  function render(keepMsg) {
    const o = owner(), {res, from} = data(), hasKey = !!E.loadYouTubeKey(store);
    const oldMsg = keepMsg ? el.querySelector('[data-role="msg"]').innerHTML : "";
    const about = o.kind === "module" ? "your notes, classes and assignment briefs" : "the brief, its rubric and your to-do list";
    el.innerHTML =
      '<p class="muted">' + (res.ai ? "Suggested by the AI from " + about + "." : "Made from " + esc(from) + ". Click <b>Suggest with AI</b> to tailor them to " + about + ".") +
      " Each one is a search, so it opens real, up-to-date results: pick a good video and save it below.</p>" +
      '<div class="btns" style="margin-top:0"><button class="btn" data-act="suggest">' + (res.ai ? "Suggest again with AI" : "Suggest with AI") + "</button>" +
      (res.ai ? '<button class="btn secondary" data-act="reset">Back to the basic list</button>' : "") + "</div>" +
      '<div data-role="msg">' + oldMsg + "</div>" +
      (res.topics.length ? res.topics.map((t, i) => {
        const links = E.searchLinks(t);
        return '<div class="res-topic" data-i="' + i + '"><div class="list-item"><div><b>' + esc(t.title) + "</b>" + (t.why ? '<div class="muted">' + esc(t.why) + "</div>" : "") +
          "</div>" + ext(links[0].url, "▶ YouTube", "btn small") + "</div>" +
          '<div class="res-more">Also search: ' + links.slice(1).map((l) => ext(l.url, esc(l.label))).join(" · ") +
          (hasKey ? ' · <button class="linkish" data-act="videos">Show top videos</button>' : "") + "</div>" +
          '<div class="res-videos"></div></div>';
      }).join("") : '<p class="muted">Add some subtopics to this module (Edit module) or click Suggest with AI.</p>') +
      (hasKey ? "" : '<p class="muted res-tip">Want actual videos listed here instead of just searches? Add a free YouTube key in Settings (optional).</p>') +
      '<h3>My saved links</h3><div class="res-links">' + (res.links.length ? res.links.map((l) =>
        '<div class="list-item" data-id="' + esc(l.id) + '"><div class="res-link">' + ext(l.url, esc(l.title) + " ↗") + '<div class="muted">' + esc(E.linkHost(l.url)) +
        (l.note ? " · " + esc(l.note) : "") + '</div></div><div class="btns" style="margin-top:0"><button class="btn secondary" data-act="edit-link">Edit</button>' +
        '<button class="btn secondary" data-act="del-link">Delete</button></div></div>').join("")
        : '<p class="muted">Nothing saved yet. Found a good video or page? Save it here so it stays with this ' + o.kind + ".</p>") + "</div>" +
      '<details class="slides-box res-form"' + (st.editing ? " open" : "") + '><summary><b>' + (st.editing ? "Edit this link" : "＋ Save a link") +
      '</b> <span class="muted">(a video, article or website)</span></summary>' +
      '<label>Web address</label><input data-f="url" type="url" placeholder="https://www.youtube.com/watch?v=...">' +
      '<label>Title (optional)</label><input data-f="title" placeholder="e.g. Gain staging in 5 minutes">' +
      '<label>Note (optional)</label><textarea data-f="note" style="min-height:60px" placeholder="Why it\'s useful, or the part to watch"></textarea>' +
      '<div class="btns"><button class="btn" data-act="save-link">' + (st.editing ? "Save changes" : "Save link") + '</button>' +
      (st.editing ? '<button class="btn secondary" data-act="cancel-link">Cancel</button>' : "") + '</div><div data-role="form-msg"></div></details>';
    if (st.editing) {
      const l = res.links.find((x) => x.id === st.editing);
      if (!l) { st.editing = null; return render(keepMsg); }
      for (const f of ["url", "title", "note"]) el.querySelector('[data-f="' + f + '"]').value = l[f] || "";
    }
  }
  async function showVideos(i, btn) {
    const t = data().res.topics[i], box = el.querySelector('.res-topic[data-i="' + i + '"] .res-videos');
    if (!t || !box) return;
    if (box.innerHTML) { box.innerHTML = ""; btn.textContent = "Show top videos"; return; }
    busy(btn, true);
    thinking(box);
    try {
      let vids = VIDEO_CACHE.get(t.query);
      if (!vids) { vids = await E.youtubeVideos(E.loadYouTubeKey(store), t.query); VIDEO_CACHE.set(t.query, vids); }
      box.innerHTML = vids.length ? '<p class="muted">Top results from YouTube\'s search:</p>' + vids.map((v) =>
        '<div class="list-item res-video"><div>' + ext(v.url, esc(v.title) + " ↗") + '<div class="muted">' + esc([v.channel, v.year].filter(Boolean).join(" · ")) +
        '</div></div><button class="btn secondary" data-act="save-video" data-url="' + esc(v.url) + '" data-title="' + esc(v.title) + '">Save</button></div>').join("")
        : '<p class="muted">YouTube found nothing for this. Try the search link instead.</p>';
      btn.textContent = "Hide videos";
    } catch (e) { note(box, "bad", e.message); }
    busy(btn, false);
  }
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || !el.contains(b)) return;
    const act = b.dataset.act, o = owner();
    try {
      if (act === "suggest") {
        if (needAI()) return;
        busy(b, true);
        thinking(el.querySelector('[data-role="msg"]'));
        try {
          if (o.kind === "module") {
            await E.suggestModuleResources(llm(), store, o.id);
            render(); msg("good", "Here are searches picked for this module. They open real YouTube results.");
          } else {
            const r = await E.suggestAssignmentResources(llm(), store, o.id);
            reloadAssign(); renderTodos(); render();
            msg("good", "Here are searches picked for this brief." + (r.tasks ? " Each task on your to-do list now has its own ▶ Find a lesson link too." : ""));
          }
        } finally { onRetry(0); busy(b, false); }
      } else if (act === "reset") {
        E.resetResourceTopics(store, o); if (o.kind === "assignment") reloadAssign(); render();
      } else if (act === "videos") await showVideos(+b.closest(".res-topic").dataset.i, b);
      else if (act === "save-video") {
        E.linkOps.add(store, o, {url: b.dataset.url, title: b.dataset.title});
        if (o.kind === "assignment") reloadAssign();
        b.textContent = "Saved"; b.disabled = true;
        const fresh = data().res;
        // keep any open video lists while the saved links refresh
        const keepVideos = Array.from(el.querySelectorAll(".res-videos")).map((x) => x.innerHTML);
        render(true);
        el.querySelectorAll(".res-videos").forEach((x, i) => { x.innerHTML = keepVideos[i] || ""; });
        el.querySelectorAll('[data-act="save-video"]').forEach((x) => { if (fresh.links.some((l) => l.url === x.dataset.url)) { x.textContent = "Saved"; x.disabled = true; } });
        el.querySelectorAll('.res-topic').forEach((x) => { const v = x.querySelector(".res-videos"), btn = x.querySelector('[data-act="videos"]'); if (v.innerHTML && btn) btn.textContent = "Hide videos"; });
      } else if (act === "save-link") {
        const f = {};
        for (const k of ["url", "title", "note"]) f[k] = el.querySelector('[data-f="' + k + '"]').value;
        try {
          if (st.editing) E.linkOps.update(store, o, st.editing, f); else E.linkOps.add(store, o, f);
        } catch (err) { note(el.querySelector('[data-role="form-msg"]'), "warn", err.message); return; }
        const was = st.editing; st.editing = null;
        if (o.kind === "assignment") reloadAssign();
        render(); msg("good", was ? "Link updated." : "Link saved.");
      } else if (act === "cancel-link") { st.editing = null; render(); }
      else if (act === "edit-link") { st.editing = b.closest("[data-id]").dataset.id; render(); el.querySelector(".res-form").scrollIntoView({block: "nearest"}); el.querySelector('[data-f="url"]').focus(); }
      else if (act === "del-link") {
        if (!confirm("Delete this saved link?")) return;
        E.linkOps.remove(store, o, b.closest("[data-id]").dataset.id);
        if (o.kind === "assignment") reloadAssign();
        st.editing = null; render();
      }
    } catch (err) { msg("bad", err.message); }
  });
  return {render: () => { st.editing = null; render(); }};
}
const modRes = resBox($("mv-res"), () => ({kind: "module", id: MOD}));
const asgRes = resBox($("ad-res-body"), () => ({kind: "assignment", id: ASSIGN.id}));

// --------------------------------------------------------------- settings ---
const KEYLESS = ["auto", "chrome", "pollinations", "webllm"];
const AI_TEXT = {
  auto: "Recommended. Works straight away with no account or key. Uses Chrome's built-in AI if this computer has it, " +
    "otherwise the private AI if you've downloaded it, otherwise the free shared AI. If one stops working it switches to the next.",
  chrome: "Private: everything stays on this computer. Free, no account. Needs a recent Chrome on a newer computer " +
    "(Google lists macOS 13+ or Windows 10/11 with 16 GB of memory).",
  pollinations: "No account or key. Your questions and any assignment text are sent to Pollinations, a free public service " +
    "run by a third party, with no guarantee it stays available. Slow: it lets each person send roughly one request every " +
    "45 seconds, so a 10-question quiz can take several minutes. Generate questions ahead of time to avoid waits.",
  webllm: "Private: downloads a small AI (about 1 GB) into this browser once, then runs on this computer, even offline. " +
    "Needs a fairly recent computer and Chrome (WebGPU). Its answers are simpler and less accurate than the online AIs.",
};
let AI_STATUS = {};
function advancedKeys() {
  return Object.keys(E.PROVIDERS).filter((k) => !KEYLESS.includes(k) && (!E.PROVIDERS[k].localOnly || E.isLocalPage()));
}
async function refreshAIStatus() {
  const chrome = await E.chromeAIStatus();
  const gpu = await E.webgpuSupported();
  const ready = (store.get("meta", {}) || {}).webllm_ready;
  AI_STATUS = {
    chrome: chrome === "available" ? ["good", "ready on this computer"] : chrome === "unavailable" ? ["bad", "not available on this computer"]
      : ["", "Chrome needs a large one-time download first"],
    webllm: ready ? ["good", "downloaded"] : gpu ? ["", "not downloaded yet"] : ["bad", "not supported on this computer"],
    pollinations: ["", "slow, shared"],
    auto: ["good", "no setup"],
  };
  AI_STATUS.chromeRaw = chrome; AI_STATUS.gpu = gpu;
  renderAIOptions();
}
function renderAIOptions() {
  const cur = SETTINGS.provider;
  const rows = KEYLESS.map((k) => {
    const st = AI_STATUS[k] || ["", ""];
    const off = (k === "chrome" && AI_STATUS.chromeRaw === "unavailable") || (k === "webllm" && AI_STATUS.gpu === false);
    return '<label class="ai-opt' + (cur === k ? " on" : "") + (off ? " off" : "") + '"><input type="radio" name="ai" value="' + k + '"' +
      (cur === k ? " checked" : "") + (off ? " disabled" : "") + "><div><b>" + esc(E.PROVIDERS[k].label) + "</b>" +
      (st[1] ? '<span class="tag ' + st[0] + '">' + esc(st[1]) + "</span>" : "") + '<p class="why">' + esc(AI_TEXT[k]) + "</p></div></label>";
  });
  const keyed = !KEYLESS.includes(cur);
  rows.push('<label class="ai-opt' + (keyed ? " on" : "") + '"><input type="radio" name="ai" value="__own"' + (keyed ? " checked" : "") +
    "><div><b>My own free key</b>" + (keyed ? '<span class="tag good">' + esc(SETTINGS.label) + "</span>" : "") +
    '<p class="why">Fastest and most reliable. Takes about a minute to set up with a Google, Groq or OpenRouter account. Set it up under Advanced below.</p></div></label>');
  $("ai-options").innerHTML = rows.join("");
  $("webllm-box").classList.toggle("hidden", cur !== "webllm" || !!(store.get("meta", {}) || {}).webllm_ready);
}
$("ai-options").addEventListener("change", (e) => {
  const k = e.target.value;
  if (k === "__own") { $("adv").open = true; $("set-key").focus(); return; }
  E.saveSettings(store, {provider: k});
  SETTINGS = E.loadSettings(store);
  showStatus();
  renderAIOptions();
  note($("set-msg"), "good", "Now using: " + SETTINGS.label + ".");
});
$("webllm-go").onclick = async () => {
  const btn = $("webllm-go");
  busy(btn, true);
  $("webllm-bar").classList.remove("hidden");
  try {
    await new E.WebLLMClient({}, {store, onProgress: (text, frac) => { $("webllm-msg").textContent = text; if (frac != null) $("webllm-bar").value = frac; }}).engine();
    $("webllm-msg").textContent = "Done. The private AI is ready and works offline from now on.";
    refreshAIStatus();
  } catch (e) { $("webllm-msg").textContent = e.message; }
  $("webllm-bar").classList.add("hidden");
  busy(btn, false);
};
function fillSettings() {
  const sel = $("set-provider"), keys = advancedKeys();
  sel.innerHTML = keys.map((k) => '<option value="' + k + '">' + esc(E.PROVIDERS[k].label) + "</option>").join("");
  const last = (store.get("settings", {}) || {}).lastKeyed;
  sel.value = keys.includes(SETTINGS.provider) ? SETTINGS.provider : keys.includes(last) ? last : "gemini";
  if (keys.includes(SETTINGS.provider)) $("adv").open = true;
  renderAIOptions();
  refreshAIStatus();
  onProvider(true);
  fillBackupInfo();
  fillYouTube();
}
function currentForm() {
  const k = $("set-provider").value, p = E.PROVIDERS[k], saved = E.loadSettings(store, k);
  const typed = $("set-key").value.trim();
  return {provider: k, label: p.label, needsKey: p.needsKey, kind: p.kind,
    url: k === "custom" ? $("set-url").value.trim() : p.url,
    apiKey: typed || saved.apiKey,
    model: modelValue() || p.model};
}
function modelValue() {
  const pick = $("set-model-pick").value;
  return pick && pick !== "__type" ? pick : $("set-model").value.trim();
}
function onProvider() {
  const k = $("set-provider").value, p = E.PROVIDERS[k], saved = E.loadSettings(store, k);
  $("set-url").value = k === "custom" ? saved.url : "";
  $("set-url-wrap").classList.toggle("hidden", k !== "custom");
  $("set-model-wrap").classList.toggle("hidden", k === "local");
  $("set-key-wrap").classList.toggle("hidden", !p.needsKey);
  $("set-key").value = "";
  $("set-key").placeholder = saved.apiKey ? "Saved in this browser. Leave blank to keep it." : "Paste your key";
  $("set-keylink").innerHTML = p.keyUrl ? 'Get a free key at <a href="' + esc(p.keyUrl) + '" target="_blank" rel="noopener">' + esc(p.keyUrl) + "</a>" :
    (k === "local" ? "Make sure llama-server is running (see README)." : "");
  $("adv-msg").innerHTML = "";
  MODELS = null;
  setModelChoices(null, saved.model || p.model);
  if (k !== "local") loadModels(true);
}
// models: the service's list (null if not loaded). strict: that list is the
// whole truth (Google's own list), so a saved model missing from it is swapped
// for the nearest one. Returns the model it switched away from, if any.
function setModelChoices(models, want, strict) {
  const sel = $("set-model-pick"), k = $("set-provider").value;
  const ids = (models || []).map((m) => m.id);
  let replaced = null;
  if (strict && want && ids.length && !ids.includes(want)) { replaced = want; want = E.nearestModel(want, ids, k); }
  if (want && !ids.includes(want)) ids.unshift(want);  // keep the saved one visible even if not listed
  sel.innerHTML = ids.map((id) => {
    const m = (models || []).find((x) => x.id === id);
    return '<option value="' + esc(id) + '">' + esc(id) + (m && m.free && k === "openrouter" ? " (free)" : "") + "</option>";
  }).join("") + '<option value="__type">Type a model name myself...</option>';
  sel.value = want && ids.includes(want) ? want : (ids[0] || "__type");
  $("set-model").value = want || "";
  $("set-model-type-wrap").classList.toggle("hidden", sel.value !== "__type");
  return replaced;
}
$("set-model-pick").onchange = () => $("set-model-type-wrap").classList.toggle("hidden", $("set-model-pick").value !== "__type");
async function loadModels(quiet) {
  const f = currentForm(), msg = $("set-model-msg");
  if (f.provider === "local") return;
  if (f.needsKey && !f.apiKey && f.provider !== "openrouter") {
    msg.textContent = "Paste your key, then click Refresh list to see the available models.";
    return;
  }
  if (f.provider === "custom" && !f.url) { msg.textContent = "Enter the API address first."; return; }
  msg.textContent = "Loading the list of models...";
  const want = modelValue() || f.model, strict = !!E.PROVIDERS[f.provider].modelsUrl;
  try {
    MODELS = await E.listModels(f);
    if ($("set-provider").value !== f.provider) return;  // switched service while loading
    const gone = setModelChoices(MODELS, want, strict);
    msg.textContent = MODELS.length + " models available for your key." + (gone
      ? " " + gone + " isn't available any more, so " + modelValue() + " is picked instead. Click Save to use it."
      : " Pick one, or keep the suggested one.");
  } catch (e) {
    if ($("set-provider").value !== f.provider) return;
    const backup = E.FALLBACK_MODELS[f.provider];
    if (backup) {
      MODELS = backup.map((id) => ({id, free: false}));
      setModelChoices(MODELS, want);
      msg.textContent = e.message + " Showing the usual models instead.";
      return;
    }
    msg.textContent = e.message + " You can type a model name instead.";
    if (!quiet) { $("set-model-pick").value = "__type"; $("set-model-type-wrap").classList.remove("hidden"); }
  }
}
$("set-load-models").onclick = () => loadModels(false);
$("set-key").addEventListener("change", () => loadModels(true));
$("set-url").addEventListener("change", () => loadModels(true));
$("set-provider").onchange = () => onProvider();
$("set-save").onclick = () => {
  const f = currentForm();
  if (f.provider === "custom" && !/^https?:\/\//.test(f.url)) { note($("adv-msg"), "bad", "Enter the API address (it starts with https://)."); return; }
  if (f.needsKey && !f.apiKey) { note($("adv-msg"), "bad", "Paste your API key first."); return; }
  try {
    E.saveSettings(store, f);
    store.set("settings", Object.assign(store.get("settings", {}), {lastKeyed: f.provider}));
    SETTINGS = E.loadSettings(store);
    showStatus();
    $("banner").innerHTML = "";
    onProvider();
    renderAIOptions();
    note($("adv-msg"), "good", "Saved. Now using " + SETTINGS.label + " · " + SETTINGS.model + ". Click Test the AI to check it works.");
  } catch (e) { note($("adv-msg"), "bad", e.message); }
};
$("set-check").onclick = async () => {
  thinking($("set-msg"));
  try { note($("set-msg"), "good", await llm().check()); } catch (e) { note($("set-msg"), "bad", e.message); }
  onRetry(0);
};
$("set-forget").onclick = () => {
  const k = $("set-provider").value;
  if (!confirm("Remove your " + E.PROVIDERS[k].label + " key from this browser? Your work stays.")) return;
  const saved = E.loadSettings(store, k);
  const was = SETTINGS.provider;
  E.saveSettings(store, Object.assign({}, saved, {provider: k, apiKey: ""}));
  E.saveSettings(store, {provider: was === k ? "auto" : was});  // switch back to no-setup if that key was in use
  SETTINGS = E.loadSettings(store);
  showStatus();
  fillSettings();
  note($("adv-msg"), "good", "Key removed from this browser." + (was === k ? " Switched to Automatic (no setup)." : ""));
};

// Optional YouTube key, for listing actual videos under each search.
function fillYouTube() {
  const k = E.loadYouTubeKey(store);
  $("yt-key").value = ""; $("yt-key").placeholder = k ? "Saved (ends in " + k.slice(-4) + ")" : "Paste your key";
  $("yt-forget").classList.toggle("hidden", !k);
}
$("yt-save").onclick = async () => {
  const k = $("yt-key").value.trim();
  if (!k) { note($("yt-msg"), "warn", "Paste your key first."); return; }
  const btn = $("yt-save");
  busy(btn, true); thinking($("yt-msg"));
  try {
    await E.youtubeVideos(k, "gain staging explained");
    E.saveYouTubeKey(store, k); fillYouTube();
    note($("yt-msg"), "good", "Key works and is saved. Open a module's Videos and links and click Show top videos.");
  } catch (e) { note($("yt-msg"), "bad", e.message); }
  busy(btn, false);
};
$("yt-forget").onclick = () => { E.saveYouTubeKey(store, ""); fillYouTube(); note($("yt-msg"), "good", "YouTube key removed. The search links still work."); };
function fillPixabay() {
  const k = M.loadPixabayKey(store);
  $("px-key").value = ""; $("px-key").placeholder = k ? "Saved (ends in " + k.slice(-4) + ")" : "Paste your key";
  $("px-forget").classList.toggle("hidden", !k);
}
$("px-save").onclick = async () => {
  const k = $("px-key").value.trim();
  if (!k) { note($("px-msg"), "warn", "Paste your key first."); return; }
  busy($("px-save"), true); thinking($("px-msg"));
  try {
    await M.searchPictures("pixabay", "piano", k);
    M.savePixabayKey(store, k); fillPixabay();
    note($("px-msg"), "good", "Key works and is saved. Pixabay now shows up in Find a picture on your slides.");
  } catch (e) { note($("px-msg"), "bad", e.message); }
  busy($("px-save"), false);
};
$("px-forget").onclick = () => { M.savePixabayKey(store, ""); fillPixabay(); note($("px-msg"), "good", "Pixabay key removed. Openverse and Wikimedia Commons still work."); };

// ------------------------------------------------------------ backups ---
function fillBackupInfo() {
  const meta = store.get("meta", {}) || {};
  $("bk-last").textContent = meta.last_backup ? "Last backup downloaded: " + meta.last_backup.replace("T", " ").slice(0, 16) : "No backup downloaded yet.";
  $("bk-legacy").classList.toggle("hidden", !E.isLocalPage());
  $("share-link").textContent = location.protocol === "https:" ? location.origin + location.pathname : "(appears here once the app is online)";
  $("version").textContent = "Learning Engine " + E.APP_VERSION;
}
async function downloadBackup() {
  const data = E.exportBackup(store);
  data.decks = store.get("decks", {}) || {};
  try { data.media = await M.mediaForBackup(data.assignments, data.decks); } catch (e) { showBanner("warn", "Your pictures couldn't be read, so this backup has your work without them."); }
  download("learning-engine-backup-" + E.todayStr() + ".json", JSON.stringify(data, null, 1), "application/json");
  store.set("meta", Object.assign(store.get("meta", {}) || {}, {last_backup: E.nowIso()}));
  fillBackupInfo();
}
$("bk-download").onclick = safe(downloadBackup);
$("bk-zip").onclick = safe(() => download("learning-engine-modules-" + E.todayStr() + ".zip", E.makeZip(E.moduleFiles(store)), "application/zip"));
$("bk-file").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const counts = E.importBackup(store, data), extra = await restoreSlidesAndPictures(data);
    note($("bk-msg"), "good", "Restored: " + counts.questions + " questions, progress for " + counts.topics + " topics and " + counts.assignments + " assignments" + (counts.modules ? ", " + counts.modules + " modules" : "") + extra + ".");
  } catch (err) { note($("bk-msg"), "bad", err instanceof SyntaxError ? "That file isn't a Learning Engine backup." : err.message); }
};
// Teaching slide decks and pictures from a backup (added or replaced by id).
async function restoreSlidesAndPictures(data) {
  let decks = 0, pictures = 0;
  if (data && data.decks && typeof data.decks === "object") {
    const all = store.get("decks", {}) || {};
    for (const [id, d] of Object.entries(data.decks)) { const c = M.cleanDeck(Object.assign({}, d, {id})); if (c && c.id === id) { all[id] = c; decks++; } }
    store.set("decks", all);
  }
  try { pictures = await M.restoreMedia(data && data.media); } catch (e) { showBanner("warn", "Your work was restored, but this browser wouldn't store the pictures: " + e.message); }
  return (decks ? ", " + decks + " slide decks" : "") + (pictures ? ", " + pictures + " pictures" : "");
}
$("bk-legacy").onclick = async () => {
  thinking($("bk-msg"));
  try {
    const r = await fetch("api/export");
    if (!r.ok) throw new Error("Couldn't read the app folder (HTTP " + r.status + "). Start the app with `python main.py web`.");
    const counts = E.importBackup(store, await r.json());
    note($("bk-msg"), "good", "Brought in " + counts.questions + " questions, progress for " + counts.topics + " topics and " + counts.assignments + " assignments" + (counts.modules ? ", " + counts.modules + " modules" : "") + ".");
  } catch (err) { note($("bk-msg"), "bad", err.message); }
};
$("bk-wipe").onclick = () => {
  if (!confirm("Delete ALL your progress, questions, assignments and your key from this browser? Download a backup first if you might want it.")) return;
  for (const k of store.keys("")) store.remove(k);
  try { indexedDB.deleteDatabase("learning-engine-media"); } catch (e) { /* nothing stored */ }
  location.reload();
};
function maybeRemindBackup() {
  if (!E.hasAnyWork(store)) return;
  const meta = store.get("meta", {}) || {}, last = (meta.last_backup || "").slice(0, 10);
  if (!last || last <= E.addDays(E.todayStr(), -7))
    showBanner("warn", "Your work is saved in this browser. It's a good idea to download a backup now and then.", "Download a backup", downloadBackup);
}

// --------------------------------------------------------- install & share ---
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("install-btn").classList.remove("hidden");
});
$("install-btn").onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  $("install-btn").classList.add("hidden");
};
window.addEventListener("appinstalled", () => $("install-btn").classList.add("hidden"));
$("share-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("share-link").textContent); $("share-copy").textContent = "Copied"; }
  catch (e) { $("share-copy").textContent = "Select the link and copy it"; }
};
// Other tabs of the app may change your data: keep this one in step.
window.addEventListener("storage", (e) => {
  if (e.key === "le:settings") { SETTINGS = E.loadSettings(store); showStatus(); }
});

// ------------------------------------------------------------------ themes ---
function applyTheme(t) {
  const root = document.documentElement;
  if (t.name === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t.name);
  if (t.size === "normal") root.removeAttribute("data-size"); else root.setAttribute("data-size", t.size);
  const th = E.THEMES.find((x) => x.key === t.name);
  document.querySelector('meta[name="theme-color"]').setAttribute("content", th && th.bg ? th.bg : "#2563eb");
}
function fillThemes() {
  const cur = E.loadTheme(store);
  $("themes").innerHTML = E.THEMES.map((t) => '<button class="theme-swatch' + (t.key === "system" ? " system" : "") + (t.key === cur.name ? " on" : "") + '"' +
    (t.key === "system" ? "" : ' data-theme="' + t.key + '"') + ' data-pick="' + t.key + '" role="radio" aria-checked="' + (t.key === cur.name) + '">' +
    '<span class="mini"><span class="dot" style="background:' + (t.key === "system" ? "#2563eb" : "var(--accent)") + '"></span><span class="bar"></span></span>' +
    "<span>" + esc(t.label) + "</span></button>").join("");
  $("text-size").innerHTML = E.TEXT_SIZES.map((x) => '<option value="' + x.key + '">' + esc(x.label) + "</option>").join("");
  $("text-size").value = cur.size;
}
$("themes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pick]");
  if (!b) return;
  applyTheme(E.saveTheme(store, {name: b.dataset.pick}));
  fillThemes();
});
$("text-size").onchange = () => applyTheme(E.saveTheme(store, {size: $("text-size").value}));
window.addEventListener("storage", (e) => { if (e.key === "le:theme") applyTheme(E.loadTheme(store)); });

// ------------------------------------------------------------- read aloud ---
// Reads a lesson in short pieces with the chosen teacher voice. In "Teach it" mode
// the AI first turns the text into a spoken lesson (natural pauses, key points
// stressed); speaking starts as soon as its first lines arrive. Pausing remembers
// the piece you were on, so resume, skip and changing the teacher work instantly.
const Speech = (() => {
  const synth = window.speechSynthesis;
  const supported = !!(synth && window.SpeechSynthesisUtterance);
  // segs: [{text, key, pause}]; done: false while the AI is still preparing more.
  let segs = [], idx = 0, playing = false, waiting = false, done = true, token = 0, session = 0, timer = null, status = "";
  function allVoices() { return supported ? synth.getVoices() : []; }
  function teachers() {
    const sp = E.loadSpeech(store);
    return E.teacherVoices(allVoices(), {lang: navigator.language || "en-GB", allLanguages: sp.allLanguages});
  }
  function currentVoice() {
    const sp = E.loadSpeech(store), list = allVoices();
    return list.find((v) => (v.voiceURI || v.name) === sp.voice) || null;
  }
  function fillSelect(sel, withAccentGroups) {
    const list = teachers(), sp = E.loadSpeech(store);
    if (!list.length) { sel.innerHTML = '<option value="">Default voice</option>'; return list; }
    if (withAccentGroups) {
      const groups = {};
      list.forEach((t) => (groups[t.accent] = groups[t.accent] || []).push(t));
      sel.innerHTML = Object.entries(groups).map(([acc, ts]) => '<optgroup label="' + esc(acc) + '">' +
        ts.map((t) => '<option value="' + esc(t.id) + '">' + esc(t.name + (t.online ? " (needs internet)" : "")) + "</option>").join("") + "</optgroup>").join("");
    } else {
      sel.innerHTML = list.map((t) => '<option value="' + esc(t.id) + '">' + esc(t.label) + "</option>").join("");
    }
    sel.value = list.some((t) => t.id === sp.voice) ? sp.voice : list[0].id;
    return list;
  }
  function fillRate(sel) {
    sel.innerHTML = E.SPEECH_PACES.map((p) => '<option value="' + p.rate + '">' + esc(p.label) + "</option>").join("");
    sel.value = String(E.loadSpeech(store).rate);
  }
  function show() {
    const on = segs.length > 0 || !done;
    $("player").classList.toggle("hidden", !on);
    document.body.classList.toggle("playing", on);
    const finished = done && idx >= segs.length;
    $("pl-toggle").textContent = playing ? "Pause" : finished ? "Play again" : "Resume";
    $("pl-pos").textContent = segs.length ? "(" + Math.min(idx + 1, segs.length) + "/" + segs.length + (done ? "" : "+") + ")" : "";
    const cur = segs[Math.min(idx, segs.length - 1)];
    $("pl-caption").innerHTML = status ? '<span class="muted">' + esc(status) + "</span>" : cur ? (cur.key ? "<b>" + esc(cur.text) + "</b>" : esc(cur.text)) : "";
    $("pl-plain").classList.toggle("hidden", done || segs.length > 0);
  }
  function speakFrom(i) {
    const my = ++token;
    clearTimeout(timer);
    synth.cancel();
    idx = Math.max(0, Math.min(i, segs.length));
    if (idx >= segs.length) {
      waiting = playing && !done;  // the AI is still writing: carry on when more arrives
      if (done) playing = false;
      show();
      return;
    }
    waiting = false; playing = true; status = ""; show();
    const seg = segs[idx], sp = E.loadSpeech(store);
    const u = new SpeechSynthesisUtterance(seg.text);
    const v = currentVoice();
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = seg.key ? Math.max(0.6, sp.rate * 0.88) : sp.rate;  // key points: a little slower...
    u.pitch = seg.key ? 1.08 : 1;                               // ...and a little brighter
    u.onend = () => {
      if (my !== token || !playing) return;
      const gap = (seg.pause || 0) / Math.max(0.75, sp.rate);
      timer = setTimeout(() => { if (my === token && playing) speakFrom(idx + 1); }, gap);
    };
    u.onerror = (e) => {
      if (my !== token || e.error === "interrupted" || e.error === "canceled") return;
      playing = false; status = "Couldn't read this aloud (" + (e.error || "error") + "). Try another teacher."; show();
    };
    synth.speak(u);
  }
  function add(more) {
    if (!more.length) return;
    segs = segs.concat(more);
    if (waiting) speakFrom(idx); else show();
  }
  function finish() { done = true; if (waiting) { waiting = false; playing = false; } show(); }
  // Asks the AI to turn the text into a spoken lesson, part by part, speaking as it goes.
  async function prepare(my, title, text) {
    const parts = E.scriptSections(text), all = [];
    for (let p = 0; p < parts.length; p++) {
      const reader = new E.ScriptReader();
      try {
        for await (const chunk of llm().stream(E.prompts.spokenLesson(title, parts[p], p + 1, parts.length), {temperature: 0.5, maxTokens: 1800})) {
          if (my !== session) return;
          const got = reader.push(chunk);
          all.push(...got); add(got);
        }
        if (my !== session) return;
        const rest = reader.end();
        all.push(...rest); add(rest);
      } catch (e) {
        if (my !== session) return;
        // Couldn't prepare this part: read the rest as written so nothing is lost.
        const plain = E.speechPlan(parts.slice(p).join("\n\n"));
        if (!segs.length) showBanner("warn", "Your teacher couldn't prepare this (" + e.message.slice(0, 120) + "), so it's being read as written.");
        add(plain);
        if (!playing && !waiting) speakFrom(0);
        finish();
        onRetry(0);
        return;
      }
    }
    if (my !== session) return;
    onRetry(0);
    if (all.length) E.cacheScript(store, title, text, all);
    finish();
  }
  const api = {
    supported,
    play(title, text, opts) {
      if (!supported) { showBanner("warn", "This browser can't read aloud. Use Chrome, Edge or Safari."); return; }
      opts = opts || {};
      if (!E.speakableText(text)) { showBanner("warn", "There's nothing to read yet."); return; }
      const my = ++session;
      token++; clearTimeout(timer); synth.cancel();
      segs = []; idx = 0; playing = false; waiting = false; done = true; status = "";
      $("pl-title").textContent = title || "Reading aloud";
      fillSelect($("pl-voice"), false); fillRate($("pl-rate"));
      const teach = !opts.asWritten && E.loadSpeech(store).mode === "teach" && E.isConfigured(SETTINGS) && E.speakableText(text).length > 60;
      const cached = teach ? E.cachedScript(store, title || "", text) : null;
      if (!teach || cached) {
        segs = cached || E.speechPlan(text);
        speakFrom(0);
        return;
      }
      done = false; playing = true; waiting = true;
      status = "Your teacher is reading it through first...";
      api._source = {title, text};
      show();
      prepare(my, title || "", text);
    },
    asWritten() { if (api._source) api.play(api._source.title, api._source.text, {asWritten: true}); },
    pause() { token++; clearTimeout(timer); playing = false; waiting = false; synth.cancel(); show(); },
    toggle() { if (playing || waiting) api.pause(); else speakFrom(done && idx >= segs.length ? 0 : idx); },
    skip(n) { if (segs.length) { playing = true; speakFrom(idx + n); } },
    stop() { session++; token++; clearTimeout(timer); playing = false; waiting = false; done = true; synth.cancel(); segs = []; idx = 0; status = ""; show(); },
    restartPiece() { if (playing) speakFrom(idx); },
    fillSelect, fillRate, teachers,
  };
  if (supported && "onvoiceschanged" in synth) synth.addEventListener("voiceschanged", () => { if (!$("tab-settings").classList.contains("hidden")) fillSpeech(); });
  return api;
})();
$("pl-toggle").onclick = () => Speech.toggle();
$("pl-plain").onclick = () => Speech.asWritten();
$("pl-stop").onclick = () => Speech.stop();
$("pl-next").onclick = () => Speech.skip(1);
$("pl-back").onclick = () => Speech.skip(-1);
$("pl-voice").onchange = () => { E.saveSpeech(store, {voice: $("pl-voice").value}); Speech.restartPiece(); };
$("pl-rate").onchange = () => { E.saveSpeech(store, {rate: +$("pl-rate").value}); Speech.restartPiece(); };
window.addEventListener("pagehide", () => Speech.stop());

function fillSpeech() {
  $("sp-unsupported").classList.toggle("hidden", Speech.supported);
  $("sp-controls").classList.toggle("hidden", !Speech.supported);
  if (!Speech.supported) return;
  $("sp-all").checked = E.loadSpeech(store).allLanguages;
  document.querySelectorAll('input[name="sp-mode"]').forEach((r) => (r.checked = r.value === E.loadSpeech(store).mode));
  const list = Speech.fillSelect($("sp-voice"), true);
  Speech.fillRate($("sp-rate"));
  const accents = new Set(list.map((t) => t.accent));
  $("sp-count").textContent = list.length ? list.length + " teacher voices on this computer, in " + accents.size + (accents.size === 1 ? " accent or language." : " accents and languages.")
    : "Loading voices... If none appear, your computer may not have any installed (see below).";
}
$("sp-voice").onchange = () => E.saveSpeech(store, {voice: $("sp-voice").value});
$("sp-rate").onchange = () => E.saveSpeech(store, {rate: +$("sp-rate").value});
$("sp-modes").addEventListener("change", (e) => { if (e.target.name === "sp-mode") E.saveSpeech(store, {mode: e.target.value}); });
$("sp-all").onchange = () => { E.saveSpeech(store, {allLanguages: $("sp-all").checked}); fillSpeech(); };
$("sp-preview").onclick = () => {
  E.saveSpeech(store, {voice: $("sp-voice").value});
  const t = Speech.teachers().find((x) => x.id === $("sp-voice").value);
  Speech.play("Teacher preview", "Hi, I'm " + (t ? t.name.replace(/\s*\(.*\)$/, "") : "your teacher") +
    ". I can read your lessons, notes and feedback aloud, so you can listen while you're on the go.");
};
// Listen buttons that read a fixed part of the page.
$("aw-notes-listen").onclick = () => { flushNotes(); Speech.play("My notes: " + ASSIGN.title, $("aw-notes").value); };
$("ad-brief-listen").onclick = () => Speech.play("Brief: " + ASSIGN.title, ASSIGN.brief_text + (ASSIGN.rubric_text ? "\n\nMarking criteria.\n" + ASSIGN.rubric_text : ""));
$("mv-notes-listen").onclick = () => { const m = modules.get(MOD); Speech.play("Notes: " + m.name, [m.description, m.notes, $("mv-notes").value].filter(Boolean).join("\n\n")); };

// ------------------------------------------------------------------ start ---
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
applyTheme(E.loadTheme(store));
if (!Speech.supported) document.querySelectorAll(".listen").forEach((b) => b.classList.add("hidden"));
showStatus();
loadToday();
loadTopics();
if (!E.isConfigured(SETTINGS)) {
  showTab("settings");  // an own-key service with its key removed
} else if (!(store.get("meta", {}) || {}).welcomed) {
  store.set("meta", Object.assign(store.get("meta", {}) || {}, {welcomed: E.nowIso()}));
  if (SETTINGS.provider === "auto")
    showBanner("good", "Welcome! No setup needed: the app uses a free AI automatically. Pick a module and start a quiz, or open Modules to add your own class subjects. " +
      "(The free shared AI can be slow. For faster answers, add your own free key in Settings.)");
} else {
  maybeRemindBackup();
}
// Clears out pictures that nothing uses any more (deleted assignments, slides or decks).
M.cleanUpMedia(store.get("assignments", {}) || {}, store.get("decks", {}) || {}).catch(() => {});
