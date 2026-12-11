// Learning Engine: everything that isn't drawing the page.
// Runs entirely in the browser. Your AI key and your work are kept in this
// browser's storage and are only ever sent to the AI provider you choose.
// This mirrors the Python engine in ../engine (same data format), so backups
// move between the two.

export const APP_VERSION = "2.9.0";

// ---------------------------------------------------------------- settings ---

// "kind" says how we talk to it: "http" (OpenAI-style web API), "chrome"
// (Chrome's built-in Gemini Nano), "webllm" (a model downloaded into the
// browser) or "auto" (the best no-setup option that works, with fallbacks).
export const PROVIDERS = {
  auto: {
    kind: "auto", label: "Automatic (no setup)", url: "", model: "", needsKey: false, keyless: true,
  },
  chrome: {
    kind: "chrome", label: "Chrome's built-in AI", url: "", model: "Gemini Nano", needsKey: false, keyless: true,
  },
  pollinations: {
    kind: "http", label: "Free shared AI (Pollinations)",
    url: "https://text.pollinations.ai/openai", model: "", needsKey: false, keyless: true, slow: true,
  },
  webllm: {
    kind: "webllm", label: "Private AI on this computer", url: "", model: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    needsKey: false, keyless: true,
  },
  gemini: {
    label: "Google Gemini (free tier)",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    model: "gemini-flash-latest", needsKey: true, keyUrl: "https://aistudio.google.com/apikey",
    // Google's own model list says which models a key can use (and what they can do).
    modelsUrl: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
  },
  groq: {
    label: "Groq (free tier, very fast)",
    url: "https://api.groq.com/openai/v1/chat/completions",
    model: "llama-3.3-70b-versatile", needsKey: true, keyUrl: "https://console.groq.com/keys",
  },
  openrouter: {
    label: "OpenRouter (free models)",
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: "meta-llama/llama-3.3-70b-instruct:free", needsKey: true, keyUrl: "https://openrouter.ai/keys",
  },
  custom: {
    label: "Other OpenAI-compatible service", url: "", model: "", needsKey: true, keyUrl: "",
  },
  local: {
    label: "Local model (llama.cpp on this computer)",
    url: "http://localhost:8080/v1/chat/completions", model: "local", needsKey: false, keyUrl: "",
    localOnly: true,
  },
};
export const DEFAULT_PROVIDER = "auto";

export const TOPICS = {
  midi: {
    name: "MIDI (theory, protocol and practical use in DAWs)",
    subtopics: [
      "MIDI messages and channels", "note on/off, velocity and aftertouch",
      "control change, program change and automation", "MIDI timing, clock and sync",
      "MIDI in DAWs: recording, quantising and editing", "MIDI routing, ports and hardware connections",
      "General MIDI, MPE and MIDI 2.0", "music theory for MIDI programming",
    ],
  },
  sound: {
    name: "Applied sound principles (acoustics, signal processing, psychoacoustics)",
    subtopics: [
      "sound waves, frequency and wavelength", "decibels and signal levels",
      "room acoustics and reflections", "EQ and filters", "dynamics processing: compression and gating",
      "sampling, bit depth and digital audio", "phase and comb filtering",
      "psychoacoustics and perception of loudness",
    ],
  },
  live: {
    name: "Live sound techniques (PA setup, mic placement, gain staging, feedback)",
    subtopics: [
      "PA system setup and speaker placement", "microphone types and polar patterns",
      "mic placement for instruments and vocals", "gain staging through the signal chain",
      "feedback causes and management", "monitor mixes and wedges vs in-ear",
      "mixing desk signal flow, auxes and inserts", "soundcheck workflow and troubleshooting",
    ],
  },
};

export const DIFFICULTY_MIN = 1, DIFFICULTY_MAX = 5, DIFFICULTY_START = 2;
export const UP_AFTER = 3, DOWN_AFTER = 2, WEAK_THRESHOLD = 0.6;
export const DIFFICULTY_LABELS = {
  1: "beginner: basic definitions and facts",
  2: "foundation: core concepts and simple applications",
  3: "intermediate: applying concepts to realistic situations",
  4: "advanced: troubleshooting, trade-offs and multi-step reasoning",
  5: "expert: edge cases, deep theory and professional practice",
};
export const ASSIGNMENT_PREFIX = "assignment-";
const HISTORY_LIMIT = 1500;
const MAX_CONTEXT_CHARS = 6000;
export const BUSY_RETRY_DELAYS = [2, 5, 10];  // seconds, for HTTP 503 / 429
const JSON_RETRIES = 2;

// ----------------------------------------------------------------- storage ---
// A tiny wrapper so tests can use an in-memory store instead of localStorage.

export class Store {
  constructor(backend) {
    this.b = backend || memoryBackend();
  }
  get(key, fallback) {
    let raw = null;
    try { raw = this.b.getItem("le:" + key); } catch (e) { return fallback; }
    if (raw == null) return fallback;
    try { return JSON.parse(raw); } catch (e) {
      try { this.b.setItem("le:broken:" + key, raw); } catch (e2) { /* ignore */ }
      return fallback;
    }
  }
  set(key, value) {
    try {
      this.b.setItem("le:" + key, JSON.stringify(value));
    } catch (e) {
      throw new Error("Couldn't save: this browser's storage is full. Download a backup, " +
        "then delete old question banks or assignments.");
    }
  }
  remove(key) { try { this.b.removeItem("le:" + key); } catch (e) { /* ignore */ } }
  keys(prefix) {
    const out = [];
    try {
      for (let i = 0; i < this.b.length; i++) {
        const k = this.b.key(i);
        if (k && k.startsWith("le:" + prefix)) out.push(k.slice(3 + prefix.length));
      }
    } catch (e) { /* ignore */ }
    return out.sort();
  }
}

export function memoryBackend() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => Array.from(m.keys())[i] || null,
    get length() { return m.size; },
  };
}

export function nowIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" +
    pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}
export function todayStr(d) {
  d = d || new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
export function addDays(dayStr, n) {
  const [y, m, d] = dayStr.split("-").map(Number);
  return todayStr(new Date(y, m - 1, d + n));
}

export function isLocalPage(loc) {
  const h = (loc || (typeof location !== "undefined" ? location : {})).hostname || "";
  return h === "localhost" || h === "127.0.0.1";
}

// Settings remember a key and model per service, so switching to a no-setup
// option and back doesn't lose your key. Older single-service settings still load.
export function loadSettings(store, providerOverride) {
  const s = store.get("settings", {}) || {};
  const saved = Object.assign({}, s.saved || {});
  if (s.provider && !s.saved && PROVIDERS[s.provider])
    saved[s.provider] = {url: s.url || "", model: s.model || "", apiKey: s.apiKey || ""};
  let provider = providerOverride || s.provider;
  if (!PROVIDERS[provider]) provider = DEFAULT_PROVIDER;
  const p = PROVIDERS[provider], mine = saved[provider] || {};
  return {
    provider, label: p.label, kind: p.kind,
    url: (provider === "custom" ? mine.url : p.url) || p.url,
    // Web-API services (no "kind" means web API too) keep the model you picked.
    model: ((!p.kind || p.kind === "http") && mine.model) || p.model,
    apiKey: mine.apiKey || "",
    needsKey: p.needsKey, keyless: !!p.keyless,
  };
}
export function saveSettings(store, s) {
  const cur = store.get("settings", {}) || {};
  const saved = Object.assign({}, cur.saved || {});
  if (cur.provider && !cur.saved && PROVIDERS[cur.provider])
    saved[cur.provider] = {url: cur.url || "", model: cur.model || "", apiKey: cur.apiKey || ""};
  saved[s.provider] = {url: s.url || "", model: s.model || "", apiKey: s.apiKey || ""};
  store.set("settings", {provider: s.provider, saved});
}
export function isConfigured(settings) {
  if (settings.keyless) return true;
  return !!(settings.url && (!settings.needsKey || settings.apiKey));
}

// --------------------------------------------------------------- AI client ---

export class LLMError extends Error {}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

export const ONLINE_TIMEOUT_SEC = 45;   // wait this long for an online service to start answering
export const LOCAL_TIMEOUT_SEC = 300;   // a local model on an old Mac is slow
export const STREAM_IDLE_SEC = 60;      // give up if a streamed answer goes quiet this long

// Pulls the human-readable message out of an error reply (OpenAI or Google style).
export function errorMessage(text) {
  try {
    let d = JSON.parse(text);
    if (Array.isArray(d)) d = d[0];
    const e = d && (d.error || d);
    const m = e && (e.message || (typeof e === "string" ? e : ""));
    if (m) return String(m).slice(0, 300);
  } catch (e) { /* not JSON */ }
  return String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

// Gemini 2.5+ "thinks" before answering, which is slow and eats the answer's
// token budget. Turn it off (Flash) or down (Pro, Gemini 3) for quick replies.
export function reasoningEffort(provider, model) {
  if (provider !== "gemini") return null;
  const m = String(model || "").toLowerCase();
  if (/2\.5-flash/.test(m)) return "none";
  if (/-latest$/.test(m)) return "low";
  if (/gemini-(2\.5|[3-9])/.test(m)) return "low";
  return null;
}

class Timeout extends Error {}
class NetworkFail extends Error {}

export class LLM {
  constructor(settings, opts) {
    opts = opts || {};
    this.s = settings;
    this.fetch = opts.fetch || ((...a) => fetch(...a));
    this.sleep = opts.sleep || ((sec) => sleepMs(sec * 1000));
    this.isLocal = settings.provider === "local";
    this.timeoutSec = opts.timeoutSec || (this.isLocal ? LOCAL_TIMEOUT_SEC : ONLINE_TIMEOUT_SEC);
    this.idleSec = opts.idleSec || (this.isLocal ? LOCAL_TIMEOUT_SEC : STREAM_IDLE_SEC);
    this.schemaOk = this.isLocal;
    this.reasoning = reasoningEffort(settings.provider, settings.model);
    this.onRetry = opts.onRetry || (() => {});  // (try number, of how many); 0 = done
    // Free shared services ask you to wait between requests (HTTP 402/429 with
    // Retry-After); allow longer waits and more tries for them.
    this.shared = !!(PROVIDERS[settings.provider] || {}).slow;
    this.delays = opts.delays || (this.shared ? [5, 15, 30, 45, 60] : BUSY_RETRY_DELAYS);
    this.maxWait = this.shared ? 75 : 30;
  }
  describe() { return this.isLocal ? "local model" : this.s.label + (this.s.model ? " · " + this.s.model : ""); }
  headers() {
    const h = {"Content-Type": "application/json"};
    if (this.s.apiKey) h.Authorization = "Bearer " + this.s.apiKey;
    if (this.s.provider === "openrouter") h["X-Title"] = "Learning Engine";
    return h;
  }
  payload(messages, temperature, maxTokens, stream, schema) {
    const p = {model: this.s.model || "local", messages, temperature, max_tokens: maxTokens, stream: !!stream};
    if (this.shared) {
      delete p.model;   // let the free service use its default free model
      p.stream = false; // and ask for whole answers (streaming isn't documented there)
      p.max_tokens = maxTokens + 1500;  // its default model reasons before answering
    }
    if (this.s.provider === "gemini") p.max_tokens = maxTokens + 2048;  // room for any thinking
    if (this.reasoning) p.reasoning_effort = this.reasoning;
    if (schema && this.schemaOk) p.response_format = {type: "json_object", schema};
    return p;
  }
  async postOnce(payload) {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; if (ctl) ctl.abort(); }, this.timeoutSec * 1000);
    try {
      return await this.fetch(this.s.url, {method: "POST", headers: this.headers(), body: JSON.stringify(payload),
        signal: ctl ? ctl.signal : undefined});
    } catch (e) {
      if (timedOut) throw new Timeout();
      throw new NetworkFail(e && e.message);
    } finally {
      clearTimeout(timer);
    }
  }
  offlineOr(msg) {
    if (typeof navigator !== "undefined" && navigator.onLine === false)
      return new LLMError("This computer seems to be offline. Check your internet connection and try again.");
    return new LLMError(msg);
  }
  async post(payload) {
    if (!this.s.url) throw new LLMError("No AI chosen yet. Open Settings and pick one.");
    if (this.s.needsKey && !this.s.apiKey) throw new LLMError("No API key yet. Open Settings and paste your free key.");
    const delays = this.delays.slice(), total = this.delays.length;
    const name = this.s.label + (this.s.model ? " (" + this.s.model + ")" : "");
    for (;;) {
      let r;
      try {
        r = await this.postOnce(payload);
      } catch (e) {
        if (this.isLocal) {
          if (e instanceof Timeout) throw new LLMError("The local model took longer than " + this.timeoutSec + " seconds. Try again or use a smaller model.");
          throw new LLMError("Can't reach the local model. Is llama-server running?");
        }
        // A busy or rate-limited service sometimes answers in a way the browser
        // can only see as a dropped connection, so treat it like "busy": retry.
        if (delays.length) {
          this.onRetry(total - delays.length + 1, total);
          await this.sleep(delays.shift());
          continue;
        }
        this.onRetry(0);
        if (e instanceof Timeout)
          throw this.offlineOr(name + " didn't answer within " + this.timeoutSec + " seconds, even after a few tries. " +
            "It's probably overloaded. Wait a minute and try again, or pick a lighter model (such as gemini-flash-lite-latest) or another service in Settings.");
        throw this.offlineOr("Couldn't get an answer from " + name + ", even after a few tries. Usually this means the free service is " +
          "overloaded or your free daily limit is used up. Wait a minute and try again, or pick another model or service in Settings.");
      }
      if ([402, 429, 500, 502, 503, 504].includes(r.status) && (r.status !== 402 || this.shared) && delays.length) {
        let wait = delays.shift();
        const ra = parseFloat((r.headers && r.headers.get && r.headers.get("Retry-After")) || "0");
        if (ra > wait) wait = Math.min(this.maxWait, ra);
        this.onRetry(total - delays.length, total, wait);
        await this.sleep(wait);
        continue;
      }
      this.onRetry(0);
      if (r.ok) return r;
      const text = await r.text().catch(() => "");
      const msg = errorMessage(text);
      const low = msg.toLowerCase();
      if (r.status === 400 && payload.response_format) {
        this.schemaOk = false;
        payload = Object.assign({}, payload);
        delete payload.response_format;
        continue;
      }
      if (r.status === 400 && payload.reasoning_effort && /reason|think/.test(low)) {
        this.reasoning = null;  // this model can't change its thinking: ask without it
        payload = Object.assign({}, payload);
        delete payload.reasoning_effort;
        continue;
      }
      if (r.status === 401 || r.status === 403 || (r.status === 400 && /api.?key/.test(low)))
        throw new LLMError("The AI service rejected your key. Copy it again from the provider's website, paste it in Settings and click Save." +
          (msg ? " (It said: " + msg + ")" : ""));
      if (this.shared && (r.status === 402 || r.status === 429))
        throw new LLMError("The free shared AI is busy with other people right now. Wait a minute and try again, " +
          "or choose another option in Settings (your own free key is much faster).");
      if (r.status === 429)
        throw new LLMError("You've hit the free usage limit for " + name + ". Wait a minute (or until tomorrow for a daily limit), or pick another model in Settings." +
          (msg ? " (It said: " + msg + ")" : ""));
      if (r.status >= 500)
        throw new LLMError(name + " is overloaded right now. Wait a minute and try again, or pick a different model in Settings.");
      if (r.status === 404)
        throw new LLMError("The AI service doesn't know the model '" + this.s.model + "'. Pick another one in Settings." + (msg ? " (It said: " + msg + ")" : ""));
      throw new LLMError("The AI service said: " + (msg || "error HTTP " + r.status) + " (HTTP " + r.status + ")");
    }
  }
  async chat(messages, opts) {
    opts = opts || {};
    const r = await this.post(this.payload(messages, opts.temperature ?? 0.7, opts.maxTokens || 700, false, opts.schema));
    let data;
    try { data = await r.json(); } catch (e) { throw new LLMError("Unexpected reply from the AI service."); }
    try { return data.choices[0].message.content || ""; } catch (e) {
      throw new LLMError("Unexpected reply from the AI service: " + JSON.stringify(data).slice(0, 200));
    }
  }
  // Yields text chunks as the model writes them.
  async *stream(messages, opts) {
    opts = opts || {};
    const payload = this.payload(messages, opts.temperature ?? 0.7, opts.maxTokens || 700, true);
    const r = await this.post(payload);
    if (!payload.stream) {  // service answered in one go
      let data;
      try { data = await r.json(); } catch (e) { throw new LLMError("Unexpected reply from the AI service."); }
      const text = (((data.choices || [])[0] || {}).message || {}).content || "";
      if (!text) throw new LLMError("The AI sent an empty answer. Try again.");
      yield text;
      return;
    }
    if (!r.body || !r.body.getReader) {  // no streaming support: return it in one go
      yield* parseSse(await r.text());
      return;
    }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      let timer;
      const idle = new Promise((_, reject) => { timer = setTimeout(() => reject(new Timeout()), this.idleSec * 1000); });
      let res;
      try {
        res = await Promise.race([reader.read(), idle]);
      } catch (e) {
        reader.cancel().catch(() => {});
        if (e instanceof Timeout) throw new LLMError("The AI stopped answering part way through. Try again.");
        throw new LLMError("The connection dropped part way through the answer. Try again.");
      } finally {
        clearTimeout(timer);
      }
      if (res.done) break;
      buf += dec.decode(res.value, {stream: true});
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        const chunk = sseChunk(line);
        if (chunk === null) return;
        if (chunk) yield chunk;
      }
    }
    const last = sseChunk(buf);
    if (last) yield last;
  }
  async chatJson(messages, schema, validate, opts) {
    opts = opts || {};
    let convo = messages.slice(), lastError = "no attempt made";
    for (let i = 0; i <= JSON_RETRIES; i++) {
      const text = await this.chat(convo, {temperature: opts.temperature ?? 0.4, maxTokens: opts.maxTokens || 600, schema});
      try { return validate(extractJson(text)); } catch (e) {
        if (e instanceof LLMError) throw e;
        lastError = e.message;
        convo = messages.concat([
          {role: "assistant", content: text.slice(0, 1500)},
          {role: "user", content: "That was not valid (" + lastError + "). Reply again with ONLY the JSON object, nothing else."},
        ]);
      }
    }
    throw new LLMError("The AI kept returning unusable output (" + lastError + ").");
  }
  async check() {
    const reply = await this.chat([{role: "user", content: "Reply with the word OK."}], {temperature: 0, maxTokens: 20});
    return "Connected to " + this.describe() + ". It replied: " + (reply.trim().slice(0, 40) || "(an empty reply, but the connection works)");
  }
}

// ------------------------------------------------- no-setup AI options ---

// Chrome's built-in AI (Gemini Nano): free, private (stays on the computer), no key.
// Needs a recent Chrome on a fairly powerful computer (Google: macOS 13+ or
// Windows 10/11, 16 GB RAM). Returns "available", "downloadable",
// "downloading" or "unavailable".
export async function chromeAIStatus(g) {
  g = g || globalThis;
  try {
    if (!g.LanguageModel || !g.LanguageModel.availability) return "unavailable";
    return await g.LanguageModel.availability({expectedInputs: [{type: "text", languages: ["en"]}],
      expectedOutputs: [{type: "text", languages: ["en"]}]});
  } catch (e) { return "unavailable"; }
}

function splitMessages(messages) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const rest = messages.filter((m) => m.role !== "system");
  const last = rest.pop() || {content: ""};
  return {system, history: rest, prompt: last.content};
}

export class ChromeLLM extends LLM {
  constructor(settings, opts) {
    super(Object.assign({}, settings, {provider: "chrome", label: PROVIDERS.chrome.label, model: "Gemini Nano", url: "chrome"}), opts);
    this.g = (opts && opts.global) || globalThis;
    this.onProgress = (opts && opts.onProgress) || (() => {});
  }
  describe() { return "Chrome's built-in AI"; }
  async session(messages) {
    const LM = this.g.LanguageModel;
    if (!LM) throw new LLMError("Chrome's built-in AI isn't available in this browser or on this computer.");
    const {system, history, prompt} = splitMessages(messages);
    const initialPrompts = (system ? [{role: "system", content: system}] : []).concat(history);
    const onProgress = this.onProgress;
    try {
      const sess = await LM.create({
        initialPrompts,
        expectedInputs: [{type: "text", languages: ["en"]}], expectedOutputs: [{type: "text", languages: ["en"]}],
        monitor(m) { m.addEventListener("downloadprogress", (e) => onProgress("Setting up Chrome's built-in AI (one-time download)", e.loaded)); },
      });
      return {sess, prompt};
    } catch (e) {
      throw new LLMError("Chrome's built-in AI couldn't start: " + ((e && e.message) || e));
    }
  }
  async chat(messages) {
    const {sess, prompt} = await this.session(messages);
    try { return await sess.prompt(prompt); } catch (e) {
      throw new LLMError("Chrome's built-in AI stopped: " + ((e && e.message) || e));
    } finally { if (sess.destroy) sess.destroy(); }
  }
  async *stream(messages) {
    const {sess, prompt} = await this.session(messages);
    try {
      for await (const chunk of sess.promptStreaming(prompt)) yield chunk;
    } catch (e) {
      throw new LLMError("Chrome's built-in AI stopped: " + ((e && e.message) || e));
    } finally { if (sess.destroy) sess.destroy(); }
  }
}

