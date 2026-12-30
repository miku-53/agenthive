const assert = require('assert');
const tools = require('../server/tools');
const helper = require('./server-helper');

tools.setup();
const startServer = helper.startServer;
const base = helper.base;

module.exports.teardown = function teardown() {
  return helper.stopServer();
};

module.exports = [
  {
    name: '健康检查与状态',
    fn: async () => {
      await startServer();
      const health = await (await fetch(base() + '/api/health')).json();
      assert.strictEqual(health.ok, true);
      const status = await (await fetch(base() + '/api/status')).json();
      assert.strictEqual(status.mode, 'offline');
      assert.ok(status.corpusEntries >= 30, '语料应 >= 30 条');
      assert.strictEqual(status.tools, 6);
    }
  },
  {
    name: '工具箱与名册接口',
    fn: async () => {
      await startServer();
      const t = await (await fetch(base() + '/api/tools')).json();
      assert.strictEqual(t.tools.length, 6);
      const a = await (await fetch(base() + '/api/agents')).json();
      assert.strictEqual(a.agents.length, 6);
    }
  },
  {
    name: '任务 SSE 完整事件流 + 归档可回放',
    fn: async () => {
      await startServer();
      const res = await fetch(base() + '/api/mission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: '写一份《2027年AI智能体技术趋势调研报告》' })
      });
      const text = await res.text();
      for (const ev of ['event: mission', 'event: plan', 'event: agent', 'event: msg', 'event: note', 'event: span', 'event: artifact', 'event: chunk', 'event: review', 'event: done']) {
        if (!text.includes(ev)) throw new Error('缺少事件: ' + ev);
      }
      const doneLine = text.split('\n').find((l, i, arr) => arr[i - 1] === 'event: done');
      const done = JSON.parse(doneLine.slice(5).trim());
      assert.ok(done.report.includes('## 摘要'));
      assert.ok(done.stats.score >= 85);
      // 回放
      const detail = await (await fetch(base() + '/api/missions/' + done.missionId)).json();
      assert.strictEqual(detail.mission.id, done.missionId);
      assert.ok(detail.mission.spans.length >= 8);
      assert.ok(detail.mission.artifacts.some((a) => a.kind === 'chart'));
      const list = await (await fetch(base() + '/api/missions')).json();
      assert.ok(list.missions.some((m) => m.id === done.missionId));
    }
  },
  {
    name: '对话 SSE：检索问答带来源',
    fn: async () => {
      await startServer();
      const res = await fetch(base() + '/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'MCP 是什么？' })
      });
      const text = await res.text();
      for (const ev of ['event: meta', 'event: span', 'event: delta', 'event: sources', 'event: done']) {
        if (!text.includes(ev)) throw new Error('缺少事件: ' + ev);
      }
      assert.ok(text.includes('MCP'));
    }
  },
  {
    name: '空 goal 返回 400',
    fn: async () => {
      await startServer();
      const res = await fetch(base() + '/api/mission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: '  ' })
      });
      assert.strictEqual(res.status, 400);
    }
  },
  {
    name: '工具试玩台：正常调用 / 缺参 400 / 未知工具 400',
    fn: async () => {
      await startServer();
      const ok = await (await fetch(base() + '/api/tools/calculator/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ args: { expr: '1+2*3' } })
      })).json();
      assert.strictEqual(ok.ok, true);
      assert.strictEqual(ok.result.value, 7);
      const bad = await fetch(base() + '/api/tools/calculator/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ args: {} })
      });
      assert.strictEqual(bad.status, 400);
      const none = await fetch(base() + '/api/tools/nope/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ args: {} })
      });
      assert.strictEqual(none.status, 400);
    }
  },
  {
    name: 'Prometheus 指标端点',
    fn: async () => {
      await startServer();
      const text = await (await fetch(base() + '/api/metrics')).text();
      assert.ok(text.includes('agenthive_missions_total'));
      assert.ok(text.includes('agenthive_tool_calls_total{tool="calculator"}'));
      assert.ok(text.includes('agenthive_knowledge_entries'));
      assert.ok(text.includes('agenthive_uptime_seconds'));
    }
  },
  {
    name: '教训库端点返回数组',
    fn: async () => {
      await startServer();
      const d = await (await fetch(base() + '/api/learned')).json();
      assert.ok(Array.isArray(d.learned));
    }
  },
  {
    name: '自检端点聚合各子系统',
    fn: async () => {
      await startServer();
      const d = await (await fetch(base() + '/api/selfcheck')).json();
      assert.ok(d.storage && ['sqlite', 'json'].includes(d.storage.driver));
      assert.strictEqual(typeof d.vector.ready, 'boolean');
      assert.strictEqual(typeof d.llm.enabled, 'boolean');
      assert.ok(d.corpus && d.corpus.entries > 0);
      assert.ok(d.missions && typeof d.missions.total === 'number');
      assert.ok(d.maxConcurrent >= 1);
    }
  },
  {
    name: '静态首页与路径穿越拦截',
    fn: async () => {
      await startServer();
      const html = await (await fetch(base() + '/')).text();
      assert.ok(html.includes('AgentHive'));
      const evil = await fetch(base() + '/..%2Fserver%2Findex.js');
      assert.ok([404, 400].includes(evil.status));
    }
  }
];
