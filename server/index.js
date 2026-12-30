// 服务入口：静态资源（web/） + JSON API + SSE 任务流/对话流。零第三方依赖。
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { Router } = require('./router');
const { openSse } = require('./sse');
const storage = require('./storage');
const rag = require('./rag');
const toolModule = require('./tools');
const registry = require('./tools/registry');
const mcp = require('./mcp');
const a2a = require('./a2a');
const { probeLocalModel } = require('./localmodel');
const { runMission, getRunningCount } = require('./brain/orchestrator');
const vector = require('./rag/vector');
const { runChat } = require('./brain/chat');
const { roster } = require('./brain/roles');

const toolCount = toolModule.setup();
const router = new Router();

// 读 git 短 sha（零依赖：直接读 .git 文件），用于状态栏展示「跑的是哪版代码」
function gitSha() {
  try {
    const head = fs.readFileSync(path.join(config.root, '.git', 'HEAD'), 'utf8').trim();
    const m = head.match(/^ref:\s+(.+)$/);
    const ref = m ? m[1] : head;
    const sha = fs.readFileSync(path.join(config.root, '.git', ref), 'utf8').trim();
    return sha.slice(0, 7);
  } catch (err) {
    return 'dev';
  }
}

function json(res, data, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function notFound(res, msg) {
  json(res, { error: msg || 'Not Found' }, 404);
}

// ---------- API ----------
router.get('/api/health', (ctx) => json(ctx.res, { ok: true, uptime: process.uptime() }));

router.get('/api/status', (ctx) => json(ctx.res, {
  mode: config.llm.enabled ? 'llm' : 'offline',
  llm: config.llm.enabled,
  model: config.llm.enabled ? config.llm.model : null,
  llmSource: config.llm.source,
  hitlGate: config.hitlGate,
  webSearch: config.webSearch.enabled,
  corpusEntries: rag.stats().entries,
  tools: toolCount,
  codeChangedAt: config.codeChangedAt,
  startedAt: config.startedAt,
  version: { sha: gitSha() }
}));

router.get('/api/tools', (ctx) => json(ctx.res, { tools: toolModule.registry.list() }));

// 工具试玩台（Try-it console）：人工直接调用任意工具，即时看结果
router.post('/api/tools/:name/invoke', async (ctx) => {
  const args = (ctx.body && ctx.body.args) || {};
  try {
    registry.validate(ctx.params.name, args);
  } catch (err) {
    return json(ctx.res, { ok: false, error: err.message, durationMs: 0 }, 400);
  }
  const res = await registry.call(ctx.params.name, args, { agent: 'playground' });
  json(ctx.res, res);
});

// Prometheus 风格指标（可观测性）
// 系统自检：各子系统状态聚合（UI 自检面板 / 外部探针）
router.get('/api/selfcheck', (ctx) => {
  let learnedCount = 0;
  try {
    const f = path.join(config.corpusDir, '_learned.json');
    if (fs.existsSync(f)) learnedCount = JSON.parse(fs.readFileSync(f, 'utf8')).length;
  } catch (e) { /* 忽略 */ }
  const ms = storage.listMissions();
  json(ctx.res, {
    node: process.version,
    storage: { driver: storage.getDriver() },
    vector: { ready: vector.isReady(), model: vector.getModel() },
    llm: { enabled: config.llm.enabled, source: config.llm.source, model: config.llm.model },
    hitlGate: config.hitlGate,
    corpus: { entries: rag.stats().entries, learned: learnedCount },
    tools: registry.list().length,
    missions: { total: ms.length, running: getRunningCount() },
    maxConcurrent: config.maxConcurrentMissions || 2
  });
});

router.get('/api/metrics', (ctx) => {
  const lines = [
    '# HELP agenthive_uptime_seconds Server uptime in seconds',
    '# TYPE agenthive_uptime_seconds gauge',
    'agenthive_uptime_seconds ' + Math.floor(process.uptime()),
    '# HELP agenthive_missions_total Total missions executed',
    '# TYPE agenthive_missions_total counter',
    'agenthive_missions_total ' + storage.listMissions().length,
    '# HELP agenthive_tool_calls_total Tool invocations',
    '# TYPE agenthive_tool_calls_total counter'
  ];
  for (const t of registry.list()) {
    lines.push('agenthive_tool_calls_total{tool="' + t.name + '"} ' + t.calls);
  }
  lines.push('# HELP agenthive_knowledge_entries Knowledge base entries');
  lines.push('# TYPE agenthive_knowledge_entries gauge');
  lines.push('agenthive_knowledge_entries ' + rag.stats().entries);
  ctx.res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
  ctx.res.end(lines.join('\n') + '\n');
});
// ---- 设置：HITL 开关 / 模型接入向导 / 本地模型探测 ----
router.get('/api/settings', (ctx) => json(ctx.res, {
  hitlGate: config.hitlGate,
  llm: {
    enabled: config.llm.enabled,
    source: config.llm.source,
    model: config.llm.model,
    baseUrl: config.llm.baseUrl,
    hasKey: Boolean(config.llm.apiKey),
    localProbe: config.localModel.enabled
  }
}));

// Key 校验：拿 Key 打一次 /models，401/403 = Key 无效，网络错 = 服务不可达
async function validateKey(key, baseUrl) {
  const url = String(baseUrl || config.llm.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '') + '/models';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + key }, signal: controller.signal });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) return { valid: false, error: 'Key 无效或已过期（401/403），去平台重新生成一个' };
    if (!res.ok) return { valid: false, error: '服务返回 ' + res.status };
    return { valid: true };
  } catch (err) {
    return { valid: false, error: '连不上该服务：' + err.message + '（检查网络或服务地址）' };
  }
}

