// A2A 互操作测试：代理卡 / 任务委托 / 参数校验
const assert = require('assert');
const helper = require('./server-helper');

module.exports.teardown = () => helper.stopServer();

module.exports = [
  {
    name: 'A2A 代理卡完整',
    fn: async () => {
      await helper.startServer();
      const card = await (await fetch(helper.base() + '/.well-known/agent.json')).json();
      assert.strictEqual(card.name, 'AgentHive 群智蜂巢');
      assert.ok(card.skills.length >= 4);
      assert.strictEqual(card.agents.length, 6);
    }
  },
  {
    name: 'A2A 委托：简历任务跑完并回传报告',
    fn: async () => {
      await helper.startServer();
      const r = await (await fetch(helper.base() + '/a2a/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: '帮我写一份求职简历' })
      })).json();
      assert.strictEqual(r.status, 'done');
      assert.ok(r.report.includes('简历正文框架'));
      assert.ok(r.score >= 85);
      assert.ok(r.messages.length >= 2);
    }
  },
  {
    name: '空 goal → 400',
    fn: async () => {
      await helper.startServer();
      const res = await fetch(helper.base() + '/a2a/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: '  ' })
      });
      assert.strictEqual(res.status, 400);
    }
  }
];
