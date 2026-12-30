// 向量检索适配器测试：探测失败降级 / 探测成功建索引 + 混合检索 + 查询缓存
const assert = require('assert');
const config = require('../server/config');
const rag = require('../server/rag/index');
const vector = require('../server/rag/vector');

module.exports = [
  {
    name: '探测失败优雅降级：BM25 兜底仍可用',
    fn: async () => {
      const realBase = config.llm.baseUrl;
      const realEnabled = config.llm.enabled;
      config.llm.enabled = true;
      config.llm.baseUrl = 'http://127.0.0.1:9'; // 不可达端口
      try {
        await vector.probeAndBuild(null);
        assert.strictEqual(vector.isReady(), false, '不可达时不应就绪');
        const r = await rag.search('MCP 协议生态', { k: 3 });
        assert.ok(r.length > 0, 'BM25 兜底应仍返回结果');
      } finally {
        config.llm.baseUrl = realBase;
        config.llm.enabled = realEnabled;
      }
    }
  },
  {
    name: '探测成功：建索引 + 混合检索 + 查询向量缓存',
    fn: async () => {
      const realFetch = global.fetch;
      const realBase = config.llm.baseUrl;
      const realEnabled = config.llm.enabled;
      let fetchCount = 0;
      global.fetch = function (url, opts) {
        fetchCount += 1;
        const body = JSON.parse(opts.body);
        const inputs = Array.isArray(body.input) ? body.input : [body.input];
        // 测试本地「embedder」：字符二元组哈希 64 维向量（确定性）
        const data = inputs.map((t, idx) => {
          const v = new Array(64).fill(0);
          const s = String(t).toLowerCase();
          for (let i = 0; i < s.length - 1; i++) {
            const h = (s.charCodeAt(i) * 31 + s.charCodeAt(i + 1)) % 64;
            v[h] += 1;
          }
          return { index: idx, embedding: v };
        });
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: data }) });
      };
      config.llm.enabled = true;
      config.llm.baseUrl = 'http://fake-embed';
      try {
        await vector.probeAndBuild(null);
        assert.strictEqual(vector.isReady(), true, 'fake embedder 下应就绪');
        const r = await rag.search('Agent 自主行动 规划', { k: 3 });
        assert.ok(r.length > 0, '混合检索应有结果');
        const c1 = fetchCount;
        const v1 = await vector.queryVec('Agent 自主行动 规划');
        assert.ok(v1 && v1.length === 64, '应返回查询向量');
        await vector.queryVec('Agent 自主行动 规划');
        assert.strictEqual(fetchCount, c1, '二次查询应命中缓存不再请求');
      } finally {
        config.llm.baseUrl = realBase;
        config.llm.enabled = realEnabled;
        global.fetch = realFetch;
      }
    }
  }
];
