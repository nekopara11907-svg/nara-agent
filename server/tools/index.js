"use strict";
/* Registry tools: menggabungkan definisi + handler per kategori, difilter oleh config.tools,
   dan menghasilkan schema dalam format provider (OpenAI-style function calling). */
const files = require("./files");
const shell = require("./shell");
const web = require("./web");
const memory = require("./memory");

const groups = [
  { key: "files", modules: [files] },
  { key: "shell", modules: [shell] },
  { key: "web", modules: [web] },
  { key: "memory", modules: [memory] },
];

function enabledNames(cfg) {
  const names = new Set();
  for (const g of groups) {
    if (!cfg.tools[g.key]) continue;
    for (const mod of g.modules) for (const d of mod.definitions) names.add(d.name);
  }
  return names;
}

function toolSchemas(cfg) {
  const on = enabledNames(cfg);
  const out = [];
  for (const g of groups) {
    for (const mod of g.modules) {
      for (const d of mod.definitions) {
        if (on.has(d.name)) out.push(d);
      }
    }
  }
  return out;
}

const HANDLERS = {};
for (const g of groups) for (const mod of g.modules) Object.assign(HANDLERS, mod.handlers);

async function execute(name, args, ctx) {
  const handler = HANDLERS[name];
  if (!handler) return `Error: tool tidak dikenal: ${name}`;
  if (!enabledNames(ctx.cfg).has(name)) return `Error: tool dinonaktifkan di Settings: ${name}`;
  try {
    return await handler(args || {}, ctx);
  } catch (e) {
    return `Error ${name}: ${e.message}`;
  }
}

module.exports = { toolSchemas, execute, enabledNames };
