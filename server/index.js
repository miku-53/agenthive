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
const { runMission } = require('./brain/orchestrator');
const { runChat } = require('./brain/chat');
const { roster } = require('./brain/roles');

const toolCount = toolModule.setup();
const router = new Router();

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
  webSearch: config.webSearch.enabled,
  corpusEntries: rag.stats().entries,
  tools: toolCount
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
    if (pathname.startsWith('/api/')) {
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
    console.log('AgentHive 群智蜂巢已启动: http://localhost:' + config.port + (config.lan ? '（局域网可访问）' : ''));
    console.log('模式: ' + (config.llm.enabled ? '大模型在线（' + config.llm.model + '）' : '离线演示引擎') + ' · 联网搜索: ' + (config.webSearch.enabled ? '已配置' : '内置语料模拟'));
    console.log('语料库: ' + stat.entries + ' 条 · 工具: ' + toolCount + ' 个 · 智能体: ' + roster().length + ' 名');
  });
}

module.exports = { server };
