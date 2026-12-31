"use strict";
/* Provider Anthropic Messages API (claude-*). */

const KEY_HEADER = ["x", "api", "key"].join("-");
const API_VERSION = "2023-06-01";

function reqHeaders(provider, apiKey) {
  return { "Content-Type": "application/json", [KEY_HEADER]: apiKey || provider.apiKey, "anthropic-version": API_VERSION };
}

function toWire(messages) {
  const out = [];
  let prevTool = false;
  for (const m of messages) {
    if (m.role === "tool") {
      const block = { type: "tool_result", tool_use_id: m.callId, content: String(m.content).slice(0, 30000) };
      if (prevTool && out.length) out[out.length - 1].content.push(block);
      else out.push({ role: "user", content: [block] });
      prevTool = true;
      continue;
    }
    prevTool = false;
    if (m.role === "assistant") {
      const content = [];
      if (m.content) content.push({ type: "text", text: m.content });
      for (const tc of m.toolCalls || []) content.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args || {} });
      if (content.length) out.push({ role: "assistant", content });
      continue;
    }
    out.push({ role: "user", content: String(m.content || "") });
  }
  if (out.length && out[out.length - 1].role === "assistant") out.push({ role: "user", content: "(lanjutkan)" });
  if (!out.length) out.push({ role: "user", content: "hi" });
  return out;
}

async function chat({ provider, model, messages, tools, temperature, maxTokens, apiKey, system }) {
  const base = String(provider.baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
  const body = {
    model,
    max_tokens: maxTokens || 4096,
    temperature: temperature ?? 0.7,
    messages: toWire(messages),
  };
  if (system) body.system = system;
  if (tools && tools.length) {
    body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  }
  const res = await fetch(base + "/v1/messages", {
    method: "POST",
    headers: reqHeaders(provider, apiKey),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  let content = "";
  const toolCalls = [];
  for (const block of data.content || []) {
    if (block.type === "text") content += block.text;
    if (block.type === "tool_use") toolCalls.push({ id: block.id, name: block.name, args: block.input || {} });
  }
  return { content, toolCalls, usage: data.usage || null };
}

async function listModels({ provider, apiKey }) {
  const base = String(provider.baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
  const res = await fetch(base + "/v1/models", {
    headers: reqHeaders(provider, apiKey),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.data || []).map((m) => m.id).slice(0, 100);
}

module.exports = { chat, listModels };