// 把 Key 写回 .env（可选持久化；.env 已被 .gitignore 排除）
function persistEnv(pairs) {
  const file = path.join(config.root, '.env');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch (e) { lines = []; }
  for (const k of Object.keys(pairs)) {
    const line = k + '=' + pairs[k];
    const idx = lines.findIndex((l) => l.startsWith(k + '='));
    if (idx >= 0) lines[idx] = line;
    else lines.push(line);
  }
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

router.post('/api/settings', async (ctx) => {
  const body = ctx.body || {};
  const out = {};
  if (typeof body.hitlGate === 'boolean') config.hitlGate = body.hitlGate;
  if (body.probeLocal) {
    out.probeLocal = { found: await probeLocalModel(console.log) };
  }
  if (typeof body.llmApiKey === 'string' && body.llmApiKey.trim()) {
    const key = body.llmApiKey.trim();
    const check = await validateKey(key, body.llmBaseUrl);
    if (!check.valid) return json(ctx.res, Object.assign(out, { ok: false, error: check.error }), 400);
    config.llm.apiKey = key;
    config.llm.enabled = true;
    config.llm.source = 'cloud';
    if (body.llmBaseUrl) config.llm.baseUrl = String(body.llmBaseUrl).replace(/\/+$/, '');
    if (body.persist) {
      persistEnv(Object.assign({ LLM_API_KEY: key }, body.llmBaseUrl ? { LLM_BASE_URL: body.llmBaseUrl } : {}));
    }
    out.ok = true;
  }
  out.hitlGate = config.hitlGate;
  // 注意：任何情况下都不回传 Key 本身
  out.llm = {
    enabled: config.llm.enabled,
    source: config.llm.source,
    model: config.llm.model,
    hasKey: Boolean(config.llm.apiKey)
  };
  json(ctx.res, out);
});

// ---- HITL 审批门应答 ----
router.post('/api/missions/:id/gate', (ctx) => {
  const m = storage.getMission(ctx.params.id);
  if (!m) return json(ctx.res, { error: '任务不存在' }, 404);
  const resolver = storage.takeGateResolver(ctx.params.id);
  if (!resolver) return json(ctx.res, { error: '当前没有等待审批的门' }, 409);
  const body = ctx.body || {};
  resolver({ approved: Boolean(body.approved), notes: body.notes || '' });
  json(ctx.res, { ok: true });
});

// ---- MCP Server 模式（JSON-RPC 2.0 over Streamable HTTP）----
router.post('/mcp', async (ctx) => {
  const payload = ctx.body;
  if (!payload || payload.jsonrpc !== '2.0' || !payload.method) {
    return json(ctx.res, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, 400);
  }
  try {
    const out = await mcp.handle(payload);
    json(ctx.res, out);
  } catch (err) {
    json(ctx.res, { jsonrpc: '2.0', id: payload.id || null, error: { code: -32603, message: err.message } });
  }
});

// ---- A2A 代理卡与任务委托 ----
router.get('/.well-known/agent.json', (ctx) => json(ctx.res, a2a.card()));
router.post('/a2a/tasks', async (ctx) => {
  const goal = String((ctx.body || {}).goal || '').trim().slice(0, 300);
  if (!goal) return json(ctx.res, { error: 'goal 不能为空' }, 400);
  try {
    json(ctx.res, await a2a.runTask(goal));
  } catch (err) {
    json(ctx.res, { error: '委托执行失败：' + err.message }, 500);
  }
});

// 教训库（自我进化）：读取复盘蒸馏写回的 learned 条目
router.get('/api/learned', (ctx) => {
  try {
    const file = path.join(config.corpusDir, '_learned.json');
    const arr = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
    json(ctx.res, {
      learned: arr.map((e) => ({ id: e.id, title: e.title, text: String(e.text || '').slice(0, 160) }))
    });
  } catch (err) {
    json(ctx.res, { learned: [] });
  }
});

router.get('/api/agents', (ctx) => json(ctx.res, { agents: roster() }));

router.get('/api/missions', (ctx) => json(ctx.res, { missions: storage.listMissions() }));

router.get('/api/missions/:id', (ctx) => {
  const m = storage.getMission(ctx.params.id);
  if (!m) return notFound(ctx.res, '任务不存在');
  json(ctx.res, { mission: m });
});

router.delete('/api/missions/:id', (ctx) => json(ctx.res, { ok: storage.deleteMission(ctx.params.id) }));

// 发起任务：SSE 事件流
// mission → plan → (agent | msg | note | span | artifact | chunk | review)* → done
router.post('/api/mission', async (ctx) => {
  const goal = String((ctx.body || {}).goal || '').trim().slice(0, 300);
  if (!goal) return json(ctx.res, { error: 'goal 不能为空' }, 400);
  if (getRunningCount() >= (config.maxConcurrentMissions || 2)) {
    return json(ctx.res, { error: '并发任务已满（最多 ' + (config.maxConcurrentMissions || 2) + ' 个），请稍后重试' }, 429);
  }
  const { emit, close } = openSse(ctx.res);
  try {
    await runMission({ goal, emit });
  } catch (err) {
    console.error('[mission] 未捕获异常：', err);
    emit('error', { message: '任务执行异常：' + err.message });
  }
  close();
});

// 对话模式：SSE
router.post('/api/chat', async (ctx) => {
  const body = ctx.body || {};
  const message = String(body.message || '').trim().slice(0, 2000);
  if (!message) return json(ctx.res, { error: 'message 不能为空' }, 400);
  const history = Array.isArray(body.history)
    ? body.history.filter((h) => h && (h.role === 'user' || h.role === 'agent') && typeof h.content === 'string').slice(-10)
    : [];
  const { emit, close } = openSse(ctx.res);
  emit('meta', { mode: config.llm.enabled ? 'llm' : 'offline' });
  try {
    const result = await runChat({ message, history, emit });
    if (!result.emitted) emit('delta', { text: result.content });
    if (result.sources && result.sources.length) emit('sources', { items: result.sources });
  } catch (err) {
    console.error('[chat] 未捕获异常：', err);
    emit('error', { message: '对话异常：' + err.message });
  }
  emit('done', {});
  close();
});

// ---------- 静态资源 ----------
const WEB_DIR = path.join(config.root, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  if (rel.includes('\0')) return notFound(res); // 空字节会让 fs 抛同步异常，直接拒绝
  const file = path.normalize(path.join(WEB_DIR, rel));
  if (!file.startsWith(WEB_DIR)) return notFound(res); // 防路径穿越
  fs.readFile(file, (err, buf) => {
    if (err) return notFound(res);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1024 * 1024) {
        req.destroy();
        resolve({});
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return notFound(res);
    }
    const isApi = pathname.startsWith('/api/')
      || pathname === '/mcp'
      || pathname.startsWith('/a2a/')
      || pathname === '/.well-known/agent.json';
    if (isApi) {
      const found = router.match(req.method, pathname);
      if (!found) return notFound(res);
      const ctx = { req, res, params: found.params, body: null };
      if (req.method === 'POST') ctx.body = await readBody(req);
      return await found.handler(ctx);
    }
    serveStatic(res, pathname);
  } catch (err) {
    // 兜底：任何处理器异常都不允许杀死进程
    console.error('[http] 请求处理异常：', err);
    try { notFound(res, 'Internal Error'); } catch { /* 连接已断 */ }
  }
});

