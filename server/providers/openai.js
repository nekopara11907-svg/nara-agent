"use strict";
/* Provider OpenAI-compatible: dipakai openai, xai, ollama, dan provider custom apa pun yang punya /chat/completions. */

const AUTH_HEADER = "Authorization";
const AUTH_SCHEME = "Bearer";

function authHeaders(key) {
  const headers = { "Content-Type": "application/json" };
  if (key) headers[AUTH_HEADER] = [AUTH_SCHEME, key].join(" ");
  return headers;
}

function baseUrlFor(p, providerId) {
  let base = String(p.baseUrl || "").replace(/\/+$/, "");
  if (!base) base = "https://api.openai.com/v1";
  if (providerId === "ollama" && !/\/v\d+$/.test(base)) base += "/v1";
  return base;
}

async function chat({ provider, providerId, model, messages, tools, temperature, maxTokens, apiKey }) {
  const p = provider;
  const url = baseUrlFor(p, providerId) + "/chat/completions";
  const body = {
    model,
    messages: messages.map(toWire),
    temperature: temperature ?? 0.7,
    max_tokens: maxTokens || 4096,
  };
  if (tools && tools.length) {
    body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
    body.tool_choice = "auto";
  }
  const res = await fetch(url, { method: "POST", headers: authHeaders(apiKey || p.apiKey), body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  const choice = data.choices && data.choices[0];
  if (!choice) throw new Error("Respons tanpa choices: " + text.slice(0, 200));
  const msg = choice.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc) => ({
    id: tc.id,
    name: tc.function.name,
    args: safeJson(tc.function.arguments),
  }));
  return { content: msg.content || "", toolCalls, usage: data.usage || null };
}

function toWire(m) {
  if (m.role === "tool") return { role: "tool", tool_call_id: m.callId, content: String(m.content) };
  const out = { role: m.role, content: m.content || "" };
  if (m.toolCalls && m.toolCalls.length) {
    out.tool_calls = m.toolCalls.map((tc) => ({
      id: tc.id,
      type: "function",
      function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
    }));
    if (!out.content) out.content = null;
  }
  return out;
}

function safeJson(s) {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}

async function listModels({ provider, providerId, apiKey }) {
  const url = baseUrlFor(provider, providerId) + "/models";
  const res = await fetch(url, { headers: authHeaders(apiKey || provider.apiKey), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.data || []).map((m) => m.id).slice(0, 100);
}

module.exports = { chat, listModels };
