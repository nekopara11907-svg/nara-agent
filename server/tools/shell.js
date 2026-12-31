"use strict";
/* Shell tool: jalankan perintah di sandbox workspace. Approval ask/auto/off diatur di config.approval.shell. */
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { WORKSPACE_DIR } = require("../config");
const { ensureWorkspace } = require("./files");

/* Android/Termux tidak menyediakan /bin/sh — pakai shell yang benar-benar ada. */
const SHELL_CANDIDATES = [process.env.SH, process.env.SHELL, "/bin/sh", "/system/bin/sh", "/data/data/com.termux/files/usr/bin/sh"];
const SH = SHELL_CANDIDATES.find((c) => c && fs.existsSync(c)) || "/bin/sh";

const DENY_PATTERNS = [
  /\brm\s+(-[a-z]*[rf][a-z]*\s+)*\/(\s|$)/i, // rm -rf /
  /\bmkfs\b/i,
  /\bdd\s+if=.*\bof=\/dev\/(sd|disk|nvme)/i,
  /:\(\)\s*\{\s*:\|:&\s*\}\s*;/, // fork bomb
  /\bshutdown\b|\breboot\b|\bpoweroff\b/i,
];

function truncate(s, max = 8000) {
  s = String(s);
  return s.length > max ? s.slice(0, max) + `\n…[output dipotong, total ${s.length} karakter]` : s;
}

const definitions = [
  {
    name: "shell_exec",
    description:
      "Jalankan perintah shell (sh -c) di folder workspace.-return stdout+stderr+exit code. Cocok untuk node/python/git/ls dll. Perintah berbahaya bisa minta persetujuan pengguna.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Perintah shell lengkap" },
        cwd: { type: "string", description: "Sub-direktori kerja relatif terhadap workspace (default: workspace)" },
        timeout_sec: { type: "integer", description: "Batas waktu detik (default 60, maks 600)" },
      },
      required: ["command"],
    },
  },
];

function exec(command, cwd, timeoutSec) {
  ensureWorkspace();
  let cwdAbs = path.resolve(WORKSPACE_DIR, cwd || ".");
  const root = path.resolve(WORKSPACE_DIR);
  if (!cwdAbs.startsWith(root)) cwdAbs = root;
  const ms = Math.min(Math.max(timeoutSec || 60, 1), 600) * 1000;
  return new Promise((resolve) => {
    const child = spawn(SH, ["-c", command], { cwd: cwdAbs, env: { ...process.env, NARA_SHELL: "1" } });
    let out = "";
    let err = "";
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill("SIGKILL");
    }, ms);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve(`Error spawn: ${e.message}`);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const parts = [];
      if (killed) parts.push(`[dihentikan: timeout ${ms / 1000}s]`);
      parts.push(`[exit ${code}]`);
      if (out.trim()) parts.push("stdout:\n" + truncate(out));
      if (err.trim()) parts.push("stderr:\n" + truncate(err, 3000));
      resolve(truncate(parts.join("\n")));
    });
  });
}

const handlers = {
  async shell_exec(args, ctx) {
    const command = String(args.command || "").trim();
    if (!command) return "Error: perintah kosong";
    const mode = ctx.cfg.approval.shell;
    if (mode === "off") return "Error: shell dinonaktifkan (Setelan ▸ approval.shell = off).";
    const dangerous = DENY_PATTERNS.some((re) => re.test(command));
    if (mode !== "auto" || dangerous) {
      const decision = await ctx.requestApproval({
        kind: "shell",
        title: "Jalankan perintah shell?",
        detail: (dangerous ? "⚠ perintah terdeteksi berpotensi berbahaya\n" : "") + "$ " + command,
      });
      if (!decision.allowed) return `Ditolak pengguna: ${decision.reason || "tidak diizinkan"}`;
    }
    return exec(command, args.cwd, args.timeout_sec);
  },
};

module.exports = { definitions, handlers };
