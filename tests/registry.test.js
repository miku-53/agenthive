const tools = require('../server/tools');
const registry = require('../server/tools/registry');

tools.setup();

module.exports = [
  {
    name: '注册中心装配 6 个工具',
    fn: async () => {
      const list = registry.list();
      if (list.length !== 6) throw new Error('工具数量: ' + list.length);
      const names = list.map((t) => t.name);
      for (const expected of ['knowledge_search', 'web_search', 'calculator', 'chart_maker', 'code_sandbox', 'time_now']) {
        if (!names.includes(expected)) throw new Error('缺少工具: ' + expected);
      }
    }
  },
  {
    name: '统一调度：calculator 正确返回并审计',
    fn: async () => {
      const r = await registry.call('calculator', { expr: '1+2*3' }, { agent: 'test' });
      if (!r.ok || r.result.value !== 7) throw new Error('计算错误');
      const audit = registry.audit();
      if (!audit.length || audit[0].name !== 'calculator' || audit[0].agent !== 'test') throw new Error('审计缺失');
    }
  },
  {
    name: '未知工具返回失败而不是抛异常',
    fn: async () => {
      const r = await registry.call('nope', {});
      if (r.ok !== false) throw new Error('应返回失败');
    }
  },
  {
    name: 'openaiTools 转出 function calling 格式',
    fn: async () => {
      const t = registry.openaiTools(['knowledge_search']);
      if (t.length !== 1 || t[0].type !== 'function' || t[0].function.name !== 'knowledge_search') {
        throw new Error('转换失败');
      }
      if (!t[0].function.parameters.properties.query) throw new Error('schema 丢失');
    }
  },
  {
    name: '知识检索真实命中语料',
    fn: async () => {
      const r = await registry.call('knowledge_search', { query: 'MCP 协议 生态' });
      if (!r.ok || !r.result.hits.length) throw new Error('无命中');
      if (!r.result.hits.some((h) => /MCP/.test(h.title))) throw new Error('未命中 MCP 条目');
    }
  }
];
