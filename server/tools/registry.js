// MCP（Model Context Protocol）风格工具注册中心：
// 每个工具 = 名称 + 人类可读标题 + 描述 + JSON Schema 入参 + 统一实现。
// 智能体不直接 import 工具，而是通过 call() 统一调度 —— 天然获得
// 「标准化 schema、统一网关、调用审计」三大 MCP 核心特性，未来可直接桥接真实 MCP Server。

const tools = new Map();
const recentCalls = [];

function register(def) {
  if (!def || !def.name || typeof def.fn !== 'function') {
    throw new Error('工具定义不完整：需要 name 与 fn');
  }
  tools.set(def.name, {
    calls: 0,
    title: def.title || def.name,
    description: def.description || '',
    inputSchema: def.inputSchema || { type: 'object', properties: {} },
    fn: def.fn
  });
}

function list() {
  return [...tools.entries()].map(([name, t]) => ({
    name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    calls: t.calls
  }));
}

// 统一调度入口：永远 resolve；错误以结果形式返回（智能体可以据此自愈）
async function call(name, args = {}, opts = {}) {
  const t = tools.get(name);
  const started = Date.now();
  if (!t) {
    return { ok: false, error: '未知工具: ' + name, result: null, durationMs: 0 };
  }
  let out;
  try {
    const result = await t.fn(args);
    out = { ok: true, result, durationMs: Date.now() - started };
  } catch (err) {
    out = { ok: false, error: err.message, result: null, durationMs: Date.now() - started };
  }
  t.calls += 1;
  recentCalls.unshift({
    name,
    args,
    ok: out.ok,
    durationMs: out.durationMs,
    at: started,
    agent: opts.agent || null
  });
  if (recentCalls.length > 100) recentCalls.pop();
  return out;
}

function audit() {
  return recentCalls.slice();
}

// 入参校验（工具试玩台用）：required 字段缺失直接报错
function validate(name, args) {
  const t = tools.get(name);
  if (!t) throw new Error('未知工具: ' + name);
  const required = (t.inputSchema && t.inputSchema.required) || [];
  const missing = required.filter((k) => !args || args[k] === undefined || args[k] === null || args[k] === '');
  if (missing.length) throw new Error('缺少必填参数: ' + missing.join(', '));
}

// 转成 OpenAI function calling 的 tools 参数格式（大模型模式用）
function openaiTools(names) {
  return list()
    .filter((t) => !names || names.includes(t.name))
    .map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.inputSchema }
    }));
}

module.exports = { register, call, list, audit, openaiTools, validate };
