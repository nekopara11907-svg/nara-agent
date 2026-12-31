"use strict";
/* File tools, semua path di-resolve relatif ke WORKSPACE_DIR dan dijaga agar tidak bisa keluar (path traversal). */
const fs = require("fs");
const path = require("path");
const { WORKSPACE_DIR } = require("../config");

function resolveInside(rel) {
  const root = path.resolve(WORKSPACE_DIR);
  const abs = path.resolve(root, String(rel || "."));
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error(`Path di luar workspace ditolak: ${rel}`);
  }
  return abs;
}

function ensureWorkspace() {
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
}

function truncate(s, max = 8000) {
  s = String(s);
  return s.length > max ? s.slice(0, max) + `\n…[dipotong, total ${s.length} karakter]` : s;
}

function formatBytes(n) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

const definitions = [
  {
    name: "fs_read",
    description: "Baca isi file teks di workspace. Opsional offset (baris awal) dan limit (jumlah baris).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path relatif terhadap workspace, mis. notes/todo.md" },
        offset: { type: "integer", description: "Baris awal (0-based)" },
        limit: { type: "integer", description: "Jumlah barismaksimal" },
      },
      required: ["path"],
    },
  },
  {
    name: "fs_write",
    description: "Tulis/buat file teks di workspace. Direktori induk dibuat otomatis. Menimpa isi lama.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path relatif, mis. notes/todo.md" },
        content: { type: "string", description: "Isi file lengkap" },
        append: { type: "boolean", description: "Jika true, tambahkan di akhir file, bukan menimpa" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "fs_list",
    description: "Daftar isi direktori di workspace (default: akar workspace).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Direktori relatif, mis. notes. Kosong = akar." },
      },
    },
  },
  {
    name: "fs_search",
    description: "Cari string di seluruh file teks workspace (case-insensitive). Mengembalikan maksimal 40 hasil.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Teks yang dicari" },
        glob: { type: "string", description: "Filter ekstensi sederhana, mis. .md atau .js" },
      },
      required: ["query"],
    },
  },
  {
    name: "fs_delete",
    description: "Hapus file (atau direktori berisi file) di workspace. Butuh persetujuan pengguna.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "Path relatif yang akan dihapus" } },
      required: ["path"],
    },
  },
];

const handlers = {
  fs_read({ path: rel, offset, limit }) {
    const abs = resolveInside(rel);
    if (!fs.existsSync(abs)) return `Error: file tidak ditemukan: ${rel}`;
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) return `Error: ${rel} adalah direktori, pakai fs_list.`;
    if (stat.size > 2 * 1024 * 1024) return `Error: file terlalu besar (${formatBytes(stat.size)}).`;
    const lines = fs.readFileSync(abs, "utf8").split("\n");
    const from = Math.max(0, offset || 0);
    const to = limit ? from + limit : lines.length;
    const slice = lines.slice(from, to);
    return truncate(`${rel} (${lines.length} baris, menunjukkan ${from + 1}-${from + slice.length})\n` + slice.join("\n"));
  },

  fs_write({ path: rel, content, append }) {
    ensureWorkspace();
    const abs = resolveInside(rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (append) fs.appendFileSync(abs, String(content));
    else fs.writeFileSync(abs, String(content));
    return `OK: ditulis ${append ? "(ditambah) " : ""}${rel} (${formatBytes(fs.statSync(abs).size)})`;
  },

  fs_list({ path: rel = "." }) {
    const abs = resolveInside(rel);
    if (!fs.existsSync(abs)) return `Error: tidak ditemukan: ${rel}`;
    if (!fs.statSync(abs).isDirectory()) return `Error: ${rel} bukan direktori.`;
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    const lines = entries.map((e) => {
      const full = path.join(abs, e.name);
      let size = "";
      try {
        size = e.isFile() ? "  " + formatBytes(fs.statSync(full).size) : "";
      } catch {}
      return `${e.isDirectory() ? "d" : "-"} ${e.name}${size}`;
    });
    if (!lines.length) return `(kosong) ${rel}`;
    return truncate(`${rel || "."}:\n${lines.join("\n")}`, 4000);
  },

  fs_search({ query, glob: ext }) {
    if (!query) return "Error: query kosong";
    const root = path.resolve(WORKSPACE_DIR);
    const hits = [];
    const walk = (dir, depth) => {
      if (depth > 6 || hits.length >= 40) return;
      let items = [];
      try {
        items = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const it of items) {
        if (it.name.startsWith(".") || it.name === "node_modules") continue;
        const full = path.join(dir, it.name);
        if (it.isDirectory()) walk(full, depth + 1);
        else if (ext && !it.name.endsWith(ext)) continue;
        else {
          let text = "";
          try {
            if (fs.statSync(full).size > 1024 * 1024) continue;
            text = fs.readFileSync(full, "utf8");
          } catch {
            continue;
          }
          if (!text.includes("\0")) {
            const lower = text.toLowerCase();
            const q = query.toLowerCase();
            let i = lower.indexOf(q);
            while (i !== -1 && hits.length < 40) {
              const lineNo = text.slice(0, i).split("\n").length;
              const line = text.split("\n")[lineNo - 1].trim().slice(0, 160);
              hits.push(`${path.relative(root, full)}:${lineNo}: ${line}`);
              i = lower.indexOf(q, i + q.length);
            }
          }
        }
      }
    };
    walk(root, 0);
    return hits.length ? truncate(hits.join("\n"), 6000) : `Tidak ada hasil untuk "${query}".`;
  },

  async fs_delete({ path: rel }, ctx) {
    const mode = (ctx && ctx.cfg && ctx.cfg.approval && ctx.cfg.approval.delete) || "ask";
    if (mode === "off") return "Error: penghapusan file dinonaktifkan (Setelan ▸ approval.delete = off).";
    const abs = resolveInside(rel);
    if (abs === path.resolve(WORKSPACE_DIR)) return "Error: tidak boleh menghapus akar workspace.";
    if (!fs.existsSync(abs)) return `Error: tidak ditemukan: ${rel}`;
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(abs)) {
        const cAbs = path.join(abs, child);
        if (fs.statSync(cAbs).isDirectory()) throw new Error("fs_delete hanya untuk file, bukan direktori bersarang: " + rel);
      }
    }
    if (mode === "ask" && ctx && ctx.requestApproval) {
      const decision = await ctx.requestApproval({
        kind: "delete",
        title: "Hapus dari workspace?",
        detail: `${rel} (${stat.isDirectory() ? "folder kosong" : formatBytes(stat.size)})`,
      });
      if (!decision.allowed) return `Ditolak pengguna: ${decision.reason || "tidak diizinkan"}`;
    }
    if (stat.isDirectory()) fs.rmdirSync(abs);
    else fs.unlinkSync(abs);
    return `OK: dihapus ${rel}`;
  },
};

module.exports = { definitions, handlers, resolveInside, ensureWorkspace };
