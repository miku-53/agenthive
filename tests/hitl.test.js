// HITL 审批门测试：暂停 → 批准 → 意见融入成稿；重复应答 409；开关可写
const assert = require('assert');
const helper = require('./server-helper');
const config = require('../server/config');

module.exports.teardown = () => helper.stopServer();

module.exports = [
  {
    name: 'HITL 门：暂停等待 → 批准并附意见 → 意见进入成稿',
    fn: async () => {
      await helper.startServer();
      config.hitlGate = true;
      try {
        const res = await fetch(helper.base() + '/api/mission', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ goal: '帮我写一份求职简历' })
        });
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let missionId = null;
        let sawGate = false;
        let sawDone = false;
        while (!sawGate && !sawDone) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buf += dec.decode(chunk.value, { stream: true });
          if (buf.includes('event: gate')) {
            sawGate = true;
            missionId = (buf.match(/"missionId":"(m[0-9a-f]+)"/) || [])[1];
          }
        }
        assert.ok(sawGate, '应发出 gate 事件');
        assert.ok(missionId, '应能拿到 missionId');
        const g = await fetch(helper.base() + '/api/missions/' + missionId + '/gate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approved: true, notes: '增加量化成果' })
        });
        assert.strictEqual(g.status, 200);
        while (!sawDone) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buf += dec.decode(chunk.value, { stream: true });
          if (buf.includes('event: done')) sawDone = true;
        }
        assert.ok(sawDone, '批准后任务应完成');
        assert.ok(buf.includes('用户修改意见'), '意见应进入成稿章节');
        assert.ok(buf.includes('增加量化成果'), '意见内容应出现');
      } finally {
        config.hitlGate = false;
      }
    }
  },
  {
    name: '无待审批门应答 → 409；settings 开关可写',
    fn: async () => {
      await helper.startServer();
      const list = await (await fetch(helper.base() + '/api/missions')).json();
      const id = list.missions.length ? list.missions[0].id : 'none';
      const g = await fetch(helper.base() + '/api/missions/' + id + '/gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      assert.strictEqual(g.status, 409);
      const s = await (await fetch(helper.base() + '/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hitlGate: true })
      })).json();
      assert.strictEqual(s.hitlGate, true);
      await fetch(helper.base() + '/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hitlGate: false })
      });
    }
  },
  {
    name: 'HITL 纠正蒸馏为永久教训并应用于后续任务',
    fn: async () => {
      await helper.startServer();
      const fs = require('fs');
      const path = require('path');
      const os = require('os');
      const rag = require('../server/rag');
      const { runMission } = require('../server/brain/orchestrator');
      const realCorpus = config.corpusDir;
      config.corpusDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthive-hitl-learn-'));
      for (const f of fs.readdirSync(realCorpus)) {
        if (f.endsWith('.json')) fs.copyFileSync(path.join(realCorpus, f), path.join(config.corpusDir, f));
      }
      config.learnEnabled = true;
      config.hitlGate = true;
      rag.buildIndex();
      try {
        const goal = '帮我写一份求职简历（HITL 教训验证）';
        const res = await fetch(helper.base() + '/api/mission', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ goal: goal })
        });
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let missionId = null;
        let sawGate = false;
        while (!sawGate) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buf += dec.decode(chunk.value, { stream: true });
          if (buf.includes('event: gate')) {
            sawGate = true;
            missionId = (buf.match(/"missionId":"(m[0-9a-f]+)"/) || [])[1];
          }
        }
        assert.ok(sawGate, '应发出 gate 事件');
        const g = await fetch(helper.base() + '/api/missions/' + missionId + '/gate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approved: false, notes: '换成更正式的语气，并增加量化成果' })
        });
        assert.strictEqual(g.status, 200);
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
        }
        const learned = JSON.parse(fs.readFileSync(path.join(config.corpusDir, '_learned.json'), 'utf8'));
        assert.ok(learned.some((e) => (e.tags || []).includes('hitl')), '纠正意见应蒸馏为 hitl 教训');
        const m2 = await runMission({ goal: goal, emit: function () { }, gate: false });
        assert.ok(m2.appliedLessons >= 1, '二次任务应应用纠正教训');
      } finally {
        config.hitlGate = false;
        config.learnEnabled = false;
        config.corpusDir = realCorpus;
        rag.buildIndex();
      }
    }
  }
];
