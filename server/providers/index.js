"use strict";
/* Dispatcher provider: pilih implementasi client sesuai id/tipe provider di config. */
const openai = require("./openai");
const anthropic = require("./anthropic");
const gemini = require("./gemini");
const mock = require("./mock");

function clientFor(providerId, provider) {
  if (providerId === "mock" || provider.mock) return mock;
  if (providerId === "anthropic" || provider.kind === "anthropic") return anthropic;
  if (providerId === "gemini" || provider.kind === "gemini") return gemini;
  return openai; // openai, xai, ollama, custom OpenAI-compatible
}

function resolve(cfg) {
  const providerId = cfg.activeProvider;
  const provider = (cfg.providers || {})[providerId];
  if (!provider) throw new Error(`Provider tidak ada: ${providerId}`);
  if (!provider.enabled) throw new Error(`Provider "${providerId}" belum diaktifkan. Buka Settings.`);
  return { providerId, provider, client: clientFor(providerId, provider) };
}

async function chat(cfg, opts) {
  const { providerId, provider, client } = resolve(cfg);
  return client.chat({
    provider,
    providerId,
    model: opts.model || cfg.activeModel || (provider.models && provider.models[0]) || "default",
    messages: opts.messages,
    tools: opts.tools,
    system: opts.system,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
  });
}

async function listModels(providerId, apiKey) {
  const cfg = require("../config").getConfig();
  const provider = (cfg.providers || {})[providerId];
  if (!provider) throw new Error(`Provider tidak ada: ${providerId}`);
  const client = clientFor(providerId, provider);
  return client.listModels({ provider, providerId, apiKey });
}

module.exports = { chat, listModels, clientFor, resolve };
