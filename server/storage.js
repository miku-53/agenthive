// 任务档案存储：内存 Map + JSON 文件原子落盘（升级路径：换 SQLite，接口不变）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const missions = new Map();
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(config.tasksFile)) {
      const arr = JSON.parse(fs.readFileSync(config.tasksFile, 'utf8'));
      for (const m of arr) {
        // 服务重启后仍标记为 running 的任务：执行者已消失，标为 interrupted
        if (m.status === 'running') m.status = 'interrupted';
        m.gateResolver = null;
        missions.set(m.id, m);
      }
    }
  } catch (err) {
    console.error('[storage] 任务档案读取失败，使用空数据继续：', err.message);
  }
}

function save() {
  fs.mkdirSync(path.dirname(config.tasksFile), { recursive: true });
  // 临时文件名带随机后缀：并发保存时互不覆盖
  const tmp = config.tasksFile + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify([...missions.values()], null, 2));
  fs.renameSync(tmp, config.tasksFile);
}

function newId() {
  return 'm' + crypto.randomBytes(6).toString('hex');
}

function createMission(goal) {
  load();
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
    report: ''
  };
  missions.set(m.id, m);
  save();
  return m;
}

function getMission(id) {
  load();
  return missions.get(id) || null;
}

function persist(m) {
  save();
  return m;
}

function listMissions() {
  load();
  return [...missions.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(({ id, title, goal, mode, status, createdAt, durationMs, review, appliedLessons }) =>
      ({ id, title, goal, mode, status, createdAt, durationMs, score: review ? review.score : null, appliedLessons: appliedLessons || 0 }));
}

function deleteMission(id) {
  load();
  const ok = missions.delete(id);
  if (ok) save();
  return ok;
}

module.exports = { createMission, getMission, persist, listMissions, deleteMission };
