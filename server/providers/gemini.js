"use strict";
/* Provider Google Gemini generateContent API. */

const KEY_PARAM = "key";

function apiUrl(base, path, provider, apiKey) {
  const qs = new URLSearchParams({ [KEY_PARAM]: String(apiKey || provider.apiKey || "") });
  return `${base}${path}?${qs.toString()}`;
}

function toContents(messages) {
  const contents = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      contents.push({ role: "user", parts: [{ functionResponse: { name: m.toolName || "tool", response: { result: String(m.content).slice(0, 30000) } } }] });
      continue;
    }
    const parts = [];
    if (m.content) parts.push({ text: String(m.content) });
    for (const tc of m.toolCalls || []) parts.push({ functionCall: { name: tc.name, args: tc.args || {} } });
    if (parts.length) contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return contents;
}

async function chat({ provider, model, messages, tools, temperature, maxTokens, apiKey, system }) {
  const base = String(provider.baseUrl || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
  const body = {
    contents: toContents(messages),
    generationConfig: { temperature: temperature ?? 0.7, maxOutputTokens: maxTokens || 4096 },
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (tools && tools.length) {
    body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: simplifySchema(t.parameters) })) }];
  }
  const url = apiUrl(base, `/v1beta/models/${encodeURIComponent(model)}:generateContent`, provider, apiKey);
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  let content = "";
  const toolCalls = [];
  for (const cand of data.candidates || []) {
    for (const part of (cand.content && cand.content.parts) || []) {
      if (part.text) content += part.text;
      if (part.functionCall) toolCalls.push({ id: "gem-" + part.functionCall.name + Date.now().toString(36), name: part.functionCall.name, args: part.functionCall.args || {} });
    }
  }
  return { content, toolCalls, usage: data.usageMetadata || null };
}

/* Gemini tidak menerima $schema dan beberapa keyword JSON-schema lain. */
function simplifySchema(s) {
  if (!s || typeof s !== "object") return s;
  const { $schema, additionalProperties, ...rest } = s;
  if (rest.properties) rest.properties = Object.fromEntries(Object.entries(rest.properties).map(([k, v]) => [k, simplifySchema(v)]));
  if (rest.items) rest.items = simplifySchema(rest.items);
  return rest;
}

async function listModels({ provider, apiKey }) {
  const base = String(provider.baseUrl || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
  const res = await fetch(apiUrl(base, "/v1beta/models", provider, apiKey), { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.models || []).map((m) => (m.name || "").replace(/^models\//, "")).filter(Boolean).slice(0, 100);
}

module.exports = { chat, listModels };