// A small open model downloaded once into the browser and run on the
// computer's graphics chip (WebGPU). Private and free, but needs a download
// of about 1 GB and a reasonably recent computer.
export const WEBLLM_URL = "https://esm.run/@mlc-ai/web-llm@0.2.79";
export const WEBLLM_MODELS = ["Qwen2.5-1.5B-Instruct-q4f16_1-MLC", "Llama-3.2-1B-Instruct-q4f16_1-MLC"];
let webllmEngine = null, webllmModel = null;

export async function webgpuSupported(g) {
  g = g || globalThis;
  try { return !!(g.navigator && g.navigator.gpu && await g.navigator.gpu.requestAdapter()); } catch (e) { return false; }
}

export async function webllmDownloaded(store) {
  return !!(store && (store.get("meta", {}) || {}).webllm_ready);
}

export class WebLLMClient extends LLM {
  constructor(settings, opts) {
    super(Object.assign({}, settings, {provider: "webllm", label: PROVIDERS.webllm.label, url: "webllm"}), opts);
    this.onProgress = (opts && opts.onProgress) || (() => {});
    this.store = opts && opts.store;
    this.importer = (opts && opts.importer) || ((url) => import(url));
  }
  describe() { return "private AI on this computer" + (webllmModel ? " (" + webllmModel.split("-q4")[0] + ")" : ""); }
  async engine() {
    if (webllmEngine) return webllmEngine;
    if (!(await webgpuSupported())) throw new LLMError("This computer or browser can't run the private AI (it needs WebGPU, found in recent Chrome on most computers from about 2016 onwards).");
    let lib;
    try { lib = await this.importer(WEBLLM_URL); } catch (e) {
      throw new LLMError("Couldn't load the private AI software. Check your internet connection and try again.");
    }
    let lastErr = null;
    for (const model of WEBLLM_MODELS) {
      try {
        webllmEngine = await lib.CreateMLCEngine(model, {initProgressCallback: (p) =>
          this.onProgress("Downloading the private AI (one time only): " + (p.text || ""), p.progress)});
        webllmModel = model;
        if (this.store) this.store.set("meta", Object.assign(this.store.get("meta", {}) || {}, {webllm_ready: model}));
        return webllmEngine;
      } catch (e) { lastErr = e; }
    }
    throw new LLMError("The private AI couldn't start on this computer: " + ((lastErr && lastErr.message) || lastErr));
  }
  async chat(messages, opts) {
    opts = opts || {};
    const eng = await this.engine();
    const r = await eng.chat.completions.create({messages, temperature: opts.temperature ?? 0.7, max_tokens: opts.maxTokens || 700});
    return ((r.choices || [])[0] || {}).message?.content || "";
  }
  async *stream(messages, opts) {
    opts = opts || {};
    const eng = await this.engine();
    const chunks = await eng.chat.completions.create({messages, temperature: opts.temperature ?? 0.7, max_tokens: opts.maxTokens || 700, stream: true});
    for await (const c of chunks) {
      const t = c.choices && c.choices[0] && c.choices[0].delta && c.choices[0].delta.content;
      if (t) yield t;
    }
  }
}

// "Automatic": tries the no-setup options best-first and falls back to the
// next one if one isn't available or fails:
//   1. Chrome's built-in AI, if this computer already has it (private, fast)
//   2. the private downloaded AI, if it was downloaded before (private)
//   3. the free shared AI (Pollinations), which works anywhere but is slow
export class AutoLLM extends LLM {
  constructor(settings, opts) {
    super(Object.assign({}, settings, {provider: "auto", label: PROVIDERS.auto.label, url: "auto"}), opts);
    this.opts = opts || {};
    this.chosen = null;
    this.candidates = this.opts.candidates || null;  // tests can pass their own list
  }
  describe() { return this.chosen ? this.chosen.describe() : "the best free option available"; }
  async list() {
    if (this.candidates) return this.candidates;
    const out = [];
    if ((await chromeAIStatus(this.opts.global)) === "available") out.push(new ChromeLLM({}, this.opts));
    if (await webllmDownloaded(this.opts.store)) out.push(new WebLLMClient({}, this.opts));
    out.push(new LLM(loadSettings(new Store(), "pollinations"), this.opts));
    this.candidates = out;
    return out;
  }
  async order() {
    const all = await this.list();
    return this.chosen ? [this.chosen].concat(all.filter((c) => c !== this.chosen)) : all;
  }
  async chat(messages, opts) {
    let last = null;
    for (const c of await this.order()) {
      try { const t = await c.chat(messages, opts); this.chosen = c; return t; } catch (e) {
        if (!(e instanceof LLMError)) throw e;
        last = e;
      }
    }
    throw last || new LLMError("No free AI option is working right now. Try again in a minute, or add your own free key in Settings.");
  }
  async *stream(messages, opts) {
    let last = null;
    for (const c of await this.order()) {
      let started = false;
      try {
        for await (const chunk of c.stream(messages, opts)) { started = true; this.chosen = c; yield chunk; }
        if (started) return;
        this.chosen = c;
        return;
      } catch (e) {
        if (started || !(e instanceof LLMError)) throw e;  // can't switch half way through an answer
        last = e;
      }
    }
    throw last || new LLMError("No free AI option is working right now.");
  }
  async check() {
    const reply = await this.chat([{role: "user", content: "Reply with the word OK."}], {temperature: 0, maxTokens: 20});
    return "Working: using " + this.describe() + ". It replied: " + (reply.trim().slice(0, 40) || "(empty)");
  }
}

// One place that turns settings into the right kind of AI client.
export function makeLLM(settings, opts) {
  const kind = (PROVIDERS[settings.provider] || {}).kind;
  if (kind === "auto") return new AutoLLM(settings, opts);
  if (kind === "chrome") return new ChromeLLM(settings, opts);
  if (kind === "webllm") return new WebLLMClient(settings, opts);
  return new LLM(settings, opts);
}

// Returns text, "" for nothing, or null for the end of the stream.
function sseChunk(line) {
  line = line.trim();
  if (!line.startsWith("data:")) return "";
  const data = line.slice(5).trim();
  if (data === "[DONE]") return null;
  try {
    const d = JSON.parse(data).choices[0].delta || {};
    return d.content || "";
  } catch (e) { return ""; }
}
function* parseSse(text) {
  for (const line of text.split("\n")) {
    const c = sseChunk(line);
    if (c === null) return;
    if (c) yield c;
  }
}

export function extractJson(text) {
  if (!text || !text.trim()) throw new Error("empty reply");
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  const cands = [];
  let m;
  while ((m = fence.exec(text))) cands.push(m[1]);
  cands.push(text);
  for (let c of cands) {
    c = c.trim();
    try { return JSON.parse(c); } catch (e) { /* keep looking */ }
    const block = firstBalanced(c);
    if (!block) continue;
    for (const attempt of [block, block.replace(/,\s*([}\]])/g, "$1")]) {
      try { return JSON.parse(attempt); } catch (e) { /* next */ }
    }
  }
  throw new Error("no JSON object found");
}
function firstBalanced(text) {
  let start = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === "{" || text[i] === "[") { start = i; break; }
  if (start < 0) return null;
  const open = text[start], close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

// ----------------------------------------------------------- model picker ---

const NOT_CHAT = ["whisper", "tts", "embed", "imagen", "veo", "aqa", "guard", "orpheus",
  "moderation", "dall-e", "image", "native-audio", "audio", "live", "learnlm", "computer-use", "robotics", "lyria"];

export function modelsUrl(chatUrl) {
  let u = (chatUrl || "").trim().replace(/\/+$/, "");
  if (u.endsWith("/chat/completions")) u = u.slice(0, -"/chat/completions".length);
  return u + "/models";
}

function isFree(it) {
  if (String(it.id || "").endsWith(":free")) return true;
  const p = it.pricing;
  return !!(p && Number(p.prompt) === 0 && Number(p.completion) === 0);
}

export function parseModels(data, provider) {
  let items = Array.isArray(data) ? data : (data && (data.data || data.models));
  if (!Array.isArray(items)) throw new LLMError("The provider's model list was in an unexpected format.");
  const out = [], seen = new Set();
  for (let it of items) {
    if (typeof it === "string") it = {id: it};
    if (!it || typeof it !== "object" || it.active === false) continue;
    let id = String(it.id || it.name || "").trim();
    if (id.startsWith("models/")) id = id.slice(7);
    const low = id.toLowerCase();
    if (!id || seen.has(id) || NOT_CHAT.some((w) => low.includes(w))) continue;
    // Gemma models on Gemini's API reject the instructions this app sends.
    if (provider === "gemini" && low.startsWith("gemma")) continue;
    // Google's list says what each model can do; keep only ones that can chat.
    const methods = it.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes("generateContent")) continue;
    seen.add(id);
    out.push({id, free: isFree(it)});
  }
  let res = out;
  if (provider === "openrouter") {
    const free = out.filter((x) => x.free);
    if (free.length) res = free;
  }
  res.sort((a, b) => a.id.toLowerCase().localeCompare(b.id.toLowerCase()));
  return res;
}

export async function listModels(settings, fetchFn) {
  fetchFn = fetchFn || ((...a) => fetch(...a));
  if (!settings.url) throw new LLMError("No API address set.");
  if (settings.needsKey && !settings.apiKey && settings.provider !== "openrouter")
    throw new LLMError("Paste your API key first, then the model list can be loaded.");
  const own = (PROVIDERS[settings.provider] || {}).modelsUrl;
  const headers = {};
  if (settings.apiKey) {
    if (own && settings.provider === "gemini") headers["x-goog-api-key"] = settings.apiKey;
    else headers.Authorization = "Bearer " + settings.apiKey;
  }
  let r;
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 15000);
  try { r = await fetchFn(own || modelsUrl(settings.url), {headers, signal: ctl ? ctl.signal : undefined}); } catch (e) {
    throw new LLMError("Couldn't load the model list (no answer from the service). The suggested model usually works.");
  } finally { clearTimeout(timer); }
  if (!r.ok) {
    const msg = errorMessage(await r.text().catch(() => ""));
    if (r.status === 401 || r.status === 403 || (r.status === 400 && /api.?key/i.test(msg)))
      throw new LLMError("The key was rejected. Copy it again from the provider's website and paste it here." + (msg ? " (It said: " + msg + ")" : ""));
    throw new LLMError("Couldn't load the model list (HTTP " + r.status + (msg ? ": " + msg : "") + ").");
  }
  let data;
  try { data = await r.json(); } catch (e) { throw new LLMError("The provider's model list was in an unexpected format."); }
  const models = parseModels(data, settings.provider);
  if (!models.length) throw new LLMError("The provider didn't list any chat models. You can type a model name instead.");
  return models;
}

// Shown when a service's model list can't be loaded, so there is still a choice.
// The "-latest" names always point at Google's current version.
export const FALLBACK_MODELS = {
  gemini: ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-pro-latest"],
};

// When the model you saved isn't offered any more, find the closest one that is:
// the same family (pro / flash-lite / flash) and newest, else the service's
// suggested model, else the first one listed.
export function nearestModel(want, ids, provider) {
  if (!ids || !ids.length) return want || "";
  if (want && ids.includes(want)) return want;
  const w = String(want || "").toLowerCase();
  const family = /pro/.test(w) ? "pro" : /lite/.test(w) ? "lite" : /flash/.test(w) ? "flash" : "";
  const inFamily = (id) => {
    const l = id.toLowerCase();
    if (family === "pro") return /pro/.test(l);
    if (family === "lite") return /flash-lite/.test(l);
    if (family === "flash") return /flash/.test(l) && !/lite/.test(l);
    return false;
  };
  const stable = (id) => !/(preview|exp|tts|thinking)/i.test(id);
  const fam = ids.filter(inFamily);
  const latest = fam.find((id) => /-latest$/.test(id));
  if (latest) return latest;
  const famStable = fam.filter(stable);
  if (famStable.length) return famStable.slice().sort(byVersionDesc)[0];
  if (fam.length) return fam.slice().sort(byVersionDesc)[0];
  const suggested = (PROVIDERS[provider] || {}).model;
  if (suggested && ids.includes(suggested)) return suggested;
  return ids[0];
}
function byVersionDesc(a, b) {
  const v = (id) => parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
  return v(b) - v(a);
}

// ---------------------------------------------------------------- prompts ---

const TUTOR_SYSTEM = "You are a patient, accurate tutor for a music technology student. " +
  "Explain clearly with concrete examples from studios, DAWs and live gigs. Be concise. Use short paragraphs or bullet points.";
// For "My learning" modules: things the student is teaching themselves, on any subject.
const SELF_TUTOR_SYSTEM = "You are a patient, accurate tutor for someone teaching themselves a subject for their own interest. " +
  "Explain clearly with concrete, everyday examples that fit the subject. Be concise. Use short paragraphs or bullet points.";
const tutorFor = (a) => (a && a.personal ? SELF_TUTOR_SYSTEM : TUTOR_SYSTEM);
const COACH_SYSTEM = "You are a writing coach for a college student. Your job is to help the student " +
  "learn and write their OWN assignment. You must NEVER write any part of the assignment for them: " +
  "no finished paragraphs, no sample essays, no rewritten versions of their text. Instead you explain " +
  "concepts, ask guiding questions, suggest structure as headings with notes, point out problems, and " +
  "give hints. If asked to write the assignment, kindly refuse and offer coaching instead.";

export const QUESTION_SCHEMA = {
  type: "object",
  properties: {
    question: {type: "string"},
    choices: {type: "array", items: {type: "string"}, minItems: 4, maxItems: 4},
    answer_index: {type: "integer", minimum: 0, maximum: 3},
    explanation: {type: "string"},
  },
  required: ["question", "choices", "answer_index", "explanation"],
};
const CONCEPTS_SCHEMA = {
  type: "object",
  properties: {concepts: {type: "array", minItems: 2, maxItems: 8, items: {
    type: "object", properties: {name: {type: "string"}, why: {type: "string"}}, required: ["name", "why"]}}},
  required: ["concepts"],
};
const EXAMPLE = '{"question": "Which MIDI message tells a synth to start playing a note?", ' +
  '"choices": ["Note On", "Program Change", "Control Change", "Pitch Bend"], "answer_index": 0, ' +
  '"explanation": "A Note On message carries the note number and velocity and starts the note. The others change sounds, controls or pitch."}';

export function trim(text, limit) {
  limit = limit || MAX_CONTEXT_CHARS;
  text = (text || "").trim();
  return text.length <= limit ? text : text.slice(0, limit) + "\n[...trimmed to fit the model...]";
}

export const prompts = {
  question(topicName, subtopic, difficulty, avoid, context, contextKind) {
    const parts = ["Write ONE multiple-choice quiz question.", "Topic: " + topicName, "Focus: " + subtopic,
      "Difficulty " + difficulty + "/5 (" + (DIFFICULTY_LABELS[difficulty] || "") + ")."];
    if (context) parts.push((contextKind === "notes" ? "Use these notes about the student's course as a guide:" : "Base the question on this assignment brief:") +
      '\n"""\n' + trim(context, 2500) + '\n"""');
    if (avoid && avoid.length) parts.push("Do NOT repeat these existing questions:\n- " + avoid.map((a) => a.slice(0, 120)).join("\n- "));
    parts.push("Rules: exactly 4 choices, exactly one correct, wrong choices must be plausible, no 'all of the above'. " +
      "answer_index is 0-3. Explanation is 1-3 sentences and says why the answer is right.",
    "Reply with ONLY a JSON object like this example:", EXAMPLE);
    return [{role: "system", content: "You write accurate exam questions. You reply only with JSON."},
      {role: "user", content: parts.join("\n")}];
  },
  reexplain(q, chosen, personal) {
    const choices = q.choices.map((c, i) => "ABCD"[i] + ". " + c).join("\n");
    const picked = chosen == null ? "(no answer)" : q.choices[chosen];
    return [{role: "system", content: personal ? SELF_TUTOR_SYSTEM : TUTOR_SYSTEM}, {role: "user", content:
      "I'm struggling with " + (q.subtopic || "this") + ". I just got this wrong.\n\nQuestion: " + q.question + "\n" + choices +
      "\n\nI answered: " + picked + "\nCorrect answer: " + q.choices[q.answer_index] + "\n\n" +
      "Re-teach the underlying concept from scratch in simple terms (under 200 words): 1) the core idea, " +
      "2) why my answer was tempting but wrong, 3) a real-world example, 4) one memory tip."}];
  },
  // Rewrites text as a lesson to be listened to, for the read-aloud teacher.
  spokenLesson(title, text, part, parts) {
    return [{role: "system", content: "You are a warm, clear music technology teacher recording an audio lesson for one student. " +
      "You turn written material into a script that will be read aloud by a text-to-speech voice."},
    {role: "user", content: "Turn this into a spoken lesson script" + (title ? ' about "' + title + '"' : "") +
      (parts > 1 ? " (part " + part + " of " + parts + (part > 1 ? ", so carry on without a new introduction" : "") + ")" : "") + ".\n\n" +
      "Rules:\n" +
      "- Teach it, don't just read it: explain in a natural speaking voice, in short sentences (under 25 words), one idea per line.\n" +
      "- Signpost: say what's coming, link ideas (\"so\", \"that's why\", \"now\"), and end with a two or three line recap.\n" +
      "- Start a line with KEY: when it states a key point the student must remember. Use it for the most important ideas only, about one line in four.\n" +
      "- Leave an empty line between sections. Put [pause] on its own line after a question you want the student to think about.\n" +
      "- Keep every fact in the text and add no new facts. You may add one short everyday example or analogy to make a hard idea click.\n" +
      "- Write symbols and short forms as spoken words: decibels, hertz, milliseconds, for example, percent. Keep acronyms people say as letters, like MIDI or DAW.\n" +
      "- Plain text only: no Markdown, no bullet symbols, no headings, no emojis. Don't greet the student or give yourself a name.\n\n" +
      'Text:\n"""\n' + trim(text, 4000) + '\n"""'}];
  },
  weakSpots(topicName, weak, misses, personal) {
    const lines = weak.map((w) => "- " + w.subtopic + " (mastery " + Math.round(w.mastery * 100) + "%, " + w.seen + " answered)");
    const miss = misses.map((m) => "- " + m.slice(0, 150)).join("\n") || "- none recorded";
    return [{role: "system", content: personal ? SELF_TUTOR_SYSTEM : TUTOR_SYSTEM}, {role: "user", content:
      "Topic: " + topicName + "\nMy weakest areas:\n" + lines.join("\n") + "\n\nQuestions I recently got wrong:\n" + miss +
      "\n\nGive me a short study plan (under 250 words): for each weak area, the key idea I am probably missing and " +
      "one practical exercise I can do" + (personal ? "." : " (in a DAW or with real gear).")}];
  },
  brief(a) {
    if (a.kind === "topic") return topicBrief(a);
    let out = "Assignment: " + a.title + "\n";
    if (a.course) out += "Course: " + a.course + "\n";
    out += 'Brief:\n"""\n' + trim(a.brief_text) + '\n"""\n';
    if (a.rubric_text) out += 'Marking rubric:\n"""\n' + trim(a.rubric_text, 2000) + '\n"""\n';
    out += classContext(a.linked_classes);
    return out;
  },
  concepts(a) {
    return [{role: "system", content: "You analyse assignment briefs. You reply only with JSON."}, {role: "user", content:
      prompts.brief(a) + "\nList the 3-6 key concepts or skills the student must understand to do this assignment well. " +
      'Reply ONLY with JSON like: {"concepts": [{"name": "Gain staging", "why": "The brief asks you to set up a mixer signal chain without clipping."}]}'}];
  },
  learn(a, c) {
    return [{role: "system", content: tutorFor(a)}, {role: "user", content: prompts.brief(a) +
      '\nTeach me the concept "' + c.name + '" (' + (c.why || "") + "). Under 300 words: explain the idea, give a concrete " +
      "example, show how it connects to " + (a.kind === "topic" ? "this topic of my module" : "this assignment") + ", and end with two questions I should be able to answer " +
      (a.kind === "topic" ? "to show I understand it." : "before I start writing.")}];
  },
  // An interactive lesson: short steps, each followed by a quick check question.
  learnSteps(a, c) {
    return [{role: "system", content: tutorFor(a) + " You reply only with JSON."}, {role: "user", content: prompts.brief(a) +
      '\nTeach me the concept "' + c.name + '" (' + (c.why || "") + ") as an interactive lesson in 3 to 5 short steps, " +
      "building from the basics to how it applies to " + (a.kind === "topic" ? "this topic of my module" : "this assignment") + ". Each step teaches ONE idea in 50-110 words with a concrete " +
      "example (Markdown allowed, **bold** the key point), then asks a quick multiple-choice check question on that step, with 4 choices, " +
      "exactly one correct, and a 1-2 sentence explanation. End with a recap of 2-3 sentences.\n" +
      'Reply ONLY with JSON like: {"steps": [{"teach": "...", "question": "...?", "choices": ["...", "...", "...", "..."], ' +
      '"answer_index": 0, "explanation": "..."}], "recap": "..."}'}];
  },
  followup(a, c, history, question) {
    return [{role: "system", content: tutorFor(a) + ' The student is studying "' + c.name + '" ' +
      (a.kind === "topic" ? 'in the topic "' + a.title + '" of the module "' + a.module_name + '".' : 'for the assignment "' + a.title + '".')}]
      .concat(history.slice(-6), [{role: "user", content: question}]);
  },
  outline(a) {
    return [{role: "system", content: COACH_SYSTEM}, {role: "user", content: prompts.brief(a) +
      "\nHelp me plan my answer. Give a suggested structure as section headings only. Under each heading list: what that " +
      "section needs to achieve, 2-3 guiding questions I should answer in my own words, and which rubric points it covers. " +
      "Do not write any sentences of the assignment itself."}];
  },
  hint(a, stuck) {
    return [{role: "system", content: COACH_SYSTEM}, {role: "user", content: prompts.brief(a) +
      "\nI'm stuck on this part: " + stuck + "\n\nGive me hints and guiding questions to get unstuck, without writing it for me. Under 200 words."}];
  },
  feedback(a, draft) {
    return [{role: "system", content: COACH_SYSTEM}, {role: "user", content: prompts.brief(a) +
      '\nHere is my draft:\n"""\n' + trim(draft, 4000) + '\n"""\n\n' +
      "Give feedback like a tutor marking against the brief and rubric:\n1. What is working well\n" +
      "2. What is missing or weak, mapped to rubric points\n3. Accuracy problems (wrong facts or terms)\n" +
      "4. Three specific things to improve next, as instructions or questions\n" +
      "Quote at most a few words of my draft to point at things. Do NOT rewrite my sentences or give replacement text."}];
  },
};

