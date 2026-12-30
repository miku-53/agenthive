// RAG 检索测试：BM25 基础命中 + 同义词别名扩展
const rag = require('../server/rag/index');

module.exports = [
  {
    name: 'BM25 基础命中',
    fn: async () => {
      const r = await rag.search('MCP 协议生态', { k: 3 });
      if (!r.length) throw new Error('无结果');
      if (!r.some((x) => /MCP/.test(x.entry.title))) throw new Error('未命中 MCP 条目');
    }
  },
  {
    name: '同义词扩展：LLM/贵 别名命中成本条目',
    fn: async () => {
      const r = await rag.search('LLM 贵不贵', { k: 3 });
      if (!r.some((x) => /推理成本/.test(x.entry.title))) {
        throw new Error('别名未命中: ' + r.map((x) => x.entry.title).join(','));
      }
    }
  },
  {
    name: '同义词扩展：Agent 别名命中智能体条目',
    fn: async () => {
      const r = await rag.search('Agent 怎么自己干活', { k: 3 });
      if (!r.some((x) => /Agentic AI|范式/.test(x.entry.title))) {
        throw new Error('Agent 别名未命中: ' + r.map((x) => x.entry.title).join(','));
      }
    }
  }
];
