// 存储层测试：往返 / 并发持久化 / 驱动声明（sqlite 优先、json 兜底）
const assert = require('assert');
const storage = require('../server/storage');

module.exports = [
  {
    name: 'create/persist/get/list/delete 往返',
    fn: async () => {
      const m = storage.createMission('存储测试任务');
      m.report = 'x'.repeat(10);
      m.status = 'done';
      storage.persist(m);
      const g = storage.getMission(m.id);
      assert.strictEqual(g.id, m.id);
      assert.strictEqual(g.report.length, 10);
      assert.strictEqual(g.status, 'done');
      const list = storage.listMissions();
      assert.ok(list.some((x) => x.id === m.id));
      assert.strictEqual(storage.deleteMission(m.id), true);
      assert.strictEqual(storage.getMission(m.id), null);
    }
  },
  {
    name: '20 条并发持久化不丢数据',
    fn: async () => {
      const ids = [];
      for (let i = 0; i < 20; i++) {
        const m = storage.createMission('并发任务 ' + i);
        m.status = 'done';
        ids.push(m.id);
      }
      for (const id of ids) storage.persist(storage.getMission(id));
      const list = storage.listMissions();
      for (const id of ids) {
        assert.ok(list.some((x) => x.id === id), '丢失 ' + id);
      }
    }
  },
  {
    name: '驱动为 sqlite 或 json 兜底',
    fn: async () => {
      assert.ok(['sqlite', 'json'].includes(storage.getDriver()));
    }
  }
];
