// 健壮性模糊测试：坏输入 / 并发 / 中断 / 穿越变体 —— 服务端不许崩
const assert = require('assert');
const tools = require('../server/tools');
const helper = require('./server-helper');

tools.setup();
const startServer = helper.startServer;
const base = helper.base;

module.exports.teardown = function teardown() {
  return helper.stopServer();
};

function postMission(goal) {
  return fetch(base() + '/api/mission', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goal })
  }).then((r) => r.text());
}

module.exports = [
  {
    name: '非法 JSON 体 → 400 而不是崩溃',
    fn: async () => {
      await startServer();
      const res = await fetch(base() + '/api/mission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{goal: 不是合法JSON'
      });
      assert.strictEqual(res.status, 400);
    }
  },
  {
    name: '纯 emoji 目标也能完成（general 模板兜底）',
    fn: async () => {
      await startServer();
      const text = await postMission('🚀🚀🚀');
      assert.ok(text.includes('event: done'), '应有 done 事件');
      assert.ok(text.includes('"intent":"general"'), '应走通用模板');
    }
  },
  {
    name: '括号炸弹目标不炸（计算意图但无表达式）',
    fn: async () => {
      await startServer();
      const text = await postMission('计算 ((( ))) 的结果等于多少');
      assert.ok(text.includes('event: done'));
    }
  },
  {
    name: '超长目标被截断且正常完成',
    fn: async () => {
      await startServer();
      const text = await postMission('调研 '.repeat(600) + '智能体');
      assert.ok(text.includes('event: done'));
      const m = text.match(/"title":"([^"]{1,40})"/);
      assert.ok(m, '应有标题');
      assert.ok(m[1].length <= 24, '标题应被截断到 24 字');
    }
  },
  {
    name: '客户端中途断开：任务照常完成且服务存活',
    fn: async () => {
      await startServer();
      const ctrl = new AbortController();
      const p = fetch(base() + '/api/mission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: '写一份《AI智能体趋势调研报告》' }),
        signal: ctrl.signal
      }).catch((err) => err);
      setTimeout(() => ctrl.abort(), 200);
      await p;
      await new Promise((r) => setTimeout(r, 4000)); // 给后台任务完成的时间
      const health = await (await fetch(base() + '/api/health')).json();
      assert.strictEqual(health.ok, true);
    }
  },
  {
    name: '两个任务并发执行互不串台',
    fn: async () => {
      await startServer();
      const [a, b] = await Promise.all([
        postMission('写一份《MCP协议调研报告》'),
        postMission('对比分析：RAG 与长上下文该怎么选')
      ]);
      const idA = (a.match(/"missionId":"(m[0-9a-f]+)"/) || [])[1];
      const idB = (b.match(/"missionId":"(m[0-9a-f]+)"/) || [])[1];
      assert.ok(idA && idB && idA !== idB, '两个任务应有不同 id');
    }
  },
  {
    name: '不存在的任务：GET 404 / DELETE ok:false',
    fn: async () => {
      await startServer();
      const g = await fetch(base() + '/api/missions/nope');
      assert.strictEqual(g.status, 404);
      const d = await (await fetch(base() + '/api/missions/nope', { method: 'DELETE' })).json();
      assert.strictEqual(d.ok, false);
    }
  },
  {
    name: '对话接口对畸形 history 与超长消息健壮',
    fn: async () => {
      await startServer();
      const res = await fetch(base() + '/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'MCP '.repeat(600), history: '不是数组' })
      });
      const text = await res.text();
      assert.ok(text.includes('event: done'));
    }
  },
  {
    name: '路径穿越变体全部拦截',
    fn: async () => {
      await startServer();
      for (const p of ['/%00', '/js/..%2f..%2fserver%2findex.js', '/....//....//server/config.js', '/..%5cserver%5cindex.js']) {
        const r = await fetch(base() + p);
        assert.ok([404, 400].includes(r.status), p + ' 状态码 ' + r.status);
      }
    }
  }
];
