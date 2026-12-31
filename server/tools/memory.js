"use strict";
/* Memory tool: catatan jangka panjang di workspace/memory.md, otomatis dimasukkan ke system prompt. */
const fs = require("fs");
const { MEMORY_FILE } = require("../config");
const { ensureWorkspace } = require("./files");

const MAX_BYTES = 16 * 1024;

const definitions = [
  {
    name: "memory_read",
    description: "Baca seluruh isi memori jangka panjang (memory.md).",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "memory_append",
    description:
      "Tambahkan catatan singkat ke memori jangka panjang (satu baris/bullet). Pakai untuk preferensi pengguna, fakta penting, keputusan. Isi memori selalu terlihat di percakapan berikutnya.",
    parameters: {
      type: "object",
      properties: { note: { type: "string", description: "Catatan yang ditambahkan" } },
      required: ["note"],
    },
  },
  {
    name: "memory_write",
    description: "Tulis ulang seluruh isi memori (untuk merapikan/mengompres). Hati-hati: menimpa semuanya.",
    parameters: {
      type: "object",
      properties: { content: { type: "string", description: "Isi memori.md baru" } },
      required: ["content"],
    },
  },
];

function read() {
  try {
    return fs.readFileSync(MEMORY_FILE, "utf8");
  } catch {
    return "";
  }
}

const handlers = {
  memory_read() {
    const t = read();
    return t.trim() ? t : "(memori kosong)";
  },
  memory_append({ note }) {
    ensureWorkspace();
    if (!note || !String(note).trim()) return "Error: note kosong";
    const cur = read();
    const line = "- " + String(note).trim().replace(/\n+/g, " ") + `  (${new Date().toISOString().slice(0, 10)})`;
    const next = (cur ? cur.replace(/\n*$/, "") + "\n" : "# Memori\n\n") + line + "\n";
    if (Buffer.byteLength(next) > MAX_BYTES) return "Error: memori penuh, ringkas dulu dengan memory_write";
    fs.writeFileSync(MEMORY_FILE, next);
    return `OK: memori += ${line}`;
  },
  memory_write({ content }) {
    ensureWorkspace();
    if (Buffer.byteLength(String(content)) > MAX_BYTES) return "Error: terlalu besar (maks 16KB)";
    fs.writeFileSync(MEMORY_FILE, String(content));
    return "OK: memori ditulis ulang";
  },
};

module.exports = { definitions, handlers, read };
