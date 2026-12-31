"use strict";
/* App configuration: defaults, persistence, secret masking. */
const path = require("path");
const store = require("./store");

const ROOT = path.join(__dirname, "..");
const WORKSPACE_DIR = process.env.NARA_WORKSPACE || path.join(ROOT, "workspace");
const SKILLS_DIR = process.env.NARA_SKILLS || path.join(ROOT, "skills");
const MEMORY_FILE = path.join(WORKSPACE_DIR, "memory.md");

function defaultConfig() {
  return {
    activeProvider: "mock",
    activeModel: "nara-mock",
    temperature: 0.7,
    maxTokens: 4096,
    maxIterations: 10,
    systemPrompt: "",
    apiToken: "",
    tools: {
      files: true,
      shell: true,
      web: true,
      memory: true,
      cron: true,
    },
    approval: {
      shell: "ask", // ask | auto | off
      delete: "ask", // ask | auto | off
    },
    providers: {
      openai: { enabled: false, apiKey: "", baseUrl: "https://api.openai.com/v1", models: ["gpt-4o-mini", "gpt-4.1"] },
      anthropic: { enabled: false, apiKey: "", baseUrl: "https://api.anthropic.com", models: ["claude-sonnet-4-5", "claude-haiku-4-5"] },
      gemini: { enabled: false, apiKey: "", baseUrl: "https://generativelanguage.googleapis.com", models: ["gemini-2.5-flash", "gemini-2.5-pro"] },
      xai: { enabled: false, apiKey: "", baseUrl: "https://api.x.ai/v1", models: ["grok-4", "grok-3-mini"] },
      ollama: { enabled: true, apiKey: "", baseUrl: "http://127.0.0.1:11434", models: ["qwen2.5:7b", "llama3.1"] },
      mock: { enabled: true, apiKey: "", baseUrl: "", models: ["nara-mock"] },
    },
  };
}

function normalize(cfg) {
  const def = defaultConfig();
  const out = { ...def, ...cfg };
  out.tools = { ...def.tools, ...(cfg.tools || {}) };
  out.approval = { ...def.approval, ...(cfg.approval || {}) };
  out.providers = {};
  for (const [id, d] of Object.entries(def.providers)) {
    const c = (cfg.providers || {})[id] || {};
    out.providers[id] = { ...d, ...c, models: Array.isArray(c.models) && c.models.length ? c.models : d.models };
  }
  // extra OpenAI-compatible providers the user created
  for (const [id, c] of Object.entries(cfg.providers || {})) {
    if (!(id in out.providers)) out.providers[id] = { ...defaultProviderShape(), ...c };
  }
  return out;
}

function defaultProviderShape() {
  return { enabled: false, apiKey: "", baseUrl: "https://api.openai.com/v1", models: [] };
}

let cache = null;

function getConfig() {
  if (!cache) cache = normalize(store.load("config", defaultConfig()));
  return cache;
}

function saveConfig(patch) {
  const cur = getConfig();
  const next = normalize(mergeSecrets(cur, patch));
  store.save("config", next);
  cache = next;
  return next;
}

/* Masking: null in a patch keeps the stored value; "" clears it. */
function mergeSecrets(cur, patch) {
  const out = JSON.parse(JSON.stringify(cur));
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === "providers" && v) {
      for (const [pid, pv] of Object.entries(v)) {
        const target = out.providers[pid] || (out.providers[pid] = defaultProviderShape());
        for (const [fk, fv] of Object.entries(pv)) {
          if (fk === "apiKey" && fv === null) continue;
          target[fk] = fv;
        }
      }
    } else if (k === "apiToken" && v === null) {
      continue;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function maskedConfig() {
  const cfg = getConfig();
  const out = JSON.parse(JSON.stringify(cfg));
  for (const p of Object.values(out.providers)) {
    p.hasKey = !!p.apiKey;
    p.apiKey = p.apiKey ? mask(p.apiKey) : "";
  }
  out.hasToken = !!out.apiToken;
  out.apiToken = out.apiToken ? mask(out.apiToken) : "";
  return out;
}

function mask(secret) {
  const s = String(secret);
  if (s.length <= 8) return "****";
  return s.slice(0, 4) + "…" + s.slice(-4);
}

module.exports = {
  ROOT,
  WORKSPACE_DIR,
  SKILLS_DIR,
  MEMORY_FILE,
  getConfig,
  saveConfig,
  maskedConfig,
  defaultConfig,
};
