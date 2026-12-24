// 设置与模型接入向导测试：结构完整 / 无效 Key 拒绝且不泄密 / 开关与探测可用
const assert = require('assert');
const helper = require('./server-helper');

module.exports.teardown = () => helper.stopServer();

module.exports = [
  {
    name: 'GET settings：结构完整且不泄露 Key 明文',
    fn: async () => {
      await helper.startServer();
      const d = await (await fetch(helper.base() + '/api/settings')).json();
      assert.strictEqual(typeof d.hitlGate, 'boolean');
      assert.ok(d.llm && typeof d.llm.enabled === 'boolean');
      assert.ok(!JSON.stringify(d).includes('sk-'));
    }
  },
  {
    name: '无效 Key → 400 带错误信息，且响应不含 Key',
    fn: async () => {
      await helper.startServer();
      const res = await fetch(helper.base() + '/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ llmApiKey: 'sk-invalid-key-for-test', llmBaseUrl: 'https://api.deepseek.com' })
      });
      assert.strictEqual(res.status, 400);
      const text = await res.text();
      assert.ok(!text.includes('sk-invalid-key-for-test'), '错误响应不得包含 Key');
    }
  },
  {
    name: 'HITL 开关可写；本地探测返回布尔',
    fn: async () => {
      await helper.startServer();
      const d = await (await fetch(helper.base() + '/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ probeLocal: true, hitlGate: true })
      })).json();
      assert.strictEqual(typeof d.probeLocal.found, 'boolean');
      assert.strictEqual(d.hitlGate, true);
      await fetch(helper.base() + '/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hitlGate: false })
      });
    }
  }
];
