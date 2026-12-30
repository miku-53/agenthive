// 任务档案存储：优先 node:sqlite（Node 内置，零第三方依赖；WAL 并发 + 崩溃恢复），
// 老 Node 自动降级 JSON 文件原子写。两种驱动同一套 API：
// createMission / getMission / persist / listMissions / deleteMission
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

let driver = null;
let db = null;
let missions = new Map(); // json 模式内存缓存
let inited = false;

const DB_FIELDS = ['plan', 'messages', 'notes', 'spans', 'artifacts', 'review', 'agents'];

function dbPath() {
  return String(config.tasksFile).replace(/\.json$/i, '') + '.db';
}

function ensure() {
  if (inited) return;
  inited = true;
  try {
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(dbPath()), { recursive: true });
    db = new DatabaseSync(dbPath());
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec(`CREATE TABLE IF NOT EXISTS missions (
      id TEXT PRIMARY KEY,
      goal TEXT NOT NULL,
      title TEXT, mode TEXT, status TEXT,
      createdAt INTEGER, updatedAt INTEGER, durationMs INTEGER,
      artifact TEXT, appliedLessons INTEGER,
      plan TEXT, messages TEXT, notes TEXT, spans TEXT, artifacts TEXT,
      review TEXT, report TEXT, agents TEXT
    );`);
    // 崩溃残留：上次进程消失时仍在 running 的任务标为 interrupted
    db.exec("UPDATE missions SET status = 'interrupted' WHERE status = 'running';");
    driver = 'sqlite';
    migrateFromJson();
    console.log('[storage] 驱动: sqlite（node:sqlite 内置，WAL 并发）');
  } catch (err) {
    driver = 'json';
    loadJson();
    console.log('[storage] 驱动: json 文件（node:sqlite 不可用：' + err.message + '）');
  }
}

