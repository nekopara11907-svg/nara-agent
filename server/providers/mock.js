"use strict";
/* Provider mock: agent offline untuk demo & uji end-to-end tanpa API key.
   Mengenali pola perintah sederhana dan memanggil tool dengan benar. */

function lastUser(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return String(messages[i].content || "");
  return "";
}

/* hanya tool result pada giliran ini (sesudah pesan user terakhir) yang dihitung */
function toolResultsThisTurn(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return messages.slice(i + 1).filter((m) => m.role === "tool").length;
  return messages.filter((m) => m.role === "tool").length;
}

function hasTool(tools, name) {
  return (tools || []).some((t) => t.name === name);
}

async function chat({ messages, tools }) {
  const priorCalls = toolResultsThisTurn(messages);
  if (priorCalls > 0) {
    // Sudah ada hasil tool di giliran ini: rangkum.
    const toolMsgs = messages.filter((m) => m.role === "tool").map((m) => String(m.content).slice(0, 400));
    const last = toolMsgs[toolMsgs.length - 1] || "(tanpa hasil)";
    return {
      content: `[mock] Tugas selesai. Hasil tool terakhir:\n\n${last}\n\n(Provider mock mensimulasikan loop tool-calling. Ganti ke provider asli di Settings untuk AI sungguhan.)`,
      toolCalls: [],
    };
  }
  const text = lastUser(messages);
  const lower = text.toLowerCase();
  const q = (re) => {
    const m = re.exec(text);
    return m ? m[1].trim() : null;
  };

  let call = null;
  if (/(^|\n)\s*(\/tool|\/test)\s+(\S+)\s*(.*)$/i.test(text)) {
    const m = /(^|\n)\s*(?:\/tool|\/test)\s+(\S+)\s*([\s\S]*)$/.exec(text);
    const name = m[2];
    let args = {};
    try {
      args = m[3] ? JSON.parse(m[3]) : {};
    } catch {
      args = name === "shell_exec" ? { command: m[3] } : name.startsWith("fs_") || name.startsWith("web_") ? { path: m[3], url: m[3], query: m[3], note: m[3] } : {};
    }
    call = { name, args };
  } else if (hasTool(tools, "fs_write") && q(/(?:buat|tulis|simpan)(?:\s+(?:file|catatan))?(?:\s+(?:ke|di))?\s+([^\s]+[^\n]*?\.(?:md|txt|json|js|py|html|csv))/i)) {
    const file = q(/([^\s（(]+?\.(?:md|txt|json|js|py|html|csv))/i) || "catatan.md";
    const body = text.replace(/^[\s\S]*?\.(?:md|txt|json|js|py|html|csv)/i, "").trim();
    call = { name: "fs_write", args: { path: file, content: body || `Dibuat oleh mock pada ${new Date().toISOString()}` } };
  } else if (hasTool(tools, "fs_list") && /(isi|daftar|lihat)\s+(file|workspace|direktori)/i.test(lower)) {
    call = { name: "fs_list", args: { path: q(/(?:di|dalam)\s+([^\s]+(?:\/[^\s]*)?)/i) || "." } };
  } else if (hasTool(tools, "fs_read") && q(/baca\s+file\s+([^\s]+)/i)) {
    call = { name: "fs_read", args: { path: q(/baca\s+file\s+([^\s]+)/i) } };
  } else if (hasTool(tools, "shell_exec") && q(/(?:jalankan|execute|coba)\s+(?:perintah\s+)?["']([^"']+)["']/i)) {
    call = { name: "shell_exec", args: { command: q(/(?:jalankan|execute|coba)\s+(?:perintah\s+)?["']([^"']+)["']/i) } };
  } else if (hasTool(tools, "web_search") && /(cari|search|googling)/i.test(lower)) {
    call = { name: "web_search", args: { query: text.replace(/.*?(cari|search)\s+/i, "").slice(0, 120) || "berita AI terbaru" } };
  } else if (hasTool(tools, "web_fetch") && q(/\b(https?:\/\/\S+)/i)) {
    call = { name: "web_fetch", args: { url: q(/\b(https?:\/\/\S+)/i) } };
  } else if (hasTool(tools, "memory_append") && /(ingat|remember)[:\s]/i.test(lower)) {
    call = { name: "memory_append", args: { note: text.replace(/^(tolong\s+)?(ingat|remember)[:\s]+/i, "").slice(0, 300) } };
  } else if (hasTool(tools, "memory_read") && /(apa yang kamu ingat|isi memori|read memory)/i.test(lower)) {
    call = { name: "memory_read", args: {} };
  }

  if (call && hasTool(tools, call.name)) {
    return {
      content: `[mock] Memanggil ${call.name}…`,
      toolCalls: [{ id: "mock-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: call.name, args: call.args }],
    };
  }
  return {
    content:
      `Halo! Ini balasan dari **provider mock** (mode offline, tanpa API key).\n\n` +
      `Saya bisa mensimulasikan loop tool-calling. Coba:\n` +
      `- "buat file catatan.md isi …"\n- "isi file workspace"\n- "cari berita AI"\n- "ingat: suka kopi"\n- "/tool shell_exec {\"command\":\"ls -la\"}"\n\n` +
      `Untuk AI sungguhan, aktifkan provider (OpenAI/Anthropic/Gemini/xAI/Ollama) di tab **Settings** lalu pilih modelnya.`,
    toolCalls: [],
  };
}

async function listModels() {
  return ["nara-mock"];
}

module.exports = { chat, listModels };