// -------------------------------------------------------------- questions ---

const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
const stripLetter = (c) => String(c).replace(/^\s*[A-Da-d][).:]\s+/, "").trim();

export function validateQuestion(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("expected a JSON object");
  if (Array.isArray(obj.questions) && obj.questions.length) {
    obj = obj.questions[0];
    if (!obj || typeof obj !== "object") throw new Error("expected a JSON object");
  }
  const q = String(obj.question || "").trim();
  let choices = obj.choices || obj.options;
  if (q.length < 10) throw new Error("question text missing or too short");
  if (!Array.isArray(choices) || choices.length !== 4) throw new Error("need exactly 4 choices");
  choices = choices.map(stripLetter);
  if (choices.some((c) => !c)) throw new Error("a choice is empty");
  if (new Set(choices.map(norm)).size !== 4) throw new Error("choices must all be different");
  let ans = obj.answer_index !== undefined ? obj.answer_index : obj.answer;
  if (typeof ans === "string") {
    const s = ans.trim();
    if (s.length === 1 && "ABCD".includes(s.toUpperCase())) ans = "ABCD".indexOf(s.toUpperCase());
    else if (/^\d+$/.test(s)) ans = parseInt(s, 10);
    else { const i = choices.findIndex((c) => norm(c) === norm(stripLetter(s))); ans = i >= 0 ? i : null; }
  }
  if (typeof ans !== "number" || !Number.isInteger(ans) || ans < 0 || ans > 3) throw new Error("answer_index must be 0-3");
  const explanation = String(obj.explanation || "").trim();
  if (!explanation) throw new Error("explanation missing");
  return {question: q, choices, answer_index: ans, explanation};
}

function shortId() {
  const a = new Uint8Array(5);
  (globalThis.crypto || {getRandomValues: (x) => x.map(() => Math.floor(Math.random() * 256))}).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class QuestionBank {
  constructor(store, topic) {
    this.store = store; this.topic = topic;
    this.questions = store.get("questions:" + topic, []) || [];
  }
  save() { this.store.set("questions:" + this.topic, this.questions); }
  get length() { return this.questions.length; }
  byId(id) { return this.questions.find((q) => q.id === id) || null; }
  isDuplicate(text) { const n = norm(text); return this.questions.some((q) => norm(q.question) === n); }
  add(cleaned, subtopic, difficulty, source) {
    if (this.isDuplicate(cleaned.question)) return null;
    const q = Object.assign({}, cleaned, {id: shortId(), topic: this.topic, subtopic, difficulty: +difficulty,
      type: "mcq", source: source || "generated", created_at: nowIso()});
    this.questions.push(q);
    this.save();
    return q;
  }
  recentTexts(subtopic, limit) {
    return this.questions.filter((q) => !subtopic || q.subtopic === subtopic).slice(-(limit || 8)).map((q) => q.question);
  }
  // Same rules as the Python version: unseen first, sometimes missed ones, weak subtopics weighted up.
  pick(difficulty, exclude, qstats, mastery, rand) {
    rand = rand || Math.random;
    const ex = new Set(exclude || []);
    for (const spread of [0, 1]) {
      const pool = this.questions.filter((q) => Math.abs(q.difficulty - difficulty) <= spread && !ex.has(q.id));
      if (!pool.length) continue;
      const unseen = pool.filter((q) => !(q.id in qstats));
      const missed = pool.filter((q) => qstats[q.id] && qstats[q.id].last_correct === false);
      const order = missed.length && rand() < 0.3 ? [missed, unseen, pool] : [unseen, missed, pool];
      for (const g of order) if (g.length) return weightedChoice(g, g.map((q) => 1.2 - (mastery[q.subtopic] ?? 0.5)), rand);
    }
    return null;
  }
}
function weightedChoice(items, weights, rand) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

// --------------------------------------------------------------- progress ---

const ANSWER_SCORE = {"true3": 1.0, "true2": 0.85, "true1": 0.6, "false1": 0.3, "false2": 0.15, "false3": 0.0};
export function answerScore(correct, confidence) {
  return ANSWER_SCORE[String(!!correct) + Math.min(3, Math.max(1, confidence | 0))];
}

export function adaptiveUpdate(difficulty, cs, ws, correct) {
  if (correct) {
    cs += 1;
    if (cs >= UP_AFTER) { const n = Math.min(DIFFICULTY_MAX, difficulty + 1); return {difficulty: n, cs: 0, ws: 0, change: n !== difficulty ? "up" : null, reexplain: false}; }
    return {difficulty, cs, ws: 0, change: null, reexplain: false};
  }
  ws += 1;
  if (ws >= DOWN_AFTER) { const n = Math.max(DIFFICULTY_MIN, difficulty - 1); return {difficulty: n, cs: 0, ws: 0, change: n !== difficulty ? "down" : null, reexplain: true}; }
  return {difficulty, cs: 0, ws, change: null, reexplain: false};
}

// Spaced repetition (Leitner boxes): right moves a question up a box and pushes
// its next review further away; wrong sends it back to box 1, due today.
export const REVIEW_INTERVAL_DAYS = {1: 1, 2: 3, 3: 7, 4: 14, 5: 30};
export function schedule(stats, correct, today) {
  today = today || todayStr();
  if (correct) {
    stats.box = Math.min(5, (stats.box || 0) + 1);
    stats.due = addDays(today, REVIEW_INTERVAL_DAYS[stats.box]);
  } else { stats.box = 1; stats.due = today; }
}
export function isDue(stats, today) {
  today = today || todayStr();
  if (stats.due) return stats.due <= today;
  return stats.last_correct === false;
}

function blankProgress() {
  return {current_difficulty: DIFFICULTY_START, streak: {correct: 0, wrong: 0}, history: [], subtopic_stats: {}, question_stats: {}};
}

export class Progress {
  constructor(store, topic) {
    this.store = store; this.topic = topic;
    this.data = Object.assign(blankProgress(), store.get("progress:" + topic, {}) || {});
  }
  save() { this.store.set("progress:" + this.topic, this.data); }
  get difficulty() { return this.data.current_difficulty | 0; }
  record(q, chosen, confidence, adapt) {
    if (adapt === undefined) adapt = true;
    const correct = chosen != null && chosen === q.answer_index, d = this.data;
    d.history.push({question_id: q.id, subtopic: q.subtopic || "general", difficulty: q.difficulty || this.difficulty,
      chosen, correct, confidence, ts: nowIso()});
    if (d.history.length > HISTORY_LIMIT) d.history.splice(0, d.history.length - HISTORY_LIMIT);
    const sub = q.subtopic || "general";
    const s = d.subtopic_stats[sub] || (d.subtopic_stats[sub] = {seen: 0, correct: 0, mastery: 0.5});
    s.seen += 1; s.correct += correct ? 1 : 0;
    s.mastery = Math.round(((1 - 0.35) * s.mastery + 0.35 * answerScore(correct, confidence)) * 10000) / 10000;
    s.last_seen = nowIso();
    const qs = d.question_stats[q.id] || (d.question_stats[q.id] = {seen: 0, correct: 0});
    qs.seen += 1; qs.correct += correct ? 1 : 0; qs.last_correct = correct;
    schedule(qs, correct && confidence >= 2);
    let dec = {difficulty: this.difficulty, change: null, reexplain: false};
    if (adapt) {
      dec = adaptiveUpdate(this.difficulty, d.streak.correct, d.streak.wrong, correct);
      d.current_difficulty = dec.difficulty;
      d.streak = {correct: dec.cs, wrong: dec.ws};
    }
    this.save();
    return dec;
  }
  weakSpots(threshold) {
    threshold = threshold ?? WEAK_THRESHOLD;
    return this.allSubtopics().filter((r) => r.seen && r.mastery < threshold);
  }
  allSubtopics() {
    return Object.entries(this.data.subtopic_stats).map(([k, v]) => Object.assign({subtopic: k}, v)).sort((a, b) => a.mastery - b.mastery);
  }
  recentMisses(limit) {
    const out = [];
    for (let i = this.data.history.length - 1; i >= 0 && out.length < (limit || 8); i--) {
      const h = this.data.history[i];
      if (!h.correct && !out.includes(h.question_id)) out.push(h.question_id);
    }
    return out;
  }
  dueIds(today) {
    return Object.entries(this.data.question_stats).filter(([, s]) => isDue(s, today))
      .sort((a, b) => String(a[1].due || "").localeCompare(String(b[1].due || ""))).map(([id]) => id);
  }
  totals() {
    const h = this.data.history, right = h.filter((x) => x.correct).length;
    return {answered: h.length, correct: right, accuracy: h.length ? right / h.length : 0, difficulty: this.difficulty};
  }
}

// ------------------------------------------------------------ assignments ---

const slug = (t) => (t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "assignment");

export const GENERAL_MODULE = "general";

// Every assignment lives in exactly one module's folder. Assignments made
// before modules existed (or whose module was deleted) go into "General".
export class Assignments {
  constructor(store) { this.store = store; }
  all() {
    const all = this.store.get("assignments", {}) || {};
    const mods = new Modules(this.store);
    let changed = false;
    for (const a of Object.values(all)) {
      if (!a.module || !mods.has(a.module)) { a.module = ensureGeneralModule(this.store); changed = true; }
    }
    if (changed) this.store.set("assignments", all);
    return all;
  }
  list(module) {
    return Object.values(this.all()).filter((a) => !module || a.module === module).sort((a, b) => a.title.localeCompare(b.title));
  }
  move(id, module) {
    if (!new Modules(this.store).has(module)) throw new Error("That module no longer exists.");
    const a = this.get(id);
    if (a.module !== module) a.class_ids = [];  // class slides belong to the old module
    a.module = module;
    this.save(a);
    return a;
  }
  // The class slides attached to the assignment come along as a.linked_classes
  // (not saved with it: they're looked up fresh, so their latest notes are used).
  get(id) { const a = this.all()[id]; if (!a) throw new Error("That assignment no longer exists."); return withLinkedClasses(this.store, a); }
  save(a) { const all = this.all(); a.updated_at = nowIso(); all[a.id] = a; this.store.set("assignments", all); }
  add(f) {
    if (!(f.title || "").trim() || !(f.brief || "").trim()) throw new Error("An assignment needs a title and the brief text.");
    const all = this.all(), base = slug(f.title);
    let id = base, n = 2;
    while (all[id]) id = base + "-" + n++;
    const a = {id, title: f.title.trim(), course: (f.course || "").trim(), due: (f.due || "").trim(),
      brief_text: f.brief.trim(), rubric_text: (f.rubric || "").trim(), concepts: [], outline: "", drafts: [],
      working_draft: "", notes: "", lessons: {}, hints: [], todos: [], created_at: nowIso(),
      module: new Modules(this.store).has(f.module) ? f.module : ensureGeneralModule(this.store)};
    this.save(a);
    return a;
  }
  remove(id) {
    const all = this.all(); delete all[id]; this.store.set("assignments", all);
    this.store.remove("questions:" + ASSIGNMENT_PREFIX + id);
    this.store.remove("progress:" + ASSIGNMENT_PREFIX + id);
  }
}

// ------------------------------------------------- class slides in assignments ---
// You can attach classes from the assignment's module (their slides and notes)
// to an assignment. The AI then uses those notes in the assignment's lessons,
// to-do list, writing coach and videos and links.
export function assignmentClasses(store, a) {
  const ids = Array.isArray(a && a.class_ids) ? a.class_ids : [];
  if (!ids.length) return [];
  const mods = new Modules(store), classes = mods.has(a.module) ? moduleClasses(mods.get(a.module)) : [];
  return ids.map((id) => classes.find((d) => d.id === id)).filter(Boolean);
}
export function withLinkedClasses(store, a) {
  Object.defineProperty(a, "linked_classes", {value: assignmentClasses(store, a), enumerable: false, configurable: true, writable: true});
  return a;
}
export function linkClass(a, id) {
  a.class_ids = (Array.isArray(a.class_ids) ? a.class_ids : []).filter((x) => x !== id).concat([id]).slice(-12);
  return a;
}
export function unlinkClass(a, id) {
  a.class_ids = (Array.isArray(a.class_ids) ? a.class_ids : []).filter((x) => x !== id);
  return a;
}
// A class's notes if they've been made, otherwise its slides and class remarks.
export function classBody(d) {
  const notes = String(d.notes || "").replace(/^## Class slides: .*\n+/, "").trim();
  if (notes) return notes;
  return (d.slides || []).map((s, i) => "Slide " + (i + 1) + ": " + (s.text || "(no text)") + (s.remarks ? "\nFrom class: " + s.remarks : "")).join("\n");
}
// The attached classes, for the AI. Shared between them so a long set still fits.
export function classContext(classes, budget) {
  if (!classes || !classes.length) return "";
  const each = Math.max(700, Math.floor((budget || 4500) / classes.length));
  return "Class slides from my course attached to this assignment (what was taught in class: use them to link your help to the class, " +
    "but they are background, not extra requirements of the brief):\n" +
    classes.map((d) => 'Class "' + d.title + '":\n"""\n' + trim(classBody(d), each) + '\n"""').join("\n") + "\n";
}

export function validateConcepts(obj) {
  const items = obj && !Array.isArray(obj) ? obj.concepts : obj;
  if (!Array.isArray(items)) throw new Error("expected a list of concepts");
  const out = [];
  for (const it of items) {
    if (typeof it === "string" && it.trim()) out.push({name: it.trim(), why: ""});
    else if (it && typeof it === "object" && String(it.name || "").trim()) out.push({name: String(it.name).trim(), why: String(it.why || "").trim()});
  }
  if (out.length < 2) throw new Error("need at least 2 concepts");
  return out.slice(0, 8);
}

export async function concepts(llm, assignments, a, refresh) {
  if (a.concepts && a.concepts.length && !refresh) return a.concepts;
  a.concepts = await llm.chatJson(prompts.concepts(a), CONCEPTS_SCHEMA, validateConcepts, {temperature: 0.3, maxTokens: 500});
  assignments.save(a);
  return a.concepts;
}

// ------------------------------------------------------- to-do lists ---
// A tickable checklist made from the brief: one task per criterion or
// requirement, with any app the brief says to use (Padlet, Chrome Music Lab...)
// as a task of its own. Items you add or edit are yours: re-making the list from
// the brief never removes them, or anything you've ticked.

// Apps teachers often require. `re` is matched against the brief.
export const KNOWN_TOOLS = [
  {name: "Padlet", re: /\bpadlet\b/i},
  {name: "Chrome Music Lab", re: /\bchrome\s*music\s*lab\b/i},
  {name: "Song Maker", re: /\bsong\s*maker\b/i},
  {name: "BandLab", re: /\bband\s*lab\b/i},
  {name: "Soundtrap", re: /\bsoundtrap\b/i},
  {name: "GarageBand", re: /\bgarage\s*band\b/i},
  {name: "Logic Pro", re: /\blogic\s*pro\b/i},
  {name: "Ableton Live", re: /\bableton\b/i},
  {name: "FL Studio", re: /\bfl\s*studio\b/i},
  {name: "MuseScore", re: /\bmuse\s*score\b/i},
  {name: "Noteflight", re: /\bnoteflight\b/i},
  {name: "Flat.io", re: /\bflat\.io\b/i},
  {name: "Sibelius", re: /\bsibelius\b/i},
  {name: "Audacity", re: /\baudacity\b/i},
  {name: "Google Classroom", re: /\bgoogle\s*classroom\b/i},
  {name: "Google Slides", re: /\bgoogle\s*slides\b/i},
  {name: "Google Docs", re: /\bgoogle\s*docs?\b/i},
  {name: "Microsoft Teams", re: /\b(microsoft|ms)\s*teams\b/i},
  {name: "Flip", re: /\bflipgrid\b/i},
  {name: "YouTube", re: /\byoutube\b/i},
  {name: "SoundCloud", re: /\bsoundcloud\b/i},
];
// The apps the brief (or rubric) names, in the order they first appear.
export function detectTools(text) {
  text = text || "";
  return KNOWN_TOOLS.map((t) => ({name: t.name, at: text.search(t.re)})).filter((t) => t.at >= 0)
    .sort((x, y) => x.at - y.at).map((t) => t.name);
}

const TODO_SCHEMA = {type: "object", properties: {tasks: {type: "array", minItems: 1, maxItems: 25, items: {
  type: "object", properties: {task: {type: "string"}, criterion: {type: "string"}, tool: {type: "string"}}, required: ["task"]}}},
  required: ["tasks"]};

prompts.todos = function (a, tools) {
  return [{role: "system", content: "You turn assignment briefs into clear to-do lists for a college student. You reply only with JSON."},
    {role: "user", content: prompts.brief(a) +
      "\nMake a to-do list from this brief" + (a.rubric_text ? " and rubric" : "") + ". Rules:\n" +
      "- One task for each criterion, requirement or deliverable the brief asks for. Don't skip any, and don't invent requirements it doesn't state.\n" +
      "- Each task is one short action the student can tick off, starting with a verb (under 20 words). Keep any numbers the brief gives: lengths, word counts, bars, dates, file types.\n" +
      "- If the brief says to use an app or website (for example Padlet or Chrome Music Lab), give using it its own task, say exactly what to do there (post, upload, comment...), and put the app's name in \"tool\".\n" +
      "- Put tasks in a sensible working order, ending with checking against the brief and handing in.\n" +
      "- \"criterion\" is a few words quoting or naming the part of the brief the task comes from.\n" +
      "- Don't do the work: no answers, no sample writing, just the tasks.\n" +
      (tools.length ? "The brief mentions these apps, so each needs its own task: " + tools.join(", ") + ".\n" : "") +
      'Reply ONLY with JSON like: {"tasks": [{"task": "Compose a 16-bar melody in C major", "criterion": "Criterion 1: melody", "tool": ""}, ' +
      '{"task": "Post your recording and a short reflection on the class Padlet", "criterion": "Submission", "tool": "Padlet"}]}'}];
};

const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const todoKey = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const newTodoId = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function validateTodos(obj) {
  const items = obj && !Array.isArray(obj) ? (obj.tasks || obj.todos || obj.items) : obj;
  if (!Array.isArray(items)) throw new Error("expected a list of tasks");
  const out = [], seen = new Set();
  for (const it of items) {
    const text = clean(typeof it === "string" ? it : it && (it.task || it.text || it.name), 240);
    if (text.length < 3 || seen.has(todoKey(text))) continue;
    seen.add(todoKey(text));
    const tool = it && typeof it === "object" ? clean(it.tool, 40) : "";
    out.push({text, criterion: it && typeof it === "object" ? clean(it.criterion || it.source, 120) : "",
      tool: /^(none|n\/a|-)$/i.test(tool) ? "" : tool});
  }
  if (!out.length) throw new Error("need at least one task");
  return out.slice(0, 25);
}

// Makes sure every app the brief names has a task of its own.
export function addToolTasks(tasks, tools) {
  const out = tasks.map((t) => (t.tool ? t : Object.assign({}, t, {tool: detectTools(t.text)[0] || ""})));
  for (const name of tools) {
    const re = KNOWN_TOOLS.find((t) => t.name === name).re;
    const hit = out.find((t) => re.test(t.text) || (t.tool && re.test(t.tool)));
    if (hit) { if (!hit.tool) hit.tool = name; continue; }
    const at = out.length && /\b(hand|submit|check)/i.test(out[out.length - 1].text) ? out.length - 1 : out.length;
    out.splice(at, 0, {text: "Use " + name + " as the brief asks (check exactly what to post or make there)", criterion: "Required app", tool: name});
  }
  return out;
}

// A basic list without the AI: the brief's own bullet and numbered points, plus its apps.
export function todosFromBriefText(a) {
  const text = [a.brief_text, a.rubric_text].filter(Boolean).join("\n");
  const tasks = [];
  for (const raw of text.split("\n")) {
    const m = raw.match(/^\s*(?:[-*•▪◦]|\d+[.)]|[a-z][.)]|\(\w+\))\s+(.{6,})$/i);
    if (m) tasks.push({text: clean(m[1], 240), criterion: "", tool: ""});
  }
  if (!tasks.length) {
    for (const s of text.split(/(?<=[.!?])\s+/)) {
      if (/\b(must|should|need to|required?|you will|include|submit|create|compose|write|record|post|upload)\b/i.test(s) && s.trim().length > 12)
        tasks.push({text: clean(s, 240), criterion: "", tool: ""});
    }
  }
  const seen = new Set();
  const out = tasks.filter((t) => !seen.has(todoKey(t.text)) && seen.add(todoKey(t.text))).slice(0, 25);
  out.push({text: "Check your work against every point in the brief, then hand it in", criterion: "", tool: ""});
  return addToolTasks(out, detectTools(text));
}

