"use strict";
/* Small JSON persistence layer: atomic writes, in-process cache per file. */
const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.NARA_DATA || path.join(__dirname, "..", "data");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function fileFor(name) {
  return path.join(DATA_DIR, name + ".json");
}

function load(name, fallback) {
  try {
    const raw = fs.readFileSync(fileFor(name), "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function save(name, value) {
  ensureDir(DATA_DIR);
  const target = fileFor(name);
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, target);
}

/* Per-item collection helpers (one JSON file per collection). */
function listItems(name) {
  return load(name, {});
}
function getItem(name, id) {
  return listItems(name)[id] || null;
}
function putItem(name, id, value) {
  const col = listItems(name);
  col[id] = value;
  save(name, col);
  return value;
}
function removeItem(name, id) {
  const col = listItems(name);
  const had = id in col;
  delete col[id];
  save(name, col);
  return had;
}

function uid(prefix) {
  return (
    (prefix ? prefix + "-" : "") +
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8)
  );
}

function readText(file, fallback = "") {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return fallback;
  }
}

function writeText(file, content) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content);
}

module.exports = {
  DATA_DIR,
  ensureDir,
  load,
  save,
  listItems,
  getItem,
  putItem,
  removeItem,
  uid,
  readText,
  writeText,
};
