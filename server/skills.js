"use strict";
/* Skill manager: skills/<name>/SKILL.md with front matter, enable/disable state. */
const fs = require("fs");
const path = require("path");
const { SKILLS_DIR } = require("./config");
const store = require("./store");

function state() {
  return store.load("skills_state", {});
}
function setState(name, patch) {
  const s = state();
  s[name] = { ...(s[name] || {}), ...patch };
  store.save("skills_state", s);
}

function parseFrontMatter(md) {
  const m = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(md);
  const meta = {};
  if (!m) return { meta, body: md };
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) {
      const k = line.slice(0, i).trim();
      let v = line.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      meta[k] = v;
    }
  }
  return { meta, body: md.slice(m[0].length) };
}

function slug(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function listSkills() {
  if (!fs.existsSync(SKILLS_DIR)) return [];
  const st = state();
  return fs
    .readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(SKILLS_DIR, d.name, "SKILL.md")))
    .map((d) => {
      const raw = fs.readFileSync(path.join(SKILLS_DIR, d.name, "SKILL.md"), "utf8");
      const { meta } = parseFrontMatter(raw);
      return {
        dir: d.name,
        name: meta.name || d.name,
        description: meta.description || "(tanpa deskripsi)",
        version: meta.version || "",
        enabled: st[d.name]?.enabled !== false,
        size: Buffer.byteLength(raw),
        files: fs.readdirSync(path.join(SKILLS_DIR, d.name)),
      };
    });
}

function readSkill(name) {
  const sk = listSkills().find((s) => s.name === name || s.dir === slug(name));
  if (!sk) return null;
  const file = path.join(SKILLS_DIR, sk.dir, "SKILL.md");
  const content = fs.readFileSync(file, "utf8");
  const { meta, body } = parseFrontMatter(content);
  const extras = [];
  for (const sub of ["references", "scripts"]) {
    const dir = path.join(SKILLS_DIR, sk.dir, sub);
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) extras.push(`${sub}/${f}`);
  }
  return { ...sk, meta, body, content, extras };
}

function installSkill({ name, content, url }) {
  let md = content;
  let srcName = name;
  if (!md && url) {
    throw new Error("Gunakan endpoint /api/skills/import untuk install dari URL");
  }
  if (!md || md.trim().length < 10) throw new Error("Konten SKILL.md kosong/terlalu pendek");
  const { meta } = parseFrontMatter(md);
  srcName = srcName || meta.name || "skill";
  const dirName = slug(srcName);
  if (!dirName) throw new Error("Nama skill tidak valid");
  const dir = path.join(SKILLS_DIR, dirName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), md);
  setState(dirName, { enabled: true, installedAt: Date.now() });
  return { dir: dirName, name: meta.name || dirName, description: meta.description || "" };
}

async function importSkillFromUrl(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error("URL harus http(s)");
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30000), headers: { "User-Agent": "NaraAgent/1.0" } });
  if (!res.ok) throw new Error(`Fetch gagal HTTP ${res.status}`);
  let md = await res.text();
  if (md.trim().startsWith("<")) {
    // try to extract a <pre> block, else wrap raw html as skill body
    const pre = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(md);
    if (pre) md = pre[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }
  if (!/^---/.test(md.trim())) {
    const guessed = slug(url.split("/").filter(Boolean).slice(-2, -1)[0] || "web-skill");
    md = `---\nname: ${guessed}\ndescription: Diimpor dari ${url}\n---\n\n${md}`;
  }
  return installSkill({ content: md });
}

function removeSkill(name) {
  const dirName = slug(name);
  const dir = path.join(SKILLS_DIR, dirName);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  setState(dirName, { enabled: false, removed: true });
  return true;
}

function toggleSkill(name, enabled) {
  const dirName = slug(name);
  if (!fs.existsSync(path.join(SKILLS_DIR, dirName))) return false;
  setState(dirName, { enabled: !!enabled });
  return true;
}

/* Compact catalog injected into the system prompt for active skills. */
function catalogPrompt() {
  const actives = listSkills().filter((s) => s.enabled);
  if (!actives.length) return "";
  const lines = actives.map((s) => `- ${s.name}: ${s.description}`.slice(0, 300));
  return [
    "## Skill aktif",
    "Skill = paket instruksi khusus. Bila tugas cocok dengan skill di bawah, WAJIB panggil skill_read(name) dulu, lalu ikuti instruksinya.",
    ...lines,
  ].join("\n");
}

module.exports = { listSkills, readSkill, installSkill, importSkillFromUrl, removeSkill, toggleSkill, catalogPrompt, parseFrontMatter };