// Puts freshly made tasks into the assignment's list. Ticked tasks, and tasks you
// added or edited, are kept; untouched AI tasks from last time are replaced.
export function mergeTodos(a, tasks) {
  const old = a.todos || [];
  const kept = old.filter((t) => t.done || !t.ai);
  const byKey = new Map(old.map((t) => [todoKey(t.text), t]));
  const have = new Set(kept.map((t) => todoKey(t.text)));
  const fresh = [];
  for (const t of tasks) {
    const k = todoKey(t.text);
    if (have.has(k)) continue;
    have.add(k);
    const prev = byKey.get(k);
    fresh.push({id: prev ? prev.id : newTodoId(), text: t.text, criterion: t.criterion || "", tool: t.tool || "", done: false, ai: true});
  }
  a.todos = kept.concat(fresh);
  a.todos_made_at = nowIso();
  return {added: fresh.length, kept: kept.length};
}

export async function makeTodos(llm, assignments, a) {
  const tools = detectTools([a.brief_text, a.rubric_text].join("\n"));
  const tasks = await llm.chatJson(prompts.todos(a, tools), TODO_SCHEMA, validateTodos, {temperature: 0.2, maxTokens: 1200});
  const res = mergeTodos(a, addToolTasks(tasks, tools));
  assignments.save(a);
  return res;
}

// Editing the list by hand.
export const todoOps = {
  add(a, text) {
    text = clean(text, 240);
    if (!text) throw new Error("Type the task first.");
    const t = {id: newTodoId(), text, criterion: "", tool: (detectTools(text)[0] || ""), done: false, ai: false};
    (a.todos = a.todos || []).push(t);
    return t;
  },
  find(a, id) { const t = (a.todos || []).find((x) => x.id === id); if (!t) throw new Error("That task no longer exists."); return t; },
  toggle(a, id, done) { const t = todoOps.find(a, id); t.done = done == null ? !t.done : !!done; t.done_at = t.done ? nowIso() : undefined; return t; },
  edit(a, id, text) {
    text = clean(text, 240);
    if (!text) throw new Error("A task can't be empty. Use ✕ to delete it.");
    const t = todoOps.find(a, id);
    if (t.text !== text) { t.text = text; t.ai = false; }
    return t;
  },
  remove(a, id) { a.todos = (a.todos || []).filter((t) => t.id !== id); },
  move(a, id, by) {
    const list = a.todos || [], i = list.findIndex((t) => t.id === id), j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return false;
    [list[i], list[j]] = [list[j], list[i]];
    return true;
  },
  clearDone(a) { const n = (a.todos || []).filter((t) => t.done).length; a.todos = (a.todos || []).filter((t) => !t.done); return n; },
};
export function todoCounts(a) {
  const list = a.todos || [];
  return {done: list.filter((t) => t.done).length, total: list.length};
}
export function todoMarkdown(a) {
  return (a.todos || []).map((t) => "- [" + (t.done ? "x" : " ") + "] " + t.text + (t.tool ? " (" + t.tool + ")" : "")).join("\n");
}

const LESSON_SCHEMA = {type: "object", properties: {
  steps: {type: "array", minItems: 3, maxItems: 5, items: {type: "object", properties: {
    teach: {type: "string"}, question: {type: "string"}, choices: {type: "array", items: {type: "string"}, minItems: 4, maxItems: 4},
    answer_index: {type: "integer", minimum: 0, maximum: 3}, explanation: {type: "string"}},
    required: ["teach", "question", "choices", "answer_index", "explanation"]}},
  recap: {type: "string"}}, required: ["steps", "recap"]};

export function validateLessonSteps(obj) {
  const items = obj && Array.isArray(obj.steps) ? obj.steps : Array.isArray(obj) ? obj : null;
  if (!items) throw new Error("expected a list of steps");
  const steps = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const teach = String(it.teach || it.text || "").trim();
    if (teach.length < 40) continue;
    let q;
    try { q = validateQuestion(it); } catch (e) { continue; }
    steps.push(Object.assign({teach}, q));
  }
  if (steps.length < 2) throw new Error("need at least 2 complete steps");
  return {steps: steps.slice(0, 6), recap: String((obj && obj.recap) || "").trim()};
}

// The whole interactive lesson as Markdown: what goes into your notes.
export function lessonStepsMarkdown(lesson) {
  const out = [];
  lesson.steps.forEach((st, i) => {
    out.push("### Step " + (i + 1), "", st.teach, "", "**Quick check:** " + st.question, "",
      "Answer: " + st.choices[st.answer_index] + ". " + st.explanation, "");
  });
  if (lesson.recap) out.push("### Recap", "", lesson.recap);
  return out.join("\n").trim();
}
// For listening: each step, then its question with a moment to think, then the answer.
export function lessonListenText(lesson) {
  const out = [];
  lesson.steps.forEach((st, i) => {
    out.push("## Step " + (i + 1), "", st.teach, "", "Quick question. " + st.question,
      st.choices.map((c, j) => "Option " + "ABCD"[j] + ", " + c + ".").join("\n"), "[pause]", "The answer is " + st.choices[st.answer_index] + ". " + st.explanation, "");
  });
  if (lesson.recap) out.push("## Recap", "", lesson.recap);
  return out.join("\n");
}
export async function lessonSteps(llm, a, c) {
  const lesson = await llm.chatJson(prompts.learnSteps(a, c), LESSON_SCHEMA, validateLessonSteps, {temperature: 0.5, maxTokens: 2200});
  return {role: "assistant", content: lessonStepsMarkdown(lesson), steps: lesson.steps, recap: lesson.recap, shown: 1, answers: {}};
}

// ---- lessons in the notes ----
// A lesson goes into the notes as a "## Lesson: <name>" section. Whether a part
// is "already in your notes" is worked out from the notes themselves, so
// clearing the notes (or deleting a lesson from them) lets you add it again.
// Follow-up questions go inside their own lesson's section, right after the
// step you asked them at (or at the end of the lesson), never at the bottom.

