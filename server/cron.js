"use strict";
/* Scheduler: jobs with interval ("30m","2h","1d") or 5-field cron expressions. */
const store = require("./store");
const { uid } = store;

let timer = null;
let runner = null; // injected by server: async (job) => void
let lastCheckedMinute = -1;

function jobs() {
  return store.load("cron", { list: [] });
}
function saveJobs(col) {
  store.save("cron", col);
}

function listJobs() {
  return jobs().list;
}

function parseSchedule(schedule) {
  const s = String(schedule || "").trim();
  const m = /^(\d+)\s*(s|m|h|d)$/i.exec(s);
  if (m) return { kind: "interval", ms: Number(m[1]) * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()] };
  const parts = s.split(/\s+/);
  if (parts.length === 5) return { kind: "cron", fields: parts };
  throw new Error(`Schedule tidak valid: "${s}". Pakai durasi (15m/2h/1d) atau cron 5 field (menit jam hari-bulan minggu).`);
}

function fieldSet(spec, min, max) {
  const set = new Set();
  for (const chunk of spec.split(",")) {
    const [rangePart, stepPart] = chunk.split("/");
    const step = stepPart ? Number(stepPart) : 1;
    let lo = min;
    let hi = max;
    if (rangePart !== "*") {
      if (rangePart.includes("-")) [lo, hi] = rangePart.split("-").map(Number);
      else lo = hi = Number(rangePart);
    }
    if (Number.isNaN(lo) || Number.isNaN(hi)) throw new Error(`Cron field tidak valid: ${chunk}`);
    for (let v = lo; v <= hi; v += step) if (v >= min && v <= max) set.add(v);
  }
  return set;
}

function cronMatches(fields, date) {
  const [min, hour, dom, mon, dow] = fields.map((f, i) => fieldSet(f, 0, [59, 23, 31, 12, 6][i]));
  return min.has(date.getMinutes()) && hour.has(date.getHours()) && dom.has(date.getDate()) && mon.has(date.getMonth() + 1) && dow.has(date.getDay());
}

function nextRun(schedule, from = Date.now()) {
  const parsed = parseSchedule(schedule);
  if (parsed.kind === "interval") return from + parsed.ms;
  const d = new Date(from + 60000);
  d.setSeconds(0, 0);
  for (let i = 0; i < 60 * 24 * 400; i++) {
    if (cronMatches(parsed.fields, d)) return d.getTime();
    d.setMinutes(d.getMinutes() + 1);
  }
  return null;
}

function addJob({ name, schedule, prompt, enabled = true }) {
  parseSchedule(schedule); // validate
  const col = jobs();
  const job = {
    id: uid("job"),
    name: name || schedule,
    schedule,
    prompt,
    enabled,
    createdAt: Date.now(),
    lastRun: null,
    lastStatus: null,
    lastResult: null,
    nextRun: nextRun(schedule),
  };
  col.list.push(job);
  saveJobs(col);
  return job;
}

function updateJob(id, patch) {
  const col = jobs();
  const job = col.list.find((j) => j.id === id);
  if (!job) return null;
  if (patch.schedule) {
    parseSchedule(patch.schedule);
    job.nextRun = nextRun(patch.schedule);
  }
  Object.assign(job, patch);
  saveJobs(col);
  return job;
}

function removeJob(id) {
  const col = jobs();
  const before = col.list.length;
  col.list = col.list.filter((j) => j.id !== id);
  saveJobs(col);
  return col.list.length < before;
}

function recordRun(id, status, result) {
  const col = jobs();
  const job = col.list.find((j) => j.id === id);
  if (!job) return;
  job.lastRun = Date.now();
  job.lastStatus = status;
  job.lastResult = String(result || "").slice(0, 2000);
  job.nextRun = nextRun(job.schedule);
  saveJobs(col);
}

function tick() {
  const now = new Date();
  const minute = now.getMinutes();
  if (minute === lastCheckedMinute) return; // minute-based granularity
  lastCheckedMinute = minute;
  const due = listJobs().filter((j) => j.enabled && j.nextRun && j.nextRun <= Date.now());
  for (const job of due) {
    updateJob(job.id, { nextRun: nextRun(job.schedule, Date.now()) });
    Promise.resolve(runner?.(job))
      .then((r) => recordRun(job.id, "ok", r))
      .catch((e) => recordRun(job.id, "error", e.message));
  }
}

function start(run) {
  runner = run;
  if (timer) return;
  // first pass: recompute missed nextRuns so restarts don't fire everything at once
  const col = jobs();
  for (const j of col.list) if (j.enabled && (!j.nextRun || j.nextRun <= Date.now())) j.nextRun = nextRun(j.schedule);
  saveJobs(col);
  timer = setInterval(tick, 20000);
}

module.exports = { start, listJobs, addJob, updateJob, removeJob, nextRun, parseSchedule };