// 首次切 sqlite 时把旧 JSON 档案导入（只导一次，DB 为空才导）
function migrateFromJson() {
  try {
    const cnt = db.prepare('SELECT COUNT(*) AS n FROM missions').get().n;
    if (cnt > 0 || !fs.existsSync(config.tasksFile)) return;
    const arr = JSON.parse(fs.readFileSync(config.tasksFile, 'utf8'));
    const stmt = db.prepare(`INSERT OR REPLACE INTO missions (
      id, goal, title, mode, status, createdAt, updatedAt, durationMs,
      artifact, appliedLessons, plan, messages, notes, spans, artifacts,
      review, report, agents) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let n = 0;
    for (const m of arr) {
      if (m.status === 'running') m.status = 'interrupted';
      stmt.run(
        m.id, String(m.goal || ''), m.title || '', m.mode || 'offline', m.status || 'done',
        m.createdAt || Date.now(), m.updatedAt || m.createdAt || Date.now(), m.durationMs || 0,
        m.artifact || null, m.appliedLessons || 0,
        JSON.stringify(m.plan || []), JSON.stringify(m.messages || []), JSON.stringify(m.notes || []),
        JSON.stringify(m.spans || []), JSON.stringify(m.artifacts || []),
        m.review ? JSON.stringify(m.review) : null, m.report || '', JSON.stringify(m.agents || {})
      );
      n++;
    }
    if (n) console.log('[storage] 已从 JSON 迁移 ' + n + ' 条历史任务到 sqlite');
  } catch (err) {
    console.error('[storage] JSON 迁移失败（不影响新数据）：', err.message);
  }
}

function loadJson() {
  try {
    if (fs.existsSync(config.tasksFile)) {
      const arr = JSON.parse(fs.readFileSync(config.tasksFile, 'utf8'));
      for (const m of arr) {
        if (m.status === 'running') m.status = 'interrupted';
        m.gateResolver = null;
        missions.set(m.id, m);
      }
    }
  } catch (err) {
    console.error('[storage] 任务档案读取失败，使用空数据继续：', err.message);
  }
}

function saveJson() {
  fs.mkdirSync(path.dirname(config.tasksFile), { recursive: true });
  const tmp = config.tasksFile + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify([...missions.values()], null, 2));
  fs.renameSync(tmp, config.tasksFile);
}

function rowToMission(row) {
  const parse = (k) => {
    try { return row[k] ? JSON.parse(row[k]) : null; } catch (e) { return null; }
  };
  return {
    id: row.id,
    goal: row.goal,
    title: row.title,
    mode: row.mode,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    durationMs: row.durationMs,
    plan: parse('plan') || [],
    artifact: row.artifact || null,
    agents: parse('agents') || {},
    messages: parse('messages') || [],
    notes: parse('notes') || [],
    artifacts: parse('artifacts') || [],
    spans: parse('spans') || [],
    review: parse('review'),
    report: row.report || '',
    appliedLessons: row.appliedLessons || 0
  };
}

function newId() {
  return 'm' + crypto.randomBytes(6).toString('hex');
}

function createMission(goal) {
  ensure();
  const m = {
    id: newId(),
    goal: String(goal),
    title: String(goal).slice(0, 24),
    mode: 'offline',
    status: 'running',
    createdAt: Date.now(),
    durationMs: 0,
    plan: [],
    artifact: null,
    agents: {},
    messages: [],
    notes: [],
    artifacts: [],
    spans: [],
    review: null,
    report: '',
    appliedLessons: 0
  };
  persist(m);
  return m;
}

function getMission(id) {
  ensure();
  if (driver === 'sqlite') {
    const row = db.prepare('SELECT * FROM missions WHERE id = ?').get(id);
    return row ? rowToMission(row) : null;
  }
  return missions.get(id) || null;
}

function persist(m) {
  ensure();
  m.updatedAt = Date.now();
  if (driver === 'sqlite') {
    db.prepare(`INSERT OR REPLACE INTO missions (
      id, goal, title, mode, status, createdAt, updatedAt, durationMs,
      artifact, appliedLessons, plan, messages, notes, spans, artifacts,
      review, report, agents) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      m.id, String(m.goal || ''), m.title || '', m.mode || 'offline', m.status || 'running',
      m.createdAt || Date.now(), m.updatedAt, m.durationMs || 0,
      m.artifact || null, m.appliedLessons || 0,
      JSON.stringify(m.plan || []), JSON.stringify(m.messages || []), JSON.stringify(m.notes || []),
      JSON.stringify(m.spans || []), JSON.stringify(m.artifacts || []),
      m.review ? JSON.stringify(m.review) : null, m.report || '', JSON.stringify(m.agents || {})
    );
    return m;
  }
  missions.set(m.id, m);
  saveJson();
  return m;
}

function listMissions() {
  ensure();
  if (driver === 'sqlite') {
    return db.prepare('SELECT id, title, goal, mode, status, createdAt, durationMs, review, appliedLessons FROM missions ORDER BY createdAt DESC').all()
      .map((row) => {
        let review = null;
        try { review = row.review ? JSON.parse(row.review) : null; } catch (e) { review = null; }
        return {
          id: row.id, title: row.title, goal: row.goal, mode: row.mode, status: row.status,
          createdAt: row.createdAt, durationMs: row.durationMs,
          score: review ? review.score : null, appliedLessons: row.appliedLessons || 0
        };
      });
  }
  return [...missions.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(({ id, title, goal, mode, status, createdAt, durationMs, review, appliedLessons }) =>
      ({ id, title, goal, mode, status, createdAt, durationMs, score: review ? review.score : null, appliedLessons: appliedLessons || 0 }));
}

function deleteMission(id) {
  ensure();
  if (driver === 'sqlite') {
    return db.prepare('DELETE FROM missions WHERE id = ?').run(id).changes > 0;
  }
  const ok = missions.delete(id);
  if (ok) saveJson();
  return ok;
}

function getDriver() {
  ensure();
  return driver;
}

// HITL gate 等待器注册表：运行时函数不能进 DB（sqlite 模式每次反序列化新对象），
// 故单独存内存 Map，按 missionId 取用
const gateWaiters = new Map();

function setGateResolver(id, fn) { gateWaiters.set(id, fn); }
function takeGateResolver(id) {
  const fn = gateWaiters.get(id);
  if (fn) gateWaiters.delete(id);
  return fn;
}

module.exports = {
  createMission, getMission, persist, listMissions, deleteMission, getDriver,
  setGateResolver, takeGateResolver
};