if (require.main === module) {
  const stat = rag.stats();
  const host = config.lan ? '0.0.0.0' : '127.0.0.1';
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error('[启动失败] 端口 ' + config.port + ' 已被占用：可能已经有一个 AgentHive 正在运行。');
      console.error('解决：直接用已经打开的那个窗口；或编辑 .env 把 PORT 改成 3211 再启动。');
      process.exit(1);
    }
    console.error('[启动失败]', err);
    process.exit(1);
  });
  server.listen(config.port, host, () => {
    probeLocalModel(console.log);
    require('./rag/vector').probeAndBuild(console.log);
    console.log('AgentHive 群智蜂巢已启动: http://localhost:' + config.port + (config.lan ? '（局域网可访问）' : ''));
    // 监听服务端代码变化：当前进程跑的是启动时的旧代码，提醒重启（前端会显示横幅）
    try {
      fs.watch(path.join(config.root, 'server'), { recursive: true }, function () {
        config.codeChangedAt = Date.now();
        console.warn('[watch] 服务端代码已更新 —— 当前实例仍运行旧代码，重启后生效（界面会显示提示横幅）');
      });
    } catch (err) { /* 平台不支持递归 watch 时忽略 */ }
    console.log('模式: ' + (config.llm.enabled ? '大模型在线（' + config.llm.model + '）' : '离线演示引擎') + ' · 联网搜索: ' + (config.webSearch.enabled ? '已配置' : '内置语料模拟'));
    console.log('语料库: ' + stat.entries + ' 条 · 工具: ' + toolCount + ' 个 · 智能体: ' + roster().length + ' 名');
  });
}

module.exports = { server };
