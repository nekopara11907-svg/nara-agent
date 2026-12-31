"use strict";
/* Agent loop: system prompt (memory + skills) -> provider chat -> eksekusi tool -> berulang sampai final.
   Menghasilkan events melalui emit(name, data); approval tool lewat ctx.requestApproval. */
const config = require("./config");
const store = require("./store");
const skills = require("./skills");
const tools = require("./tools");
const providers = require("./providers");
const memory = require("./tools/memory");

const DEFAULT_SYSTEM = [
  "Kamu adalah Nara, AI agent personal yang berjalan di perangkat pengguna (Android/PWA).",
  "Gunakan tool untuk bekerja langsung, jangan cuma menjelaskan. Setelah tool selesai, rangkum hasil dengan singkat dalam bahasa pengguna.",
  "Selalu hormati keputusan approval: jika pengguna menolak, jangan ulangi aksi yang sama.",
  "Workspace file ada di folder kerja; memori jangka panjang otomatis disertakan. Simpan preferensi penting dengan memory_append.",
].join("\n");

const HISTORY_LIMIT = 40;

function buildSystem(cfg) {
  const parts = [cfg.systemPrompt && cfg.systemPrompt.trim() ? cfg.systemPrompt.trim() : DEFAULT_SYSTEM];
  const cat = skills.catalogPrompt();
  if (cat) parts.push(cat);
  const mem = memory.read().trim();
  if (mem) parts.push("## Memori jangka panjang (memory.md)\n" + mem.slice(0, 12000));
  parts.push(`Hari ini: ${new Date().toISOString().slice(0, 10)} (${Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(new Date())}).`);
  return parts.join("\n\n");
}

function getSession(id) {
  if (!id) return null;
  return store.getItem("sessions", id);
}

function createSession(title) {
  const s = {
    id: store.uid("sess"),
    title: (title || "Chat").slice(0, 60),
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  store.putItem("sessions", s.id, s);
  return s;
}

function saveSession(s) {
  s.updatedAt = Date.now();
  store.putItem("sessions", s.id, s);
}

function trimHistory(messages) {
  if (messages.length <= HISTORY_LIMIT) return messages;
  const cut = messages.slice(-HISTORY_LIMIT);
  // hindari memulai dari pesan tool yatim (hasilnya tidak punya call pendamping)
  while (cut.length && cut[0].role === "tool") cut.shift();
  return cut;
}

/**
 * Jalankan satu giliran percakapan.
 * @param {object} opts { sessionId, text, emit, requestApproval, shouldStop }
 * @returns {Promise<{sessionId, text, iterations, usage}>} teks final asisten
 */
async function runTurn(opts) {
  const cfg = config.getConfig();
  const emit = opts.emit || (() => {});
  const requestApproval = opts.requestApproval || (async () => ({ allowed: false, reason: "approval tidak tersedia" }));

  let session = getSession(opts.sessionId);
  if (!session) session = createSession(opts.text);
  if (!Array.isArray(session.messages)) session.messages = [];

  const userMsg = { role: "user", content: String(opts.text || "").trim(), at: Date.now() };
  if (!userMsg.content) throw new Error("Pesan kosong");
  session.messages.push(userMsg);
  emit("user", { content: userMsg.content });

  const system = buildSystem(cfg);
  const toolList = tools.toolSchemas(cfg);
  let iterations = 0;
  let finalText = "";
  let completed = false;
  let usage = null;

  while (iterations < (cfg.maxIterations || 10)) {
    iterations++;
    if (opts.shouldStop && opts.shouldStop()) break;
    emit("status", { phase: "thinking", iteration: iterations, provider: cfg.activeProvider, model: cfg.activeModel });
    let res;
    try {
      res = await providers.chat(cfg, {
        messages: trimHistory(session.messages),
        tools: toolList,
        system,
      });
    } catch (e) {
      finalText = `⚠ Error provider (${cfg.activeProvider}): ${e.message}`;
      session.messages.push({ role: "assistant", content: finalText, at: Date.now() });
      emit("message", { content: finalText, error: true });
      completed = true;
      break;
    }
    usage = res.usage || usage;

    const assistantMsg = { role: "assistant", content: res.content || "", toolCalls: res.toolCalls || [], at: Date.now() };
    session.messages.push(assistantMsg);
    if (res.content) emit("message", { content: res.content });

    if (!assistantMsg.toolCalls.length) {
      finalText = res.content || "";
      completed = true;
      break;
    }

    for (const tc of assistantMsg.toolCalls) {
      if (opts.shouldStop && opts.shouldStop()) break;
      emit("tool_call", { id: tc.id, name: tc.name, args: tc.args });
      const ctx = { cfg, requestApproval: (req) => requestApproval({ ...req, tool: tc.name }), emit };
      const result = await tools.execute(tc.name, tc.args, ctx);
      session.messages.push({ role: "tool", callId: tc.id, toolName: tc.name, content: String(result), at: Date.now() });
      emit("tool_result", { id: tc.id, name: tc.name, result: String(result).slice(0, 4000) });
    }
  }

  if (!completed && !finalText) {
    finalText = "⚠ Batas iterasi tercapai tanpa jawaban final. Persempit tugas atau naikkan maxIterations di Settings.";
    session.messages.push({ role: "assistant", content: finalText, at: Date.now() });
    emit("message", { content: finalText, error: true });
  }

  saveSession(session);
  emit("done", { sessionId: session.id, iterations, usage });
  return { sessionId: session.id, text: finalText, iterations };
}

module.exports = { runTurn, getSession, createSession, saveSession, buildSystem, DEFAULT_SYSTEM };
