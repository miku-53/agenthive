// 工具装配线：把所有工具按 MCP 风格 schema 注册进注册中心。
// 智能体通过 registry.call(name, args) 统一调度 —— 换工具/加工具不动智能体代码。
const registry = require('./registry');
const calc = require('./calc');
const chart = require('./chart');
const sandbox = require('./sandbox');
const websearch = require('./websearch');
const rag = require('../rag');

function setup() {
  registry.register({
    name: 'knowledge_search',
    title: '知识库检索',
    description: '在平台内置语料库（AI 趋势、智能体技术、行业数据）中做 BM25 语义检索，返回最相关的知识条目。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词' },
        category: { type: 'string', description: '可选类别：agents/rag/models/safety/applications/ecosystem' },
        k: { type: 'number', description: '返回条数，默认 6' }
      },
      required: ['query']
    },
    fn: async ({ query, category, k }) => {
      const hits = await rag.search(String(query || ''), { k: Number(k) || 6, category: category || null });
      return {
        hits: hits.map((h) => ({
          id: h.entry.id,
          title: h.entry.title,
          category: h.entry.category,
          text: h.entry.text,
          date: h.entry.date,
          data: h.entry.data,
          score: h.score
        }))
      };
    }
  });

  registry.register({
    name: 'web_search',
    title: '联网搜索',
    description: '互联网检索。未配置 SERPER_API_KEY 或网络失败时自动回退内置语料（结果标注 simulated: true）。',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: '搜索词' } },
      required: ['query']
    },
    fn: async ({ query }) => websearch.search(query)
  });

  registry.register({
    name: 'calculator',
    title: '安全计算器',
    description: '数学表达式求值（四则、幂、括号、sqrt/min/max/round 等）。基于词法分析与调度场算法，不使用 eval。',
    inputSchema: {
      type: 'object',
      properties: { expr: { type: 'string', description: '数学表达式，如 (12+8)*3/2' } },
      required: ['expr']
    },
    fn: async ({ expr }) => calc.evaluate(expr)
  });

  registry.register({
    name: 'chart_maker',
    title: '图表生成',
    description: '把数据集渲染成 SVG 图表（bar/line/pie），可直接嵌入报告。',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'bar | line | pie' },
        title: { type: 'string', description: '图表标题' },
        unit: { type: 'string', description: '单位，如 %、亿元' },
        data: {
          type: 'array',
          description: '数据点数组',
          items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'number' } } }
        },
        id: { type: 'string', description: '图表 ID，报告用 {{chart:ID}} 引用' }
      },
      required: ['data']
    },
    fn: async ({ type, title, unit, data, id }) => chart.renderChart({ type, title, unit, data, id })
  });

  registry.register({
    name: 'code_sandbox',
    title: '代码沙箱',
    description: '在 node:vm 隔离上下文中执行 JS 片段（可用 Math/JSON/数组，无网络无文件系统），800ms 硬超时，返回结果与 console 输出。',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'JS 代码，用 return 返回结果' },
        purpose: { type: 'string', description: '这段代码在验证什么' }
      },
      required: ['code']
    },
    fn: async ({ code, purpose }) => {
      const out = sandbox.runJs(code);
      out.purpose = purpose || '';
      return out;
    }
  });

  registry.register({
    name: 'time_now',
    title: '时钟',
    description: '获取当前日期时间（写报告署名与时间线用）。',
    inputSchema: { type: 'object', properties: {} },
    fn: async () => ({
      iso: new Date().toISOString(),
      zh: new Date().toLocaleString('zh-CN', { hour12: false })
    })
  });

  return registry.list().length;
}

module.exports = { setup, registry };