const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The text a message adds to the notes.
const noteText = (m) => (m.role === "user" ? "Q: " + m.content : m.content).trim();
// A step lesson's text split into its steps (and recap), so follow-ups can sit between them.
function lessonChunks(m) {
  const t = noteText(m);
  if (!m.steps) return [t];
  return t.split(/\n(?=### (?:Step \d+|Recap)\n)/).map((s) => s.trim()).filter(Boolean);
}
// Where "## Lesson: <name>" starts in the notes (-1 if it isn't there).
function lessonHeadingAt(notes, name) {
  const m = new RegExp("(^|\\n)## Lesson: " + reEsc(name) + "[ \\t]*(\\n|$)").exec(notes || "");
  return m ? m.index + m[1].length : -1;
}
// Which messages of a lesson are in the notes: [true/false per message].
function savedMask(a, name) {
  const msgs = (a.lessons || {})[name] || [], notes = a.notes || "", flat = squash(notes);
  const heading = lessonHeadingAt(notes, name) >= 0 || new RegExp("(^|\\n)## Lesson: " + reEsc(name) + " \\(continued\\)").test(notes);
  const trusted = heading ? Math.min(((a.saved_lessons || {})[name] || 0), msgs.length) : 0;
  // Found word for word, or saved before and its lesson heading is still there (you may have tidied the text).
  return msgs.map((m, i) => i < trusted || (flat.length > 0 && lessonChunks(m).every((c) => flat.includes(squash(c)))));
}
// Follow-ups as {step, text} groups: a question with its answer.
function followupGroups(msgs, idx) {
  const out = [];
  for (const i of idx) {
    const m = msgs[i];
    if (m.role === "user" || !out.length || out[out.length - 1].closed) out.push({step: m.step, parts: [], closed: false});
    const g = out[out.length - 1];
    g.parts.push(noteText(m));
    if (g.step == null && m.step != null) g.step = m.step;
    if (m.role !== "user") g.closed = true;
  }
  return out.map((g) => ({step: g.step, text: g.parts.join("\n\n")}));
}
// A whole lesson section, with each follow-up after the step it was asked at.
function lessonSection(msgs, name) {
  const main = msgs[0], rest = followupGroups(msgs, msgs.map((_, i) => i).slice(1));
  const blocks = [];
  if (main.steps) {
    const chunks = lessonChunks(main);
    chunks.forEach((c, k) => {
      blocks.push(c);
      // Chunk k is step k (the recap comes last).
      if (k < main.steps.length) rest.filter((g) => g.step === k).forEach((g) => blocks.push(g.text));
    });
    rest.filter((g) => g.step == null || g.step >= main.steps.length || g.step < 0).forEach((g) => blocks.push(g.text));
  } else {
    blocks.push(noteText(main), ...rest.map((g) => g.text));
  }
  return "## Lesson: " + name + "\n\n" + blocks.join("\n\n");
}
// Puts `block` into the notes at `at`, with a blank line either side.
function insertBlock(notes, at, block) {
  const before = notes.slice(0, at).replace(/\s+$/, ""), after = notes.slice(at).replace(/^\s+/, "");
  return (before ? before + "\n\n" : "") + block.trim() + (after ? "\n\n" + after.replace(/\s+$/, "") : "") + "\n";
}
// Where a new lesson section goes: before the next lesson (in concept order) already in the notes, else at the end.
function lessonSlot(a, name) {
  const order = (a.concepts || []).map((c) => c.name);
  for (const n of Object.keys(a.lessons || {})) if (!order.includes(n)) order.push(n);
  const notes = a.notes || "";
  for (const n of order.slice(order.indexOf(name) + 1)) {
    const at = lessonHeadingAt(notes, n);
    if (at >= 0) return at;
  }
  return notes.length;
}
// Where the lesson's section ends: the next "## " heading after its own text.
function lessonSectionEnd(notes, start, msgs) {
  const nextLesson = (from) => { const m = /\n## (Lesson|Quiz): /.exec(notes.slice(from)); return m ? from + m.index : notes.length; };
  let bodyEnd = notes.indexOf("\n", start);
  if (bodyEnd < 0) return notes.length;
  for (const m of msgs) {
    for (const c of lessonChunks(m)) {
      const at = notes.indexOf(c, start);
      if (at >= 0 && at < nextLesson(bodyEnd)) bodyEnd = Math.max(bodyEnd, at + c.length);
    }
  }
  const m = /\n## /.exec(notes.slice(bodyEnd));
  return m ? bodyEnd + m.index : notes.length;
}

// Copies a "Teach me" lesson (and its follow-ups) into the assignment's notes.
// Only the parts not already in the notes are added, so pressing it twice never
// doubles up. `again: true` adds a fresh copy of the whole lesson anyway.
// Returns how many messages were added (0 = already in your notes).
export function lessonToNotes(a, name, opts = {}) {
  const msgs = ((a.lessons || {})[name] || []);
  if (!msgs.length) return 0;
  a.saved_lessons = a.saved_lessons || {};
  const mask = opts.again ? msgs.map(() => false) : savedMask(a, name);
  const fresh = msgs.map((_, i) => i).filter((i) => !mask[i]);
  if (!fresh.length) { a.saved_lessons[name] = msgs.length; return 0; }
  let notes = a.notes || "";
  const start = lessonHeadingAt(notes, name);
  if (opts.again || !mask[0] || start < 0) {
    // The lesson itself is missing: add the whole section where it belongs.
    notes = insertBlock(notes, opts.again && start >= 0 ? lessonSectionEnd(notes, start, msgs) : lessonSlot(a, name), lessonSection(msgs, name));
  } else {
    // Only follow-ups are new: put each under its step, inside this lesson.
    const main = msgs[0];
    for (const g of followupGroups(msgs, fresh)) {
      const s = lessonHeadingAt(notes, name), end = lessonSectionEnd(notes, s, msgs);
      let at = end;
      if (main.steps && g.step != null && g.step >= 0 && g.step < main.steps.length) {
        const first = notes.indexOf(lessonChunks(main)[0], s);
        const nextHead = g.step + 1 < main.steps.length ? "### Step " + (g.step + 2) + "\n" : "### Recap\n";
        const hit = first >= 0 ? notes.indexOf("\n" + nextHead, first) : -1;
        if (hit >= 0 && hit < end) at = hit + 1;
      }
      notes = insertBlock(notes, at, g.text);
    }
  }
  a.notes = notes;
  a.saved_lessons[name] = msgs.length;
  return fresh.length;
}
// Adds a quiz question, its answer and explanation to the notes of whatever you
// were quizzing: an assignment's notes, or a module's "My notes". Each question is
// added once. `extra` is an optional re-explanation. Returns {added, name}.
export function quizToNotes(store, key, r, extra) {
  const lines = ["## Quiz: " + r.question, "", "Answer: " + r.choices[r.answer_index]];
  if (r.chosen != null && r.chosen !== r.answer_index && r.choices[r.chosen] != null) lines.push("I picked: " + r.choices[r.chosen]);
  lines.push("", r.explanation);
  if (extra && extra.trim()) lines.push("", extra.trim());
  const block = lines.join("\n");
  const append = (notes) => ((notes || "").replace(/\s+$/, "") + (notes && notes.trim() ? "\n\n" : "") + block + "\n");
  if (key.startsWith(ASSIGNMENT_PREFIX)) {
    const asg = new Assignments(store), a = asg.get(key.slice(ASSIGNMENT_PREFIX.length));
    a.saved_quiz = a.saved_quiz || [];
    if (r.id && a.saved_quiz.includes(r.id)) return {added: false, name: a.title};
    a.notes = append(a.notes);
    if (r.id) a.saved_quiz.push(r.id);
    asg.save(a);
    return {added: true, name: a.title};
  }
  const mods = new Modules(store), m = mods.get(key);
  m.saved_quiz = m.saved_quiz || [];
  if (r.id && m.saved_quiz.includes(r.id)) return {added: false, name: m.name};
  m.my_notes = append(m.my_notes);
  if (r.id) m.saved_quiz.push(r.id);
  mods.save(m);
  return {added: true, name: m.name};
}
// True when every part of the lesson is already in the notes.
export function lessonSaved(a, name) {
  const mask = savedMask(a, name);
  return mask.length > 0 && mask.every(Boolean);
}
// True when some of the lesson is in the notes but not all of it.
export function lessonPartlySaved(a, name) {
  const mask = savedMask(a, name);
  return mask.some(Boolean) && !mask.every(Boolean);
}

// ------------------------------------------------------------ teach all ---
// "Teach all" teaches every key concept of an assignment, one after another.
// Concepts that already have a lesson are skipped, so stopping part way (or a
// failure) never loses anything: pressing it again carries on where it stopped.

// How far Teach all has got: {total, taught, left: [concept, ...]}.
export function teachAllStatus(a) {
  const cs = a.concepts || [], lessons = a.lessons || {};
  const left = cs.filter((c) => !(lessons[c.name] || []).length);
  return {total: cs.length, taught: cs.length - left.length, left};
}
// Errors that will fail for every concept too (bad key, no AI, daily limit):
// Teach all stops instead of trying the rest.
export function stopsTeachAll(e) {
  return /rejected your key|No AI chosen|No API key|doesn't know the model|usage limit|offline/i.test(String((e && e.message) || e));
}
// One concept's lesson: the interactive step-by-step kind, or a plain lesson if
// the AI can't manage that format.
export async function teachOne(llm, a, c) {
  try {
    return await lessonSteps(llm, a, c);
  } catch (e) {
    if (stopsTeachAll(e)) throw e;
    const text = (await llm.chat(prompts.learn(a, c), {temperature: 0.6, maxTokens: 600})).trim();
    if (!text) throw new LLMError("The AI sent an empty lesson.");
    return {role: "assistant", content: text};
  }
}
// Runs Teach all. Each concept is tried up to 1 + retryDelays.length times
// (the AI client already waits and retries when a service is busy; this covers
// replies that come back broken). `opts`:
//   teach(c) -> Promise   teaches and saves one concept
//   isTaught(c) -> bool   checked just before each concept (you may have taught it meanwhile)
//   cancelled() -> bool   checked between concepts and retries
//   onStatus(i, state, info)  state: skipped | teaching | retrying | done | failed
//   gap: seconds to wait between concepts (rate limits); sleep(sec)
// Returns {taught: [names], skipped: [names], failed: [{name, error}], cancelled, stopped (message or "")}.
export async function teachAll(concepts, opts) {
  const sleep = opts.sleep || ((s) => sleepMs(s * 1000));
  const retryDelays = opts.retryDelays || [5, 15];
  const cancelled = opts.cancelled || (() => false), onStatus = opts.onStatus || (() => {});
  const out = {taught: [], skipped: [], failed: [], cancelled: false, stopped: ""};
  let asked = 0;
  for (let i = 0; i < concepts.length; i++) {
    const c = concepts[i];
    if (cancelled()) { out.cancelled = true; break; }
    if (opts.isTaught(c)) { out.skipped.push(c.name); onStatus(i, "skipped"); continue; }
    if (asked++ && opts.gap) {
      await sleep(opts.gap);
      if (cancelled()) { out.cancelled = true; break; }
    }
    let err = null;
    for (let t = 0; ; t++) {
      onStatus(i, "teaching", {attempt: t + 1});
      try { await opts.teach(c); err = null; break; } catch (e) { err = e; }
      if (t >= retryDelays.length || stopsTeachAll(err) || cancelled()) break;
      onStatus(i, "retrying", {wait: retryDelays[t], error: err.message});
      await sleep(retryDelays[t]);
    }
    if (!err) { out.taught.push(c.name); onStatus(i, "done"); continue; }
    out.failed.push({name: c.name, error: err.message || String(err)});
    onStatus(i, "failed", {error: err.message || String(err)});
    if (stopsTeachAll(err)) { out.stopped = err.message; break; }
  }
  return out;
}
// Copies every concept's lesson into the notes, in the order of the concepts,
// adding only what isn't there yet. Returns the names of the lessons added.
export function allLessonsToNotes(a) {
  const names = (a.concepts || []).map((c) => c.name);
  for (const n of Object.keys(a.lessons || {})) if (!names.includes(n)) names.push(n);
  return names.filter((n) => lessonToNotes(a, n) > 0);
}
// True when there are lessons and every one is in the notes already.
export function allLessonsSaved(a) {
  const names = Object.keys(a.lessons || {}).filter((n) => (a.lessons[n] || []).length);
  return names.length > 0 && names.every((n) => lessonSaved(a, n));
}
// Every lesson, in concept order, as one text to listen to.
export function allLessonsListenText(a) {
  const out = [];
  for (const c of a.concepts || []) {
    const msgs = (a.lessons || {})[c.name] || [];
    if (!msgs.length) continue;
    out.push("# " + c.name, "", ...msgs.map((m) => m.role === "user" ? "You asked: " + m.content : m.steps ? lessonListenText(m) : m.content), "");
  }
  return out.join("\n");
}

// Assignment work as a Markdown file you can keep, print or hand in alongside your draft.
export function assignmentMarkdown(a) {
  const out = ["# " + a.title, ""];
  const meta = [a.course, a.due ? "due " + a.due : ""].filter(Boolean).join(" · ");
  if (meta) out.push("_" + meta + "_", "");
  out.push("## Brief", "", a.brief_text, "");
  if (a.rubric_text) out.push("## Rubric", "", a.rubric_text, "");
  if ((a.linked_classes || []).length) out.push("## Class slides", "", ...a.linked_classes.map((d) => "- " + d.title), "");
  if ((a.todos || []).length) out.push("## To-do list", "", todoMarkdown(a), "");
  out.push(...resourcesMarkdown(assignmentResources(a)));
  if (a.notes) out.push("## My notes", "", a.notes, "");
  if (a.working_draft) out.push("## My current draft", "", a.working_draft, "");
  if (a.outline) out.push("## Plan (from the writing coach)", "", a.outline, "");
  (a.drafts || []).forEach((d, i) => out.push("## Feedback " + (i + 1) + " (" + String(d.ts).replace("T", " ") + ")", "", d.feedback, ""));
  for (const [name, msgs] of Object.entries(a.lessons || {})) {
    out.push("## Lesson: " + name, "");
    for (const m of msgs) out.push(m.role === "user" ? "**Me:** " + m.content : m.content, "");
  }
  return out.join("\n");
}

// ------------------------------------------------------------ class slides ---
// Turns a teacher's class slides into study notes. Pitch (pitch.com) links
// can't be read directly: the app runs in your browser, browsers don't let one
// website read another, and Pitch draws its slides with code after the page
// loads. So the slides come in as a PDF (Pitch's "download PDF" button, when
// the teacher allows it), screenshots, or pasted text. The Pitch link is kept
// with the notes so you can get back to the deck.

export const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
export const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
export const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
export const MAX_SLIDES = 60;
export const SLIDES_PER_CALL = 3;
const SLIDE_CHARS = 1500;

export function isPitchUrl(s) {
  try {
    const u = new URL(String(s || "").trim());
    return u.protocol === "https:" && /(^|\.)pitch\.com$/i.test(u.hostname);
  } catch (e) { return false; }
}
// Tidies text read from a slide: drops empty lines, stray page numbers and runs of spaces.
export function cleanSlideText(t) {
  const lines = String(t || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l) => l && !/^\d{1,3}$/.test(l) && !/^[|•·\-–—_=~.,:;'"`]+$/.test(l));
  const out = lines.join("\n");
  return out.length > SLIDE_CHARS ? out.slice(0, SLIDE_CHARS) : out;
}
// Pasted text: slides separated by "---" lines or "Slide 3" headings, otherwise by blank lines.
export function splitSlides(text) {
  text = String(text || "").replace(/\r\n?/g, "\n");
  const marker = /^\s*(?:(?:-{3,}|={3,}|\*{3,})\s*|slide\s*\d+\s*(?:[:.)\-–—]\s*(.*))?)$/i;
  const lines = text.split("\n");
  let parts;
  if (lines.some((l) => marker.test(l))) {
    parts = [];
    let cur = [];
    for (const l of lines) {
      const m = l.match(marker);
      if (m) { parts.push(cur.join("\n")); cur = m[1] ? [m[1]] : []; } else cur.push(l);
    }
    parts.push(cur.join("\n"));
  } else {
    parts = text.split(/\n\s*\n/);
  }
  return parts.map(cleanSlideText).filter(Boolean).slice(0, MAX_SLIDES);
}

function deckId() { return "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
// A class's slides are kept in its module so you can add what was said in class later and make the notes again.
export function newDeck(f) {
  const slides = (f.slides || []).map((s) => typeof s === "string" ? {text: cleanSlideText(s), remarks: ""} :
    {text: cleanSlideText(s.text), remarks: String(s.remarks || "").trim()}).filter((s) => s.text || s.remarks).slice(0, MAX_SLIDES);
  if (!slides.length) throw new Error("No slide text found. Try screenshots of the slides, or paste the text.");
  const source = String(f.source || "").trim();
  return {id: deckId(), title: String(f.title || "").trim() || "Class slides", source: /^https:\/\//i.test(source) ? source : "",
    slides, notes: "", notes_made: "", created_at: nowIso(), updated_at: nowIso()};
}

const SLIDES_SYSTEM = "You are a patient, accurate tutor for a college music student (music business, marketing and music technology). " +
  "You turn a lecturer's sparse class slides into clear study notes. Explain in plain words with concrete examples from the real music industry. " +
  "Never claim the lecturer said something unless the student's class remarks say so.";

prompts.slideNotes = function (m, deck, batch, start, total) {
  const ctx = m ? "Module: " + m.name + "\n" + (m.description ? "About the module: " + trim(m.description, 500) + "\n" : "") : "";
  const slides = batch.map((s, i) => "Slide " + (start + i + 1) + ':\n"""\n' + (s.text || "(no text on this slide)") + '\n"""' +
    (s.remarks ? "\nMy remarks from class:\n\"\"\"\n" + trim(s.remarks, 1200) + '\n"""' : "")).join("\n\n");
  return [{role: "system", content: SLIDES_SYSTEM}, {role: "user", content: ctx +
    'Class: "' + deck.title + '" (' + total + " slides). These are slides " + (start + 1) + "-" + (start + batch.length) + ".\n" +
    "The lecturer gives no notes, and the slides are mostly short prompts for discussion in class, so the slide text alone is thin. " +
    "Write study notes that explain what each slide is getting at.\n\n" +
    "For each slide, in Markdown:\n" +
    "### Slide N: a short title\n" +
    "**On the slide:** the slide's key words, briefly.\n" +
    "Then explain the idea behind the slide in 60-150 words: what it means, why it matters for someone working in music, and one concrete real-world example.\n" +
    "If I wrote remarks from class, add **From class:** with my remarks tidied up but faithful (add nothing to them), and link your explanation to them. If I wrote none, leave this out.\n" +
    "**Think about:** one or two questions the lecturer is likely to ask the class about this slide.\n\n" +
    "Rules: keep facts accurate and say when something depends on the country or changes over time. A title, section or thank-you slide gets one line only. " +
    "Use only ### headings, one per slide, and keep the slide numbers I gave. No introduction or ending.\n\n" + slides}];
};
prompts.slideSummary = function (deck, notes) {
  return [{role: "system", content: SLIDES_SYSTEM}, {role: "user", content:
    'Here are my study notes on the class "' + deck.title + '":\n"""\n' + trim(notes, 6000) + '\n"""\n\n' +
    "Write a short overview for the top of these notes, in Markdown, with no heading:\n" +
    "**Key takeaways:** 4 to 6 bullet points, the main ideas of the whole class.\n" +
    "**Key terms:** up to 8 bullet points, each a term and a one-line meaning.\n" +
    "Use only what is in the notes. Under 250 words."}];
};

// Asks the AI for notes a few slides at a time (small requests suit the free AIs).
// m is the module (for context). onStep(done, total) reports progress. Returns the notes as Markdown.
export async function slideNotes(llm, m, deck, onStep) {
  const n = deck.slides.length, parts = [], calls = Math.ceil(n / SLIDES_PER_CALL) + 1;
  onStep = onStep || (() => {});
  for (let i = 0; i < n; i += SLIDES_PER_CALL) {
    onStep(parts.length, calls);
    const batch = deck.slides.slice(i, i + SLIDES_PER_CALL);
    const text = (await llm.chat(prompts.slideNotes(m, deck, batch, i, n), {temperature: 0.4, maxTokens: 420 * batch.length + 200})).trim();
    if (!text) throw new LLMError("The AI sent empty notes for slides " + (i + 1) + "-" + (i + batch.length) + ". Try again.");
    parts.push(text.replace(/^#{1,2}\s+(Slide)/gim, "### $1"));
  }
  onStep(parts.length, calls);
  const body = parts.join("\n\n");
  let summary = "";
  try { summary = (await llm.chat(prompts.slideSummary(deck, body), {temperature: 0.3, maxTokens: 500})).trim(); } catch (e) { summary = ""; }
  onStep(calls, calls);
  return deckNotesBlock(deck, summary, body);
}
export function deckNotesBlock(deck, summary, body) {
  const out = ["## Class slides: " + deck.title];
  if (deck.source) out.push("", "Slides: " + deck.source);
  if (summary) out.push("", summary);
  out.push("", body.trim());
  return out.join("\n");
}
// Classes live in their module, apart from its assignments: each one keeps its
// slides, your remarks from class and its own notes.
export function moduleClasses(m) { return Array.isArray(m && m.classes) ? m.classes : []; }
export function saveClass(store, moduleKey, deck) {
  const mods = new Modules(store), m = mods.get(moduleKey);
  m.classes = moduleClasses(m).slice();
  deck.updated_at = nowIso();
  const i = m.classes.findIndex((d) => d.id === deck.id);
  if (i >= 0) m.classes[i] = deck; else m.classes.push(deck);
  mods.save(m);
  return deck;
}
export function removeClass(store, moduleKey, id) {
  const mods = new Modules(store), m = mods.get(moduleKey);
  m.classes = moduleClasses(m).filter((d) => d.id !== id);
  mods.save(m);
}
export function getClass(store, moduleKey, id) {
  const d = moduleClasses(new Modules(store).get(moduleKey)).find((x) => x.id === id);
  if (!d) throw new Error("That class no longer exists.");
  return d;
}
// True when you've changed the notes since the AI last wrote them.
export function classNotesEdited(deck) { return !!(deck.notes && deck.notes.trim() && deck.notes !== deck.notes_made); }
export function classText(d) {
  const out = ["# " + d.title, ""];
  if (d.source) out.push("Slides: " + d.source, "");
  if (d.notes) out.push(d.notes.replace(/^## Class slides: .*\n+/, ""), "");
  out.push("## The slides", "");
  d.slides.forEach((sl, i) => {
    out.push("### Slide " + (i + 1), "", sl.text || "(no text)", "");
    if (sl.remarks) out.push("From class: " + sl.remarks, "");
  });
  return out.join("\n");
}
function validClass(d) {
  return d && typeof d === "object" && typeof d.id === "string" && Array.isArray(d.slides) ? {
    id: d.id.slice(0, 40), title: String(d.title || "Class slides").slice(0, 200), source: /^https:\/\//i.test(String(d.source || "")) ? String(d.source) : "",
    slides: d.slides.filter((x) => x && typeof x === "object").slice(0, MAX_SLIDES).map((x) => ({text: String(x.text || ""), remarks: String(x.remarks || "")})),
    notes: String(d.notes || ""), notes_made: String(d.notes_made || ""), created_at: d.created_at || nowIso(), updated_at: d.updated_at || nowIso()} : null;
}

// ---------------------------------------------------------- module topics ---
// A module can be divided into topics you make yourself (e.g. "Copyright",
// "Royalties"). Each topic gets its own tab with its own key concepts (each
// with a "Teach me" lesson, just like an assignment's) and its own notes.
// Modules without topics work exactly as before: topics are optional, and a
// module saved before topics existed simply has none.
// A topic is shaped like an assignment where lessons are concerned
// ({concepts, lessons, saved_lessons, notes}), so the lesson helpers above
// (lessonToNotes, teachAllStatus, allLessonsToNotes...) work on it unchanged.

export const MAX_TOPICS = 30, MAX_TOPIC_CONCEPTS = 15;
const newTopicId = () => "tp" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const conceptKey = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function moduleTopics(m) { return Array.isArray(m && m.topics) ? m.topics : []; }
function blankTopic(name, description) {
  return {id: newTopicId(), name, description: description || "", concepts: [], lessons: {}, saved_lessons: {}, notes: "",
    created_at: nowIso(), updated_at: nowIso()};
}
function topicName(name) {
  const n = clean(name, 80);
  if (!n) throw new Error("Give the topic a name.");
  return n;
}
// Runs change(topics, m) on a module's topics and saves the module. Returns what change returns.
function editTopics(store, moduleKey, change) {
  const mods = new Modules(store), m = mods.get(moduleKey);
  m.topics = moduleTopics(m).slice();
  const out = change(m.topics, m);
  mods.save(m);
  return out;
}
function findTopic(topics, id) {
  const t = topics.find((x) => x.id === id);
  if (!t) throw new Error("That topic no longer exists.");
  return t;
}
export function getTopic(store, moduleKey, id) { return findTopic(moduleTopics(new Modules(store).get(moduleKey)), id); }
// Adds topics by name. Names you already have (any capitals) are skipped.
// items: [{name, description}] or [name]. Returns the topics added.
export function addTopics(store, moduleKey, items) {
  return editTopics(store, moduleKey, (topics) => {
    const added = [];
    for (const it of items) {
      const name = clean(typeof it === "string" ? it : it && it.name, 80);
      if (!name || topics.some((t) => t.name.toLowerCase() === name.toLowerCase())) continue;
      if (topics.length >= MAX_TOPICS) throw new Error("A module can have up to " + MAX_TOPICS + " topics.");
      const t = blankTopic(name, clean(typeof it === "string" ? "" : it.description, 300));
      topics.push(t); added.push(t);
    }
    return added;
  });
}
export function addTopic(store, moduleKey, f) {
  const name = topicName(f && f.name);
  const added = addTopics(store, moduleKey, [{name, description: f.description}]);
  if (!added.length) throw new Error("This module already has a topic called that.");
  return added[0];
}
export function updateTopic(store, moduleKey, id, f) {
  return editTopics(store, moduleKey, (topics) => {
    const t = findTopic(topics, id);
    if (f.name !== undefined) {
      const name = topicName(f.name);
      if (topics.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new Error("This module already has a topic called that.");
      t.name = name;
    }
    if (f.description !== undefined) t.description = clean(f.description, 300);
    if (f.notes !== undefined) t.notes = String(f.notes);
    t.updated_at = nowIso();
    return t;
  });
}
// Saves a whole topic object (after changing its lessons, say).
export function saveTopic(store, moduleKey, t) {
  return editTopics(store, moduleKey, (topics) => {
    const i = topics.findIndex((x) => x.id === t.id);
    if (i < 0) throw new Error("That topic no longer exists.");
    t.updated_at = nowIso();
    topics[i] = t;
    return t;
  });
}
// Moves a topic one place left (-1) or right (+1). Returns its new position.
export function moveTopic(store, moduleKey, id, dir) {
  return editTopics(store, moduleKey, (topics) => {
    const i = topics.findIndex((x) => x.id === id);
    if (i < 0) throw new Error("That topic no longer exists.");
    const j = Math.max(0, Math.min(topics.length - 1, i + dir));
    topics.splice(j, 0, topics.splice(i, 1)[0]);
    return j;
  });
}
export function removeTopic(store, moduleKey, id) {
  editTopics(store, moduleKey, (topics) => { const i = topics.findIndex((x) => x.id === id); if (i >= 0) topics.splice(i, 1); });
}
// Adds key concepts to a topic (skipping ones it already has). Returns how many were added.
export function addTopicConcepts(t, items) {
  t.concepts = Array.isArray(t.concepts) ? t.concepts : [];
  let n = 0;
  for (const it of items) {
    const name = clean(typeof it === "string" ? it : it && it.name, 100);
    if (!name || t.concepts.some((c) => conceptKey(c.name) === conceptKey(name))) continue;
    if (t.concepts.length >= MAX_TOPIC_CONCEPTS) break;
    t.concepts.push({name, why: clean(typeof it === "string" ? "" : it.why, 300)}); n++;
  }
  return n;
}
// Takes a concept (with its lesson) out of a topic. Returns {concept, lesson, saved} so it can go elsewhere.
export function takeTopicConcept(t, name) {
  const i = (t.concepts || []).findIndex((c) => c.name === name);
  if (i < 0) throw new Error("That concept is no longer in this topic.");
  const concept = t.concepts.splice(i, 1)[0];
  const lesson = (t.lessons || {})[name], saved = (t.saved_lessons || {})[name];
  if (t.lessons) delete t.lessons[name];
  if (t.saved_lessons) delete t.saved_lessons[name];
  return {concept, lesson, saved};
}
function putConcept(t, item) {
  if ((t.concepts || []).some((c) => conceptKey(c.name) === conceptKey(item.concept.name))) throw new Error('"' + t.name + '" already has the concept "' + item.concept.name + '".');
  if ((t.concepts || []).length >= MAX_TOPIC_CONCEPTS) throw new Error('"' + t.name + '" already has ' + MAX_TOPIC_CONCEPTS + " concepts.");
  t.concepts = (t.concepts || []).concat([{name: item.concept.name, why: item.concept.why || ""}]);
  if (item.lesson && item.lesson.length) {
    t.lessons = t.lessons || {}; t.lessons[item.concept.name] = JSON.parse(JSON.stringify(item.lesson));
    t.saved_lessons = t.saved_lessons || {}; t.saved_lessons[item.concept.name] = item.saved || 0;
  }
}
// Moves a key concept, with its lesson, from one topic to another in the same module.
export function moveTopicConcept(store, moduleKey, fromId, toId, name) {
  editTopics(store, moduleKey, (topics) => {
    const from = findTopic(topics, fromId), to = findTopic(topics, toId);
    if (from === to) return;
    const item = takeTopicConcept(from, name);
    try { putConcept(to, item); } catch (e) { from.concepts.push(item.concept); throw e; }  // nothing changes if it can't go there
    from.updated_at = to.updated_at = nowIso();
  });
}
// Copies an assignment's key concept (and its lesson, if it has one) into a topic of the assignment's module.
export function copyConceptToTopic(store, assignmentId, topicId, name) {
  const a = new Assignments(store).get(assignmentId);
  const c = (a.concepts || []).find((x) => x.name === name);
  if (!c) throw new Error("That concept is no longer in this assignment.");
  return editTopics(store, a.module, (topics) => {
    const t = findTopic(topics, topicId);
    putConcept(t, {concept: c, lesson: (a.lessons || {})[name], saved: 0});
    t.updated_at = nowIso();
    return t;
  });
}
// Adds text to the end of a topic's notes, under an optional heading.
export function addToTopicNotes(store, moduleKey, id, text, heading) {
  text = String(text || "").trim();
  if (!text) throw new Error("There's nothing to add.");
  return editTopics(store, moduleKey, (topics) => {
    const t = findTopic(topics, id), notes = (t.notes || "").replace(/\s+$/, "");
    t.notes = (notes + (notes ? "\n\n" : "") + (heading ? "## " + heading + "\n\n" : "") + text) + "\n";
    t.updated_at = nowIso();
    return t;
  });
}
// Takes the part of a module's "My notes" from start to end out, and puts it into a topic's notes.
export function moveNotesToTopic(store, moduleKey, id, start, end) {
  const m = new Modules(store).get(moduleKey), notes = m.my_notes || "";
  const text = notes.slice(start, end);
  if (!text.trim()) throw new Error("Select the part of your notes to move first.");
  addToTopicNotes(store, moduleKey, id, text);
  const mods = new Modules(store), m2 = mods.get(moduleKey);
  m2.my_notes = (notes.slice(0, start).replace(/[ \t]+$/, "") + notes.slice(end)).replace(/\n{3,}/g, "\n\n");
  mods.save(m2);
  return m2.my_notes;
}
// What the AI is told when it teaches a concept in a topic (see prompts.brief).
export function topicSubject(m, t) {
  return {kind: "topic", title: t.name, description: t.description || "", notes: t.notes || "",
    module_name: m.name, module_description: m.description || "", concepts: t.concepts || [], personal: isPersonal(m)};
}
function topicBrief(s) {
  let out = (s.personal ? "Something I'm learning for myself (not for a course): " : "Module: ") + s.module_name + "\n";
  if (s.module_description) out += "About the module: " + trim(s.module_description, 500) + "\n";
  out += "Topic: " + s.title + "\n";
  if (s.description) out += "About this topic: " + s.description + "\n";
  if (s.notes && s.notes.trim()) out += 'My notes on this topic:\n"""\n' + trim(s.notes, 2000) + '\n"""\n';
  return out;
}

const TOPICS_SCHEMA = {type: "object", properties: {topics: {type: "array", minItems: 3, maxItems: 10, items: {
  type: "object", properties: {name: {type: "string"}, description: {type: "string"}}, required: ["name"]}}}, required: ["topics"]};
export function validateTopicSuggestions(obj) {
  const items = obj && !Array.isArray(obj) ? obj.topics : obj;
  if (!Array.isArray(items)) throw new Error("expected a list of topics");
  const out = [], seen = new Set();
  for (const it of items) {
    const name = clean(typeof it === "string" ? it : it && (it.name || it.title), 80);
    if (name.length < 2 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({name, description: clean(it && typeof it === "object" ? it.description || it.why : "", 300)});
  }
  if (out.length < 2) throw new Error("need at least 2 topics");
  return out.slice(0, 10);
}
prompts.moduleTopics = function (m, asgs) {
  const parts = [studentIntro(m, "A college music student is studying the module") + " They want to divide it into topics, " +
    "each with its own tab of key concepts and notes."];
  if (m.description) parts.push("Description: " + m.description);
  if ((m.subtopics || []).length) parts.push("Subtopics: " + m.subtopics.join("; "));
  if (m.notes) parts.push('Course notes or syllabus:\n"""\n' + trim(m.notes, 2500) + '\n"""');
  const classes = moduleClasses(m);
  if (classes.length) parts.push("Classes so far:\n" + classes.slice(-12).map((d) => "- " + d.title +
    (d.notes ? ": " + trim(d.notes.replace(/^## Class slides: .*\n+/, "").replace(/\s+/g, " "), 300) : "")).join("\n"));
  if ((m.my_notes || "").trim()) parts.push('The student\'s own notes:\n"""\n' + trim(m.my_notes, 1500) + '\n"""');
  for (const a of (asgs || []).slice(0, 4)) parts.push("Assignment \"" + a.title + "\": " + trim(a.brief_text, 300));
  const have = moduleTopics(m).map((t) => t.name);
  if (have.length) parts.push("Topics they already have (don't repeat these): " + have.join("; "));
  parts.push("Suggest 4-8 topics that divide this module into its main areas, in a sensible order for learning. " +
    "Each name is 1-5 words; each description is one short sentence on what the topic covers. " +
    'Reply ONLY with JSON like: {"topics": [{"name": "Copyright basics", "description": "Who owns a song and a recording, and why it matters."}]}');
  return [{role: "system", content: planner(m)}, {role: "user", content: parts.join("\n")}];
};
// Suggests topics from what the module has: description, notes, subtopics, classes and assignments.
export async function suggestTopics(llm, store, moduleKey) {
  const m = new Modules(store).get(moduleKey), asgs = new Assignments(store).list(moduleKey);
  const have = new Set(moduleTopics(m).map((t) => t.name.toLowerCase()));
  const out = await llm.chatJson(prompts.moduleTopics(m, asgs), TOPICS_SCHEMA, validateTopicSuggestions, {temperature: 0.3, maxTokens: 700});
  return out.filter((t) => !have.has(t.name.toLowerCase()));
}
prompts.topicConcepts = function (s) {
  return [{role: "system", content: (s.personal ? "You plan self-study lessons." : "You plan college lessons.") + " You reply only with JSON."}, {role: "user", content: topicBrief(s) +
    (s.concepts.length ? "Key concepts already listed (don't repeat these): " + s.concepts.map((c) => c.name).join("; ") + "\n" : "") +
    "\nList the 3-6 key concepts a student must understand to know this topic well, from the basics up. " +
    'Reply ONLY with JSON like: {"concepts": [{"name": "Mechanical royalties", "why": "Paid to songwriters each time a song is copied or streamed."}]}'}];
};
// Asks the AI for a topic's key concepts. Returns them; you add them with addTopicConcepts.
export async function suggestTopicConcepts(llm, m, t) {
  return llm.chatJson(prompts.topicConcepts(topicSubject(m, t)), CONCEPTS_SCHEMA, validateConcepts, {temperature: 0.3, maxTokens: 500});
}
// A topic as a Markdown file for the module's folder.
export function topicText(t) {
  const out = ["# " + t.name, ""];
  if (t.description) out.push(t.description, "");
  if ((t.concepts || []).length) out.push("## Key concepts", "", ...t.concepts.map((c) => "- " + c.name + (c.why ? ": " + c.why : "")), "");
  if ((t.notes || "").trim()) out.push("## My notes", "", t.notes.trim(), "");
  const unsaved = (t.concepts || []).filter((c) => ((t.lessons || {})[c.name] || []).length && !lessonSaved(t, c.name));
  if (unsaved.length) {
    out.push("## Lessons not yet in my notes", "");
    for (const c of unsaved) out.push("### " + c.name, "", ...t.lessons[c.name].map((msg) => msg.role === "user" ? "Q: " + msg.content : msg.content), "");
  }
  return out.join("\n");
}
// Cleans a topic read from a backup file.
function validTopic(t) {
  if (!t || typeof t !== "object" || !clean(t.name, 80)) return null;
  const concepts = (Array.isArray(t.concepts) ? t.concepts : []).filter((c) => c && typeof c === "object" && clean(c.name, 100))
    .slice(0, MAX_TOPIC_CONCEPTS).map((c) => ({name: clean(c.name, 100), why: clean(c.why, 300)}));
  const lessons = {}, saved = {};
  for (const c of concepts) {
    const l = t.lessons && t.lessons[c.name];
    if (Array.isArray(l)) lessons[c.name] = l.filter((x) => x && typeof x === "object" && (x.role === "user" || x.role === "assistant") && typeof x.content === "string");
    const n = t.saved_lessons && t.saved_lessons[c.name];
    if (Number.isInteger(n) && n >= 0) saved[c.name] = n;
  }
  return {id: typeof t.id === "string" && t.id ? t.id.slice(0, 40) : newTopicId(), name: clean(t.name, 80), description: clean(t.description, 300),
    concepts, lessons, saved_lessons: saved, notes: String(t.notes || ""), created_at: t.created_at || nowIso(), updated_at: t.updated_at || nowIso()};
}
function validTopics(list) {
  const out = [], names = new Set(), ids = new Set();
  for (const t of (Array.isArray(list) ? list : []).map(validTopic)) {
    if (!t || names.has(t.name.toLowerCase())) continue;
    if (ids.has(t.id)) t.id = newTopicId();
    names.add(t.name.toLowerCase()); ids.add(t.id);
    out.push(t);
    if (out.length >= MAX_TOPICS) break;
  }
  return out;
}

// ------------------------------------------------------ videos and links ---
// Recommended lessons for a module, an assignment and each to-do task. The AI
// never writes video addresses (it can make up ones that don't exist). It only
// suggests what to search for, and the app turns that into search links on
// YouTube and other sites, so every link opens real, current results. Links you
// save yourself are kept exactly as you typed them. With an optional YouTube
// key, the app can also list actual videos straight from YouTube's own search.
const enc = encodeURIComponent;
export const SEARCH_SITES = [
  {key: "youtube", label: "YouTube", url: (q) => "https://www.youtube.com/results?search_query=" + enc(q)},
  {key: "wikipedia", label: "Wikipedia", url: (q) => "https://en.wikipedia.org/w/index.php?search=" + enc(q)},
  {key: "khan", label: "Khan Academy", url: (q) => "https://www.khanacademy.org/search?page_search_query=" + enc(q)},
  {key: "scholar", label: "Google Scholar", url: (q) => "https://scholar.google.com/scholar?q=" + enc(q)},
];
// YouTube gets the full search (with "explained", "tutorial"...); the other sites get the plain topic.
export function searchLinks(topic) {
  const q = clean(topic.query || topic.title, 150), t = clean(topic.title || topic.query, 150);
  if (!q) return [];
  return SEARCH_SITES.map((s) => ({site: s.key, label: s.label, url: s.url(s.key === "youtube" ? q : t)}));
}
export function youtubeSearchUrl(query) { return SEARCH_SITES[0].url(clean(query, 150)); }
const shortName = (m) => String((m && m.name) || "").replace(/\s*\(.*\)\s*$/, "").trim();
const noUrls = (s) => clean(String(s || "").replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, " ").replace(/["“”]/g, ""), 150);

export function defaultModuleTopics(m) {
  const name = shortName(m);
  return (m.subtopics || []).slice(0, 10).map((s) => ({title: s,
    query: (s.toLowerCase().includes(name.toLowerCase()) ? s : name + " " + s) + " explained", why: ""}));
}
export function defaultAssignmentTopics(a, m) {
  const out = (a.concepts || []).map((c) => ({title: c.name, query: c.name + " explained", why: c.why || ""}));
  for (const tool of detectTools([a.brief_text, a.rubric_text].join("\n"))) out.push({title: "Using " + tool, query: "how to use " + tool + " tutorial", why: "The brief asks you to use " + tool + "."});
  return (a.concepts || []).length ? out : out.concat(defaultModuleTopics(m || {subtopics: []}));
}
// What to search for to get help with one to-do task. The AI's search is used
// while the task still reads as it did; otherwise it's built from the task itself.
export function taskQuery(t) {
  if (t.query && t.query_for === t.text) return t.query;
  if (/^(check (your|the) work against|hand (it )?in|submit)\b/i.test(t.text)) return "";  // nothing to learn for these
  const words = String(t.text).replace(/\(.*?\)/g, " ").replace(/[^\w\s'-]/g, " ").split(/\s+/).filter(Boolean).slice(0, 10);
  if (!words.length) return "";
  let q = "how to " + words.join(" ").replace(/^\w/, (c) => c.toLowerCase());
  if (t.tool && !q.toLowerCase().includes(t.tool.toLowerCase())) q += " " + t.tool;
  return clean(q, 150);
}

function resOf(o) {
  const r = o && o.resources && typeof o.resources === "object" ? o.resources : {};
  return {topics: Array.isArray(r.topics) ? r.topics : [], links: Array.isArray(r.links) ? r.links : [], made_at: r.made_at || ""};
}
export function moduleResources(m) {
  const r = resOf(m);
  return {topics: r.topics.length ? r.topics : defaultModuleTopics(m), links: r.links, ai: !!r.topics.length, made_at: r.made_at};
}
export function assignmentResources(a, m) {
  const r = resOf(a);
  return {topics: r.topics.length ? r.topics : defaultAssignmentTopics(a, m), links: r.links, ai: !!r.topics.length, made_at: r.made_at};
}
// owner is {kind: "module" | "assignment", id}. Applies change(resources, owner) and saves.
function editResources(store, owner, change) {
  const box = owner.kind === "module" ? new Modules(store) : new Assignments(store);
  const o = box.get(owner.id), r = resOf(o);
  const out = change(r, o);
  o.resources = r;
  box.save(o);
  return out;
}
export function resetResourceTopics(store, owner) { editResources(store, owner, (r) => { r.topics = []; r.made_at = ""; }); }

const RES_TOPIC = {type: "object", properties: {title: {type: "string"}, query: {type: "string"}, why: {type: "string"}}, required: ["title", "query"]};
const RES_SCHEMA = {type: "object", properties: {topics: {type: "array", minItems: 3, maxItems: 10, items: RES_TOPIC},
  tasks: {type: "array", items: {type: "object", properties: {n: {type: "integer"}, query: {type: "string"}}, required: ["n", "query"]}}},
  required: ["topics"]};
export function validateResourceTopics(obj) {
  const items = obj && !Array.isArray(obj) ? obj.topics : obj;
  if (!Array.isArray(items)) throw new Error("expected a list of topics");
  const topics = [], seen = new Set();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const title = noUrls(it.title || it.name), query = noUrls(it.query || it.search || title);
    if (title.length < 3 || query.length < 3 || seen.has(todoKey(query))) continue;
    seen.add(todoKey(query));
    topics.push({title: title.slice(0, 100), query, why: noUrls(it.why || it.reason).slice(0, 200)});
  }
  if (topics.length < 2) throw new Error("need at least 2 topics");
  const tasks = (obj && Array.isArray(obj.tasks) ? obj.tasks : []).map((t) => ({n: parseInt(t && t.n, 10), query: noUrls(t && t.query)}))
    .filter((t) => t.n > 0 && t.query.length >= 3);
  return {topics: topics.slice(0, 10), tasks};
}
const RES_RULES = "Rules:\n- Do NOT write any links, web addresses or video titles: you can't check them. Give search queries only.\n" +
  "- Each query is what to type into YouTube to find a good free lesson: specific (name the exact skill, technique, software, genre or idea), " +
  "3-10 words, often ending in a word like explained, tutorial, for beginners or step by step.\n" +
  "- \"title\" is the topic in a few words; \"why\" is one short sentence on how it helps with this course.\n";
prompts.moduleResources = function (m, asgs) {
  const parts = [studentIntro(m, "A college music student is studying the module")];
  if (m.description) parts.push("Description: " + m.description);
  if ((m.subtopics || []).length) parts.push("Subtopics: " + m.subtopics.join("; "));
  if (m.notes) parts.push('Course notes:\n"""\n' + trim(m.notes, 1500) + '\n"""');
  const classes = moduleClasses(m).map((d) => d.title);
  if (classes.length) parts.push("Classes so far: " + classes.slice(-10).join("; "));
  for (const a of asgs.slice(0, 5)) parts.push("Assignment \"" + a.title + "\":\n\"\"\"\n" + trim(a.brief_text, 600) + '\n"""');
  parts.push("Suggest 6-8 topics to look up for video lessons and reading that would help most with this module" +
    (asgs.length ? " and especially with its assignments" : "") + ".\n" + RES_RULES +
    'Reply ONLY with JSON like: {"topics": [{"title": "Gain staging", "query": "gain staging live sound explained", "why": "You set mixer levels in the practical."}]}');
  return [{role: "system", content: "You recommend study resources to " + (isPersonal(m) ? "people teaching themselves" : "college students") + ". You reply only with JSON."},
    {role: "user", content: parts.join("\n")}];
};
prompts.assignmentResources = function (a, m, tasks) {
  let text = prompts.brief(a) + (m ? "Module: " + m.name + "\n" : "");
  if ((a.concepts || []).length) text += "Key concepts: " + a.concepts.map((c) => c.name).join("; ") + "\n";
  if (tasks.length) text += "The student's to-do list:\n" + tasks.map((t, i) => (i + 1) + ". " + t.text + (t.tool ? " (using " + t.tool + ")" : "")).join("\n") + "\n";
  text += "\nSuggest 4-8 topics to look up for video lessons and reading that would help the student do THIS assignment well, following what the brief asks for.\n" + RES_RULES +
    (tasks.length ? "- Also give one YouTube search query for each to-do task, to find a lesson that shows how to do that task (for an app task, how to do it in that app). \"n\" is the task's number.\n" : "") +
    'Reply ONLY with JSON like: {"topics": [{"title": "Writing a reflective evaluation", "query": "how to write a reflective evaluation music project", "why": "The brief asks for a 500-word reflection."}]' +
    (tasks.length ? ', "tasks": [{"n": 1, "query": "how to compose a 16 bar melody tutorial"}]' : "") + "}";
  return [{role: "system", content: "You recommend study resources to college students. You reply only with JSON."}, {role: "user", content: text}];
};
export async function suggestModuleResources(llm, store, key) {
  const m = new Modules(store).get(key), asgs = new Assignments(store).list(key);
  const res = await llm.chatJson(prompts.moduleResources(m, asgs), RES_SCHEMA, validateResourceTopics, {temperature: 0.3, maxTokens: 900});
  editResources(store, {kind: "module", id: key}, (r) => { r.topics = res.topics; r.made_at = nowIso(); });
  return res.topics;
}
// Topics for the assignment, plus a search for each task still to do.
export async function suggestAssignmentResources(llm, store, id) {
  const a = new Assignments(store).get(id), mods = new Modules(store), m = mods.has(a.module) ? mods.get(a.module) : null;
  const tasks = (a.todos || []).filter((t) => !t.done).slice(0, 25);
  const res = await llm.chatJson(prompts.assignmentResources(a, m, tasks), RES_SCHEMA, validateResourceTopics, {temperature: 0.3, maxTokens: 1500});
  let matched = 0;
  editResources(store, {kind: "assignment", id}, (r, fresh) => {
    r.topics = res.topics; r.made_at = nowIso();
    for (const {n, query} of res.tasks) {
      const want = tasks[n - 1], t = want && (fresh.todos || []).find((x) => x.id === want.id);
      if (t) { t.query = query; t.query_for = t.text; matched++; }
    }
  });
  return {topics: res.topics, tasks: matched};
}

// Links you save yourself.
export function cleanLinkUrl(u) {
  let s = String(u || "").trim();
  if (!s) throw new Error("Paste the link's web address.");
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  let url;
  try { url = new URL(s); } catch (e) { throw new Error("That doesn't look like a web address."); }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) throw new Error("That doesn't look like a web address. It should start with https://");
  return url.href;
}
export function linkHost(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
function linkFields(f) {
  const url = cleanLinkUrl(f.url);
  return {url, title: clean(f.title, 200) || linkHost(url), note: String(f.note || "").trim().slice(0, 1000)};
}
const newLinkId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const linkOps = {
  add(store, owner, f) {
    const l = Object.assign({id: newLinkId()}, linkFields(f), {added_at: nowIso()});
    editResources(store, owner, (r) => {
      if (r.links.some((x) => x.url === l.url)) throw new Error("You've already saved that link here.");
      r.links.push(l);
    });
    return l;
  },
  update(store, owner, id, f) {
    const fields = linkFields(f);
    return editResources(store, owner, (r) => {
      const l = r.links.find((x) => x.id === id);
      if (!l) throw new Error("That link no longer exists.");
      return Object.assign(l, fields);
    });
  },
  remove(store, owner, id) { editResources(store, owner, (r) => { r.links = r.links.filter((x) => x.id !== id); }); },
};
function validResources(r) {
  if (!r || typeof r !== "object") return undefined;
  const topics = (Array.isArray(r.topics) ? r.topics : []).filter((t) => t && typeof t === "object").slice(0, 10)
    .map((t) => ({title: noUrls(t.title).slice(0, 100), query: noUrls(t.query), why: noUrls(t.why).slice(0, 200)})).filter((t) => t.title && t.query);
  const links = [];
  for (const l of (Array.isArray(r.links) ? r.links : []).slice(0, 200)) {
    try { links.push(Object.assign({id: typeof l.id === "string" ? l.id.slice(0, 40) : newLinkId()}, linkFields(l), {added_at: l.added_at || nowIso()})); } catch (e) { /* skip bad links */ }
  }
  return {topics, links, made_at: topics.length ? String(r.made_at || "") : ""};
}
function resourcesMarkdown(res) {
  const out = [];
  if (res.links.length) out.push("## My saved links", "", ...res.links.map((l) => "- " + l.title + ": " + l.url + (l.note ? " (" + l.note.replace(/\s+/g, " ") + ")" : "")), "");
  if (res.topics.length) out.push("## Recommended searches", "", ...res.topics.map((t) => "- " + t.title + ": " + youtubeSearchUrl(t.query)), "");
  return out;
}

// YouTube's own search, with your free YouTube Data API key. Optional.
export function loadYouTubeKey(store) { return String((store.get("youtube", {}) || {}).apiKey || ""); }
export function saveYouTubeKey(store, k) { k = String(k || "").trim(); if (k) store.set("youtube", {apiKey: k}); else store.remove("youtube"); }
const ENTITIES = {"&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'"};
const unescapeHtml = (s) => String(s || "").replace(/&(amp|lt|gt|quot|apos|#39);/g, (e) => ENTITIES[e]);
export async function youtubeVideos(apiKey, query, fetchFn) {
  fetchFn = fetchFn || ((...a) => fetch(...a));
  const url = "https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=5&safeSearch=strict&videoEmbeddable=any&q=" +
    enc(clean(query, 150)) + "&key=" + enc(apiKey);
  let r, data = null;
  try { r = await fetchFn(url); } catch (e) { throw new Error("Couldn't reach YouTube. Check your internet connection."); }
  try { data = await r.json(); } catch (e) { data = null; }
  if (!r.ok) {
    const reason = String((data && data.error && data.error.errors && data.error.errors[0] && data.error.errors[0].reason) || "");
    if (/quota|rateLimit/i.test(reason)) throw new Error("Your YouTube key has used up today's free searches. It resets tomorrow. The search links still work.");
    if (r.status === 400 || r.status === 403) throw new Error("YouTube didn't accept your key. Check it in Settings, and that the YouTube Data API v3 is turned on for it.");
    throw new Error("YouTube search didn't work (error " + r.status + "). The search links still work.");
  }
  return ((data && data.items) || []).map((it) => {
    const id = it && it.id && it.id.videoId, s = (it && it.snippet) || {};
    return /^[\w-]{11}$/.test(id || "") ? {id, url: "https://www.youtube.com/watch?v=" + id, title: unescapeHtml(s.title) || "YouTube video",
      channel: unescapeHtml(s.channelTitle), year: String(s.publishedAt || "").slice(0, 4)} : null;
  }).filter(Boolean);
}

// Screenshots: sorted by file name, which for Mac screenshots is the order you took them.
export function sortSlideFiles(files) {
  return Array.from(files).sort((x, y) => String(x.name).localeCompare(String(y.name), undefined, {numeric: true, sensitivity: "base"}));
}

// ------------------------------------------------------- PowerPoint files ---
// A .pptx (from PowerPoint, Keynote's "Export to PowerPoint" or Google Slides'
// "Download > Microsoft PowerPoint") is a zip of XML files. This reads it on
// this computer with no library: the zip's own index, the browser's built-in
// deflate decoder, and the slide text and speaker notes out of the XML.

// Returns {path: Uint8Array} for the files in a zip whose path passes want(path).
export async function readZip(bytes, want) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), dec = new TextDecoder();
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("not a zip file");
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error("the file is damaged");
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true), name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (want && !want(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), raw = b.subarray(start, start + csize);
    if (method === 0) out[name] = raw;
    else if (method === 8) out[name] = await inflateRaw(raw);
    else throw new Error("it uses a kind of compression this app can't read");
  }
  return out;
}
async function inflateRaw(raw) {
  if (typeof DecompressionStream === "undefined") throw new Error("this browser is too old to open it. Update the browser, or save the slides as a PDF");
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function xmlUnescape(s) {
  return s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] === "#") { const n = k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); try { return String.fromCodePoint(n); } catch (er) { return ""; } }
    return {lt: "<", gt: ">", quot: '"', apos: "'", amp: "&"}[k];
  });
}
// The text of a slide (or notes page): one line per paragraph, shapes in order.
// skipNumbers drops the slide number and the copy of the slide on a notes page.
export function pptxXmlText(xml, skipNumbers) {
  const lines = [];
  for (const sh of String(xml).split(/<p:sp>|<p:sp\s[^>]*>/)) {
    if (skipNumbers && /<p:ph\b[^>]*type="(?:sldNum|sldImg|dt|ftr|hdr)"/.test(sh)) continue;
    for (const para of sh.split(/<\/a:p>/)) {
      const runs = [];
      para.replace(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<a:t\s*\/>|<a:br\b[^>]*\/>/g, (m, t) => { runs.push(t === undefined ? (m.startsWith("<a:br") ? "\n" : "") : xmlUnescape(t)); return m; });
      const line = runs.join("").trim();
      if (line) lines.push(line);
    }
  }
  return lines.join("\n");
}
function relTargets(xml, base) {
  const out = {};
  String(xml || "").replace(/<Relationship\b([^>]*)\/?>/g, (m, attrs) => {
    const id = (attrs.match(/\bId="([^"]+)"/) || [])[1], target = (attrs.match(/\bTarget="([^"]+)"/) || [])[1], type = (attrs.match(/\bType="([^"]+)"/) || [])[1] || "";
    if (id && target) out[id] = {target: resolvePath(base, xmlUnescape(target)), type};
    return m;
  });
  return out;
}
function resolvePath(base, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
  return parts.join("/");
}
// Returns one text per slide, in the deck's order, with the speaker notes after the slide's own text.
export async function readPptx(bytes) {
  const files = await readZip(bytes, (n) => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/[^/]+\.xml|slides\/_rels\/[^/]+\.rels|notesSlides\/[^/]+\.xml)$/.test(n));
  const dec = new TextDecoder(), txt = (path) => (files[path] ? dec.decode(files[path]) : "");
  const pres = txt("ppt/presentation.xml");
  if (!pres) throw new Error("it isn't a PowerPoint presentation");
  const rels = relTargets(txt("ppt/_rels/presentation.xml.rels"), "ppt/presentation.xml");
  const order = [];
  const list = (pres.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/) || [])[1] || "";
  list.replace(/<p:sldId\b[^>]*\br:id="([^"]+)"/g, (m, rid) => { if (rels[rid]) order.push(rels[rid].target); return m; });
  const out = [];
  for (const path of order) {
    if (!files[path]) continue;
    if (/\bshow="0"/.test((txt(path).match(/<p:sld\b[^>]*>/) || [""])[0])) continue;  // hidden slide
    const slide = pptxXmlText(txt(path), true);
    const srels = relTargets(txt(path.replace(/([^/]+)$/, "_rels/$1.rels")), path);
    const notesRel = Object.values(srels).find((r) => /\/notesSlide$/.test(r.type));
    const notes = notesRel ? pptxXmlText(txt(notesRel.target), true) : "";
    out.push([slide, notes ? "Speaker notes: " + notes : ""].filter(Boolean).join("\n"));
  }
  return out;
}

// Reading slides in the browser. PDF text is read with PDF.js; screenshots, and PDF
// pages that are pictures, are read with Tesseract (text recognition on this
// computer). Both libraries are pinned versions from jsDelivr, loaded only when used.
let pdfjsLib = null, ocrWorker = null;
async function loadPdfjs(importer) {
  if (pdfjsLib) return pdfjsLib;
  const lib = await (importer || ((u) => import(u)))(PDFJS_URL);
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  pdfjsLib = lib;
  return lib;
}
function loadScript(url) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url; s.async = true; s.crossOrigin = "anonymous";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Couldn't load the text reader. Check your internet connection and try again."));
    document.head.appendChild(s);
  });
}
async function getOcr(onProgress) {
  if (ocrWorker) return ocrWorker;
  if (!globalThis.Tesseract) await loadScript(TESSERACT_URL);
  onProgress && onProgress("Getting the text reader ready (first time only)...");
  ocrWorker = await globalThis.Tesseract.createWorker("eng", 1, {
    workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
    corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
    langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
  });
  return ocrWorker;
}
async function ocr(image, onProgress) {
  const w = await getOcr(onProgress);
  const r = await w.recognize(image);
  return cleanSlideText(r.data.text);
}
// Returns one text per slide. onProgress(message) shows what's happening.
export async function readSlideFiles(files, onProgress) {
  onProgress = onProgress || (() => {});
  const out = [];
  for (const f of sortSlideFiles(files)) {
    if (out.length >= MAX_SLIDES) break;
    const isPdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
    if (isPdf) {
      onProgress("Opening " + f.name + "...");
      const lib = await loadPdfjs();
      let doc;
      try { doc = await lib.getDocument({data: new Uint8Array(await f.arrayBuffer())}).promise; } catch (e) {
        throw new Error("Couldn't open " + f.name + ". Is it a PDF? (" + ((e && e.message) || e) + ")");
      }
      for (let p = 1; p <= doc.numPages && out.length < MAX_SLIDES; p++) {
        onProgress("Reading slide " + p + " of " + doc.numPages + "...");
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        let text = cleanSlideText(tc.items.map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join(""));
        if (text.replace(/\W/g, "").length < 8) {  // the page is a picture: read the words in it
          const vp = page.getViewport({scale: 2});
          const c = document.createElement("canvas");
          c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
          await page.render({canvasContext: c.getContext("2d"), viewport: vp}).promise;
          onProgress("Reading the words in slide " + p + " of " + doc.numPages + " (it's a picture)...");
          text = await ocr(c, onProgress);
        }
        out.push(text);
      }
    } else if (/\.pptx$/i.test(f.name) || /presentationml\.presentation$/i.test(f.type)) {
      onProgress("Reading " + f.name + "...");
      let texts;
      try { texts = await readPptx(new Uint8Array(await f.arrayBuffer())); } catch (e) {
        throw new Error("Couldn't open " + f.name + ": " + ((e && e.message) || e) + ".");
      }
      for (const t of texts) { if (out.length >= MAX_SLIDES) break; out.push(cleanSlideText(t)); }
    } else if (/\.(ppt|key|odp)$/i.test(f.name)) {
      throw new Error(f.name + " is an older or Keynote file this app can't read. Save it as .pptx (File > Save As or Export) or as a PDF, then add that.");
    } else if (/^image\//i.test(f.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)) {
      onProgress("Reading the words in " + f.name + "...");
      out.push(await ocr(f, onProgress));
    } else {
      throw new Error(f.name + " isn't a PowerPoint, PDF or picture. Add the .pptx or PDF of the slides, or screenshots.");
    }
  }
  return out;
}

// ----------------------------------------------------------------- topics ---

// ---------------------------------------------------------------- modules ---
// A module is a class subject you study (MIDI, Music composition, ...). Each
// one has its own question bank, progress, spaced review and notes. Modules
// live in this browser's storage; the first time the app runs it creates the
// built-in ones plus some starter modules, all of which you can edit or delete.

export const STARTER_MODULES = {
  "music-business": {
    name: "Music business and marketing",
    description: "How the music industry works and how artists earn, promote and protect their music.",
    subtopics: ["copyright, publishing and ownership", "royalties and collecting societies", "record deals and contracts",
      "streaming, distribution and release planning", "music marketing and social media", "branding and building an audience",
      "live music business and touring", "music industry careers, networking and freelancing"],
  },
  "creative-labs": {
    name: "Creative project labs",
    description: "Planning, making and reflecting on creative music projects.",
    subtopics: ["reading a brief and planning a project", "creative research and reference tracks", "collaboration and teamwork",
      "production workflow and file management", "critical listening and giving feedback", "reflective practice and evaluation",
      "presenting and pitching your work", "time management and meeting deadlines"],
  },
  "composition": {
    name: "Music composition",
    description: "Writing and developing musical ideas, from melody and harmony to form and arranging.",
    subtopics: ["melody writing", "harmony and chord progressions", "rhythm and groove", "song structure and form",
      "motifs and thematic development", "arranging and orchestration", "counterpoint and voice leading", "composing for film, games and media"],
  },
};

function seedModules(store) {
  const mods = {};
  for (const [k, t] of Object.entries(TOPICS)) mods[k] = {key: k, name: t.name, description: "", notes: "", my_notes: "", subtopics: t.subtopics.slice(), created_at: nowIso()};
  mods.live.name = "Live sound practices (PA setup, mic placement, gain staging, feedback)";
  for (const [k, t] of Object.entries(STARTER_MODULES)) mods[k] = Object.assign({key: k, notes: "", my_notes: "", created_at: nowIso()}, JSON.parse(JSON.stringify(t)));
  // Anything already studied under a name we don't know becomes a module, so no work is lost.
  for (const k of store.keys("questions:").concat(store.keys("progress:"))) {
    if (!mods[k] && !k.startsWith(ASSIGNMENT_PREFIX) && SAFE_KEY.test(k))
      mods[k] = {key: k, name: k.replace(/-/g, " "), description: "", notes: "", my_notes: "", subtopics: ["general"], created_at: nowIso()};
  }
  return mods;
}

// Modules are in one of two sections: your college modules (the default) and
// "My learning", for anything you're teaching yourself (a whole module can be
// one focused concept). Both work the same way; they're just listed apart.
export const PERSONAL_SECTION = "personal", COLLEGE_SECTION = "college";
export function isPersonal(m) { return !!m && m.section === PERSONAL_SECTION; }
export function moduleSection(m) { return isPersonal(m) ? PERSONAL_SECTION : COLLEGE_SECTION; }
// How the AI is told who is studying this module.
function studentIntro(m, college) {
  return isPersonal(m) ? "Someone is teaching themselves \"" + m.name + "\" for their own learning, not for a course."
    : college + " \"" + m.name + "\".";
}
const planner = (m) => (isPersonal(m) ? "You plan self-study courses." : "You plan college courses.") + " You reply only with JSON.";

export class Modules {
  constructor(store) { this.store = store; }
  all() {
    let mods = this.store.get("modules", null);
    if (!mods || typeof mods !== "object") {
      mods = seedModules(this.store);
      this.store.set("modules", mods);
    }
    return mods;
  }
  // section: "college" or "personal" lists only that section; leave it out for every module.
  list(section) {
    return Object.values(this.all()).filter((m) => !section || moduleSection(m) === section).sort((a, b) => a.name.localeCompare(b.name));
  }
  has(key) { return !!this.all()[key]; }
  get(key) { const m = this.all()[key]; if (!m) throw new Error("That module no longer exists."); return m; }
  save(m) { const all = this.all(); m.updated_at = nowIso(); all[m.key] = m; this.store.set("modules", all); }
  add(f) {
    const name = (f.name || "").trim();
    if (!name) throw new Error("Give the module a name.");
    const all = this.all();
    if (Object.values(all).some((m) => m.name.toLowerCase() === name.toLowerCase())) throw new Error("You already have a module called that.");
    let base = slug(name);
    if (base.startsWith(ASSIGNMENT_PREFIX)) base = "m-" + base;
    let key = base, n = 2;
    while (all[key] || this.store.get("questions:" + key, null) || this.store.get("progress:" + key, null)) key = base + "-" + n++;
    const m = {key, name: name.slice(0, 120), description: (f.description || "").trim().slice(0, 500), notes: (f.notes || "").trim(),
      my_notes: "", subtopics: cleanSubtopics(f.subtopics), created_at: nowIso()};
    if (f.section === PERSONAL_SECTION) m.section = PERSONAL_SECTION;
    this.save(m);
    return m;
  }
  update(key, f) {
    const m = this.get(key);
    if (f.name !== undefined) {
      const name = String(f.name).trim();
      if (!name) throw new Error("Give the module a name.");
      if (this.list().some((x) => x.key !== key && x.name.toLowerCase() === name.toLowerCase())) throw new Error("You already have a module called that.");
      m.name = name.slice(0, 120);
    }
    if (f.description !== undefined) m.description = String(f.description).trim().slice(0, 500);
    if (f.notes !== undefined) m.notes = String(f.notes).trim();
    if (f.my_notes !== undefined) m.my_notes = String(f.my_notes);
    if (f.subtopics !== undefined) m.subtopics = cleanSubtopics(f.subtopics);
    if (f.section !== undefined) { if (f.section === PERSONAL_SECTION) m.section = PERSONAL_SECTION; else delete m.section; }
    this.save(m);
    return m;
  }
  // Deletes the module with its questions and progress. Its assignments are
  // never deleted with it: they move to the "General" folder.
  remove(key) {
    const all = this.all();
    delete all[key];
    this.store.set("modules", all);
    this.store.remove("questions:" + key);
    this.store.remove("progress:" + key);
    const asg = this.store.get("assignments", {}) || {};
    const moved = Object.values(asg).filter((a) => a.module === key);
    if (moved.length) {
      const general = key === GENERAL_MODULE ? null : ensureGeneralModule(this.store);
      if (!general) {  // deleting General itself while it holds work: recreate it
        const a2 = this.all(); a2[GENERAL_MODULE] = {key: GENERAL_MODULE, name: "General", description: "", notes: "", my_notes: "",
          subtopics: ["study skills and key ideas"], created_at: nowIso()}; this.store.set("modules", a2);
      }
      for (const a of moved) a.module = GENERAL_MODULE;
      this.store.set("assignments", asg);
    }
    return moved.length;
  }
}

export function ensureGeneralModule(store) {
  const mods = new Modules(store);
  if (!mods.has(GENERAL_MODULE)) {
    const all = mods.all();
    all[GENERAL_MODULE] = {key: GENERAL_MODULE, name: "General", description: "Assignments that aren't in a specific module yet.",
      notes: "", my_notes: "", subtopics: ["study skills and key ideas"], created_at: nowIso()};
    store.set("modules", all);
  }
  return GENERAL_MODULE;
}

export function cleanSubtopics(v) {
  const list = (Array.isArray(v) ? v : String(v || "").split(/\n|;/)).map((x) => String(x).replace(/^\s*[-*•\d.)]+\s*/, "").trim())
    .filter(Boolean).map((x) => x.slice(0, 120));
  const uniq = Array.from(new Set(list)).slice(0, 12);
  return uniq.length ? uniq : [];
}

const SUBTOPICS_SCHEMA = {type: "object", properties: {subtopics: {type: "array", items: {type: "string"}, minItems: 4, maxItems: 10}}, required: ["subtopics"]};
export function validateSubtopics(obj) {
  const items = obj && !Array.isArray(obj) ? obj.subtopics : obj;
  if (!Array.isArray(items)) throw new Error("expected a list of subtopics");
  const out = cleanSubtopics(items.map((x) => (x && typeof x === "object" ? x.name : x)));
  if (out.length < 3) throw new Error("need at least 3 subtopics");
  return out.slice(0, 10);
}

// Asks the AI to split a new module into 6-8 study areas, guided by its notes.
export async function suggestSubtopics(llm, m) {
  const parts = [studentIntro(m, "A college music technology student is studying the module")];
  if (m.description) parts.push("Description: " + m.description);
  if (m.notes) parts.push('Course notes or syllabus:\n"""\n' + trim(m.notes, 3000) + '\n"""');
  parts.push("List 6-8 subtopics to quiz them on, each a short phrase, covering the module evenly. " +
    'Reply ONLY with JSON like: {"subtopics": ["copyright basics", "royalties"]}');
  return llm.chatJson([{role: "system", content: planner(m)}, {role: "user", content: parts.join("\n")}],
    SUBTOPICS_SCHEMA, validateSubtopics, {temperature: 0.3, maxTokens: 400});
}

export function topicInfo(store, key) {
  if (key.startsWith(ASSIGNMENT_PREFIX)) {
    const a = new Assignments(store).get(key.slice(ASSIGNMENT_PREFIX.length));
    const subs = (a.concepts || []).map((c) => c.name);
    return {key, name: "Assignment: " + a.title, subtopics: subs.length ? subs : ["key ideas in the brief"], context: a.brief_text, contextKind: "brief"};
  }
  const mods = new Modules(store);
  if (mods.has(key)) {
    const m = mods.get(key);
    const context = [m.description, m.notes].filter(Boolean).join("\n\n");
    return {key, name: m.name, subtopics: m.subtopics && m.subtopics.length ? m.subtopics.slice() : ["key ideas of " + m.name],
      context: context || null, contextKind: "notes", personal: isPersonal(m)};
  }
  throw new Error("Unknown topic " + key);
}

export function allTopicKeys(store) {
  const asg = new Assignments(store).list();  // first, so old assignments are filed into General before modules are listed
  return new Modules(store).list().map((m) => m.key).concat(asg.map((a) => ASSIGNMENT_PREFIX + a.id));
}

// -------------------------------------------------------------- generator ---

export function planDifficulties(n, centre) {
  const pattern = [0, 0, 1, 0, -1, 1, 0, 0, -1, 1];
  return Array.from({length: n}, (_, i) => Math.max(DIFFICULTY_MIN, Math.min(DIFFICULTY_MAX, centre + pattern[i % pattern.length])));
}

export async function generateOne(llm, bank, info, subtopic, difficulty, source) {
  const cleaned = await llm.chatJson(prompts.question(info.name, subtopic, difficulty, bank.recentTexts(subtopic, 6), info.context, info.contextKind),
    QUESTION_SCHEMA, validateQuestion, {temperature: 0.6, maxTokens: 500});
  return bank.add(cleaned, subtopic, difficulty, source);
}

export async function generate(store, llm, key, n, opts) {
  opts = opts || {};
  const info = topicInfo(store, key), bank = new QuestionBank(store, key);
  const levels = opts.level ? Array(n).fill(+opts.level) : planDifficulties(n, new Progress(store, key).difficulty);
  const source = key.startsWith(ASSIGNMENT_PREFIX) ? "assignment:" + key.slice(ASSIGNMENT_PREFIX.length) : "generated";
  let added = 0, failed = 0, dupes = 0;
  for (let i = 0; i < n; i++) {
    const counts = {};
    info.subtopics.forEach((s) => (counts[s] = 0));
    bank.questions.forEach((q) => { if (q.subtopic in counts) counts[q.subtopic]++; });
    const sub = info.subtopics.reduce((best, s) => (counts[s] < counts[best] ? s : best), info.subtopics[0]);
    if (opts.onProgress) opts.onProgress(i, n, sub + " (level " + levels[i] + ")");
    try {
      const q = await generateOne(llm, bank, info, sub, levels[i], source);
      if (q) added++; else dupes++;
    } catch (e) {
      failed++;
      if (/reach|key|rate limit|overloaded|model '|No AI/.test(e.message)) throw e;
    }
  }
  if (opts.onProgress) opts.onProgress(n, n, "done");
  return {added, failed, duplicates: dupes, total: bank.length};
}

// ------------------------------------------------------------------- quiz ---

export class QuizSession {
  // mode "adaptive" (normal) or "review" (spaced-repetition: only questions due today)
  constructor(store, llm, key, length, mode) {
    this.store = store; this.llm = llm; this.key = key; this.mode = mode || "adaptive";
    this.info = topicInfo(store, key);
    this.bank = new QuestionBank(store, key);
    this.progress = new Progress(store, key);
    this.dueQueue = this.mode === "review" ? this.progress.dueIds().filter((id) => this.bank.byId(id)) : [];
    this.length = this.mode === "review" ? Math.min(length, this.dueQueue.length) : length;
    this.asked = []; this.results = []; this.current = null; this.lastWrong = null;
    this.startDifficulty = this.progress.difficulty;
  }
  get finished() { return this.results.length >= this.length; }
  get difficulty() { return this.progress.difficulty; }
  async next() {
    if (this.finished) return null;
    if (this.current) return this.current;
    let q = null;
    if (this.mode === "review") {
      q = this.bank.byId(this.dueQueue.shift());
    } else {
      const mastery = {};
      for (const [k, v] of Object.entries(this.progress.data.subtopic_stats)) mastery[k] = v.mastery;
      q = this.bank.pick(this.difficulty, this.asked, this.progress.data.question_stats, mastery);
      if (!q) {
        const weak = this.progress.weakSpots().map((w) => w.subtopic).filter((s) => this.info.subtopics.includes(s));
        const sub = weak[0] || this.info.subtopics[Math.floor(Math.random() * this.info.subtopics.length)];
        q = await generateOne(this.llm, this.bank, this.info, sub, this.difficulty, "generated");
      }
    }
    this.current = q;
    return q;
  }
  answer(chosen, confidence) {
    const q = this.current;
    if (!q) throw new Error("No question waiting for an answer");
    const before = this.difficulty;
    const dec = this.progress.record(q, chosen, confidence, this.mode !== "review");
    const correct = chosen != null && chosen === q.answer_index;
    this.asked.push(q.id);
    const r = {id: q.id, subtopic: q.subtopic || "", correct, chosen, answer_index: q.answer_index, explanation: q.explanation, question: q.question, choices: q.choices,
      difficulty_before: before, difficulty: dec.difficulty, change: dec.change, reexplain: dec.reexplain};
    this.results.push(r);
    this.lastWrong = correct ? null : {q, chosen};
    this.current = null;
    return r;
  }
  reexplain() {
    if (!this.lastWrong) return (async function* () {})();
    return this.llm.stream(prompts.reexplain(this.lastWrong.q, this.lastWrong.chosen, this.info.personal), {temperature: 0.6, maxTokens: 450});
  }
  summary() {
    return {answered: this.results.length, correct: this.results.filter((r) => r.correct).length,
      start_difficulty: this.startDifficulty, end_difficulty: this.difficulty, weak_spots: this.progress.weakSpots().slice(0, 3),
      mode: this.mode};
  }
}

// ------------------------------------------------------------ review/stats ---

export function progressKeys(store) { return store.keys("progress:"); }

export function report(store, key) {
  const prog = new Progress(store, key), bank = new QuestionBank(store, key);
  const misses = prog.recentMisses().map((id) => bank.byId(id)).filter(Boolean)
    .map((q) => ({question: q.question, answer: q.choices[q.answer_index], subtopic: q.subtopic || ""}));
  let name = key, personal = false;
  try { const info = topicInfo(store, key); name = info.name; personal = !!info.personal; } catch (e) { /* deleted assignment */ }
  return {topic: key, name, personal, totals: prog.totals(), subtopics: prog.allSubtopics(), weak: prog.weakSpots(), misses};
}

export function studyPlan(llm, rep) {
  const weak = rep.weak.length ? rep.weak : rep.subtopics.slice(0, 3);
  return llm.stream(prompts.weakSpots(rep.name, weak, rep.misses.map((m) => m.question), rep.personal), {temperature: 0.5, maxTokens: 500});
}

export function streak(daySet, today) {
  today = today || todayStr();
  let d = daySet.has(today) ? today : addDays(today, -1), n = 0;
  while (daySet.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

export function stats(store, today) {
  today = today || todayStr();
  const days = new Set(), due = [];
  let answeredToday = 0;
  for (const key of progressKeys(store)) {
    let info;
    try { info = topicInfo(store, key); } catch (e) { continue; }
    const p = new Progress(store, key), bank = new QuestionBank(store, key);
    for (const h of p.data.history) {
      const d = String(h.ts || "").slice(0, 10);
      if (!d) continue;
      days.add(d);
      if (d === today) answeredToday++;
    }
    const n = p.dueIds(today).filter((id) => bank.byId(id)).length;
    if (n) due.push({key, name: info.name, due: n});
  }
  return {streak: streak(days, today), studiedToday: days.has(today), answeredToday, daysStudied: days.size,
    dueTotal: due.reduce((a, r) => a + r.due, 0), due};
}

// ------------------------------------------------------------- read aloud ---
// Uses the voices built into the computer and Chrome (the Web Speech API), so it
// needs no account, key or download. Each voice is offered as a "teacher".

// Joke and sound-effect voices that macOS lists alongside the real ones.
const NOVELTY_VOICES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|junior|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|fred|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley)\b/i;
const ACCENTS = {"en-gb": "British", "en-us": "American", "en-au": "Australian", "en-ie": "Irish", "en-in": "Indian",
  "en-za": "South African", "en-nz": "New Zealand", "en-ca": "Canadian", "en-sg": "Singaporean", "en-scotland": "Scottish",
  "en-gb-scotland": "Scottish", "en-gb-wls": "Welsh", "en-ng": "Nigerian", "en-ke": "Kenyan", "en-ph": "Filipino"};
export const SPEECH_PACES = [
  {rate: 0.85, label: "Calm (slower)"}, {rate: 1, label: "Normal"}, {rate: 1.2, label: "Quick"}, {rate: 1.45, label: "Very quick"},
];

export function voiceAccent(lang) {
  const l = String(lang || "").toLowerCase().replace(/_/g, "-");
  if (ACCENTS[l]) return ACCENTS[l];
  try {
    const name = new Intl.DisplayNames(["en"], {type: "language"}).of(l);
    if (name && name.toLowerCase() !== l) return name;
  } catch (e) { /* old browser */ }
  return l || "Unknown";
}

// "Google UK English Female" -> "UK English Female"; "Daniel (Enhanced)" -> "Daniel (enhanced)".
export function voiceDisplayName(name) {
  return String(name || "Voice").replace(/^(Google|Microsoft)\s+/i, "").replace(/\s+Online \(Natural\)/i, " (natural)")
    .replace(/\((Enhanced|Premium)\)/i, (m, w) => "(" + w.toLowerCase() + ")").replace(/\s+-\s+.*$/, "").trim();
}

// Turns the browser's voice list into teachers: real voices only, English first
// (your own accent first of all), then the rest, each with a friendly label.
export function teacherVoices(voices, opts) {
  opts = opts || {};
  const want = String(opts.lang || "en-GB").toLowerCase();
  const seen = new Set(), out = [];
  for (const v of voices || []) {
    if (!v || !v.name || NOVELTY_VOICES.test(v.name) || seen.has(v.voiceURI || v.name)) continue;
    const lang = String(v.lang || "").replace(/_/g, "-");
    const english = /^en\b/i.test(lang);
    if (!english && !opts.allLanguages) continue;
    seen.add(v.voiceURI || v.name);
    out.push({id: v.voiceURI || v.name, name: voiceDisplayName(v.name), lang, accent: voiceAccent(lang),
      online: v.localService === false, label: voiceDisplayName(v.name) + " · " + voiceAccent(lang) + (v.localService === false ? " · needs internet" : "")});
  }
  const rank = (t) => (t.lang.toLowerCase() === want ? 0 : /^en\b/i.test(t.lang) ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || a.accent.localeCompare(b.accent) || a.name.localeCompare(b.name));
}

// Plain text for reading aloud: no Markdown symbols, links or code marks.
export function speakableText(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/^\s*#{1,6}\s*(.+?)\s*#*\s*$/gm, "$1.")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^\s*(\d+)[.)]\s+/gm, "$1. ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\.\.+(?=\s|$)/g, ".")
    .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

// Splits text into short pieces. Chrome stops long speeches part way, and short
// pieces also make pause, resume and changing the teacher instant.
export function speechChunks(text, max) {
  max = max || 220;
  const out = [];
  for (const para of speakableText(text).split(/\n+/)) {
    const sentences = para.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) || [];
    let cur = "";
    for (let snt of sentences) {
      snt = snt.trim();
      if (!snt) continue;
      while (snt.length > max) {  // a very long sentence: break at a comma or space
        let cut = snt.lastIndexOf(", ", max);
        if (cut < max / 2) cut = snt.lastIndexOf(" ", max);
        if (cut < 1) cut = max;
        if (cur) { out.push(cur); cur = ""; }
        out.push(snt.slice(0, cut + 1).trim());
        snt = snt.slice(cut + 1).trim();
      }
      if (cur && (cur + " " + snt).length > max) { out.push(cur); cur = snt; } else cur = cur ? cur + " " + snt : snt;
    }
    if (cur) out.push(cur);
  }
  return out.filter((c) => /[a-z0-9]/i.test(c));
}

// --- Teaching it aloud, not just reading it ---
// A spoken lesson is a list of segments: {text, key, pause}. `key` marks a key
// point (said a little slower and brighter, with a pause before it) and `pause`
// is the silence after it, in milliseconds.
export const PAUSES = {sentence: 0, line: 350, list: 400, para: 750, heading: 650, key: 600, beforeKey: 300, think: 1300};

// Says symbols and short forms the way a teacher would.
export function spokenWords(text) {
  return String(text || "")
    .replace(/(\d)\s?kHz\b/g, "$1 kilohertz").replace(/(\d)\s?Hz\b/g, "$1 hertz").replace(/\bkHz\b/g, "kilohertz").replace(/\bHz\b/g, "hertz")
    .replace(/(\d)\s?dBFS\b/gi, "$1 decibels full scale").replace(/\bdBFS\b/gi, "decibels full scale")
    .replace(/(\d)\s?dB(u|V)\b/g, (m, d, u) => d + " dB " + u).replace(/(\d)\s?dB\b/g, "$1 decibels").replace(/\bdB\b/g, "decibels")
    .replace(/(\d)\s?ms\b/g, "$1 milliseconds").replace(/(\d)\s?kbps\b/gi, "$1 kilobits per second").replace(/(\d)\s?bpm\b/gi, "$1 B P M")
    .replace(/\be\.g\.,?/gi, "for example,").replace(/\bi\.e\.,?/gi, "that is,").replace(/\betc\./gi, "and so on.").replace(/\bvs\.?\s/gi, "versus ")
    .replace(/\s&\s/g, " and ").replace(/(\d)\s?%/g, "$1 percent").replace(/\s?(→|->|=>)\s?/g, ", then ").replace(/\s?[–—]\s?/g, ", ")
    .replace(/\s+\/\s+/g, " or ").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "")
    .replace(/\s{2,}/g, " ");
}

function pushText(out, text, key, pause) {
  const pieces = speechChunks(spokenWords(text));
  pieces.forEach((t, i) => out.push({text: t, key: !!key, pause: i === pieces.length - 1 ? pause : PAUSES.sentence}));
}
function addPause(out, ms) { if (out.length) out[out.length - 1].pause = Math.max(out[out.length - 1].pause || 0, ms); }

// "Read it as written", but with a teacher's rhythm: headings and **bold** points
// are stressed, and paragraphs, list items and headings get real pauses.
export function speechPlan(text) {
  const out = [];
  const lines = String(text || "").replace(/```[\s\S]*?```/g, " ").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) { addPause(out, PAUSES.para); continue; }
    if (/^\s*\[\s*pause\s*\]\s*$/i.test(raw)) { addPause(out, PAUSES.think); continue; }
    const heading = /^\s*#{1,6}\s+/.test(raw), item = /^\s*([-*•]|\d+[.)])\s+/.test(raw);
    if (heading) { addPause(out, PAUSES.beforeKey); pushText(out, speakableText(raw), true, PAUSES.heading); continue; }
    // Sentences holding **bold** words are the key points.
    const sentences = raw.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) || [raw];
    sentences.forEach((snt, j) => {
      if (!snt.trim()) return;
      const key = /(\*\*|__)\S/.test(snt);
      if (key) addPause(out, PAUSES.beforeKey);
      const last = j === sentences.length - 1;
      pushText(out, speakableText(snt), key, last ? (item ? PAUSES.list : PAUSES.line) : key ? PAUSES.key : PAUSES.sentence);
    });
  }
  return out;
}

// Turns lines of a spoken-lesson script from the AI into segments.
export function scriptSegments(lines) {
  const out = [];
  for (const raw of lines) {
    const line = raw.replace(/\r/g, "").trim();
    if (!line) { addPause(out, PAUSES.para); continue; }
    if (/^\[?\s*pause\s*\]?\.?$/i.test(line)) { addPause(out, PAUSES.think); continue; }
    const m = line.match(/^\**\s*KEY\s*[:\-]\s*\**\s*(.*)$/i);
    const body = (m ? m[1] : line).replace(/\[\s*pause\s*\]/gi, "");
    if (!speakableText(body)) continue;
    if (m) addPause(out, PAUSES.beforeKey);
    pushText(out, speakableText(body), !!m, m ? PAUSES.key : PAUSES.line);
  }
  return out;
}

// Feed it streamed text; it hands back segments for each complete line, so
// speaking can start while the AI is still writing.
export class ScriptReader {
  constructor() { this.buf = ""; }
  push(chunk) {
    this.buf += chunk;
    const parts = this.buf.split("\n");
    this.buf = parts.pop();
    return scriptSegments(parts);
  }
  end() { const rest = this.buf; this.buf = ""; return scriptSegments([rest]); }
}

// Long text is prepared in parts, so the first part can be heard sooner.
export function scriptSections(text, max) {
  max = max || 3500;
  const paras = String(text || "").split(/\n\s*\n/), out = [];
  let cur = "";
  for (const p of paras) {
    if (cur && (cur + "\n\n" + p).length > max) { out.push(cur); cur = p; } else cur = cur ? cur + "\n\n" + p : p;
    while (cur.length > max * 1.5) { out.push(cur.slice(0, max)); cur = cur.slice(max); }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function textHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + ":" + s.length;
}
// Prepared lessons are kept (the newest 25), so listening again starts at once.
export function cachedScript(store, title, text) {
  const all = store.get("spoken", {}) || {}, hit = all[textHash(title + "\n" + text)];
  return hit && Array.isArray(hit.segments) ? hit.segments : null;
}
export function cacheScript(store, title, text, segments) {
  const all = store.get("spoken", {}) || {};
  all[textHash(title + "\n" + text)] = {segments, ts: nowIso()};
  const keys = Object.keys(all).sort((a, b) => String(all[b].ts).localeCompare(String(all[a].ts)));
  for (const k of keys.slice(25)) delete all[k];
  try { store.set("spoken", all); } catch (e) { /* storage full: just don't keep it */ }
}

export function loadSpeech(store) {
  const s = store.get("speech", {}) || {};
  return {voice: s.voice || "", rate: SPEECH_PACES.some((p) => p.rate === s.rate) ? s.rate : 1, allLanguages: !!s.allLanguages,
    mode: s.mode === "read" ? "read" : "teach"};
}
export function saveSpeech(store, s) {
  store.set("speech", Object.assign(loadSpeech(store), s));
}

// ------------------------------------------------------------------ themes ---
// The colours live in themes.css; this list drives the picker in Settings.
export const THEMES = [
  {key: "system", label: "Match my computer", dark: null, accent: "#2563eb"},
  {key: "light", label: "Classic light", dark: false, accent: "#2563eb", bg: "#f6f7f9"},
  {key: "dark", label: "Classic dark", dark: true, accent: "#5b8def", bg: "#12151b"},
  {key: "studio", label: "Studio desk", dark: true, accent: "#f59e0b", bg: "#161412"},
  {key: "midnight", label: "Midnight", dark: true, accent: "#7c9cff", bg: "#0b1020"},
  {key: "neon", label: "Neon club", dark: true, accent: "#ff3df2", bg: "#0d0a14"},
  {key: "synthwave", label: "Synthwave", dark: true, accent: "#ff8a3d", bg: "#1a1033"},
  {key: "vinyl", label: "Vinyl café", dark: false, accent: "#a0522d", bg: "#f4ece1"},
  {key: "sepia", label: "Paper (easy reading)", dark: false, accent: "#8a5a2b", bg: "#f3ead8"},
  {key: "forest", label: "Forest", dark: false, accent: "#2f7d4f", bg: "#eef3ee"},
  {key: "ocean", label: "Ocean", dark: false, accent: "#0e7490", bg: "#eaf4f8"},
  {key: "sunset", label: "Sunset", dark: false, accent: "#e4572e", bg: "#fff4ec"},
  {key: "lavender", label: "Lavender", dark: false, accent: "#7c3aed", bg: "#f5f2fb"},
  {key: "rose", label: "Rose", dark: false, accent: "#db2777", bg: "#fdf2f5"},
  {key: "mint", label: "Mint", dark: false, accent: "#0f9f74", bg: "#effaf6"},
  {key: "slate", label: "Slate", dark: true, accent: "#38bdf8", bg: "#1e2328"},
  {key: "contrast", label: "High contrast", dark: true, accent: "#ffff00", bg: "#000000"},
];
export const TEXT_SIZES = [{key: "small", label: "Small"}, {key: "normal", label: "Normal"}, {key: "large", label: "Large"}, {key: "xlarge", label: "Extra large"}];
export function loadTheme(store) {
  const t = store.get("theme", {}) || {};
  return {name: THEMES.some((x) => x.key === t.name) ? t.name : "system", size: TEXT_SIZES.some((x) => x.key === t.size) ? t.size : "normal"};
}
export function saveTheme(store, t) {
  const next = Object.assign(loadTheme(store), t);
  store.set("theme", next);
  return loadTheme(store);
}

// ----------------------------------------------------- folder downloads ---
// A .zip with one folder per module, each holding its own notes and its own
// assignments, so the downloaded files are organised the same way as the app.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
// Minimal "stored" (uncompressed) zip writer: [{path, text} or {path, data: Uint8Array}] -> Uint8Array.
export function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const u16 = (v) => [v & 0xFF, (v >>> 8) & 0xFF];
  const u32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
  for (const f of files) {
    const name = enc.encode(f.path), data = f.data instanceof Uint8Array ? f.data : enc.encode(f.text), crc = crc32(data);
    const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
    const local = new Uint8Array([...u32(0x04034b50), ...common]);
    parts.push(local, name, data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
    offset += local.length + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const all = parts.concat(central, [end]), out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

export function safeName(s) {
  return String(s || "untitled").replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 60) || "untitled";
}

export function moduleText(m) {
  const out = ["# " + m.name, ""];
  if (m.description) out.push(m.description, "");
  out.push("## Subtopics", "", ...(m.subtopics || []).map((x) => "- " + x), "");
  if (moduleTopics(m).length) out.push("## Topics", "", ...moduleTopics(m).map((t) => "- " + t.name + (t.description ? ": " + t.description : "")), "");
  if (m.notes) out.push("## Course notes", "", m.notes, "");
  if (m.my_notes) out.push("## My notes", "", m.my_notes, "");
  out.push(...resourcesMarkdown(moduleResources(m)));
  return out.join("\n");
}

// Files for one module (or every module), laid out as folders.
export function moduleFiles(store, onlyKey) {
  const files = [], used = new Set();
  const mods = new Modules(store), asg = new Assignments(store);
  for (const m of mods.list()) {
    if (onlyKey && m.key !== onlyKey) continue;
    let folder = safeName(m.name.replace(/\s*\(.*\)\s*$/, ""));
    while (used.has(folder)) folder += " (" + m.key + ")";
    used.add(folder);
    if (isPersonal(m) && !onlyKey) folder = "My learning/" + folder;
    files.push({path: folder + "/About this module.txt", text: moduleText(m)});
    for (const a of asg.list(m.key)) files.push({path: folder + "/Assignments/" + safeName(a.title) + ".txt", text: assignmentMarkdown(a)});
    moduleTopics(m).forEach((t, i) => {
      files.push({path: folder + "/Topics/" + String(i + 1).padStart(2, "0") + " " + safeName(t.name) + ".txt", text: topicText(t)});
    });
    const names = new Set();
    for (const d of moduleClasses(m)) {
      let n = safeName(d.title);
      while (names.has(n)) n += " (2)";
      names.add(n);
      files.push({path: folder + "/Classes/" + n + ".txt", text: classText(d)});
    }
  }
  return files;
}

// ---------------------------------------------------------- backup/restore ---
// The same file format as `python main.py backup`. Your API key is never included.

export function exportBackup(store) {
  const out = {app: "learning-engine", version: 1, exported_at: nowIso(), questions: {}, progress: {}, assignments: {}};
  for (const k of store.keys("questions:")) out.questions[k] = store.get("questions:" + k, []);
  for (const k of store.keys("progress:")) out.progress[k] = store.get("progress:" + k, {});
  out.assignments = store.get("assignments", {}) || {};
  out.modules = new Modules(store).all();
  return out;
}

const SAFE_KEY = /^[a-z0-9-]{1,80}$/;

// Merges a backup into this browser. Questions are merged by id; for progress,
// whichever copy has more answers wins; assignments are added or replaced.
export function importBackup(store, data) {
  if (!data || data.app !== "learning-engine" || typeof data.questions !== "object")
    throw new Error("That file isn't a Learning Engine backup.");
  const counts = {topics: 0, questions: 0, assignments: 0};
  for (const [k, qs] of Object.entries(data.questions || {})) {
    if (!SAFE_KEY.test(k) || !Array.isArray(qs)) continue;
    const bank = new QuestionBank(store, k), have = new Set(bank.questions.map((q) => q.id));
    for (const q of qs) {
      if (!q || typeof q !== "object" || !q.id || have.has(q.id)) continue;
      try { validateQuestion(q); } catch (e) { continue; }
      bank.questions.push(q); have.add(q.id); counts.questions++;
    }
    bank.save();
  }
  for (const [k, p] of Object.entries(data.progress || {})) {
    if (!SAFE_KEY.test(k) || !p || typeof p !== "object" || !Array.isArray(p.history)) continue;
    const mine = new Progress(store, k);
    if (p.history.length >= mine.data.history.length) {
      store.set("progress:" + k, Object.assign(blankProgress(), p));
      counts.topics++;
    }
  }
  const all = store.get("assignments", {}) || {};
  for (const [id, a] of Object.entries(data.assignments || {})) {
    if (!SAFE_KEY.test(id) || !a || typeof a !== "object" || a.id !== id || !a.title || !a.brief_text) continue;
    if (a.resources !== undefined) { const res = validResources(a.resources); if (res) a.resources = res; else delete a.resources; }
    all[id] = a; counts.assignments++;
  }
  store.set("assignments", all);
  // Modules: add or update the ones in the file; make sure every imported bank has a module.
  const mods = new Modules(store), have = mods.all();
  counts.modules = 0;
  for (const [k, m] of Object.entries(data.modules || {})) {
    if (!SAFE_KEY.test(k) || k.startsWith(ASSIGNMENT_PREFIX) || !m || typeof m !== "object" || !String(m.name || "").trim()) continue;
    have[k] = {key: k, name: String(m.name).trim().slice(0, 120), description: String(m.description || "").slice(0, 500),
      notes: String(m.notes || ""), my_notes: String(m.my_notes || ""), subtopics: cleanSubtopics(m.subtopics || []),
      classes: (Array.isArray(m.classes) ? m.classes : []).map(validClass).filter(Boolean), topics: m.topics !== undefined ? validTopics(m.topics) : moduleTopics(have[k]), created_at: m.created_at || nowIso()};
    if (m.section === PERSONAL_SECTION) have[k].section = PERSONAL_SECTION;
    const res = validResources(m.resources);
    if (res) have[k].resources = res;
    counts.modules++;
  }
  // Banks, and assignment folders from the terminal version, that have no module yet get one.
  const asgModules = Object.values(data.assignments || {}).map((a) => (a && typeof a.module === "string" ? a.module : "")).filter(Boolean);
  for (const k of Object.keys(data.questions || {}).concat(Object.keys(data.progress || {}), asgModules)) {
    if (SAFE_KEY.test(k) && !k.startsWith(ASSIGNMENT_PREFIX) && !have[k])
      have[k] = {key: k, name: k === GENERAL_MODULE ? "General" : TOPICS[k] ? TOPICS[k].name : k.replace(/-/g, " "), description: "", notes: "", my_notes: "",
        subtopics: TOPICS[k] ? TOPICS[k].subtopics.slice() : ["general"], created_at: nowIso()};
  }
  store.set("modules", have);
  store.set("meta", Object.assign(store.get("meta", {}) || {}, {last_import: nowIso()}));
  return counts;
}

export function hasAnyWork(store) {
  // (modules alone don't count: everyone starts with some)
  return store.keys("progress:").length > 0 || store.keys("questions:").length > 0 || new Assignments(store).list().length > 0;
}
