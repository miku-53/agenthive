// 广域并行研究（Wide Research）测试：对象解析 / 计划结构 / 端到端 / 未覆盖诚实
const assert = require('assert');
const tools = require('../server/tools');
const planner = require('../server/brain/planner');
const { runMission } = require('../server/brain/orchestrator');
tools.setup();

function collector() {
  const events = [];
  return { events, emit: (type, data) => events.push({ type, data }) };
}

module.exports = [
  {
    name: '对象列表解析：分别 + 顿号',
    fn: async () => {
      const items = planner.parseWideItems('分别调研 MCP、RAG、智能体、端侧小模型');
      assert.deepStrictEqual(items, ['MCP', 'RAG', '智能体', '端侧小模型']);
      assert.deepStrictEqual(planner.detectWide('分别调研 MCP、RAG、智能体、端侧小模型'), items);
    }
  },
  {
    name: '对象列表解析：冒号 + 编号多行',
    fn: async () => {
      const items = planner.parseWideItems('请逐一分析以下对象：\n1. MCP\n2. RAG\n3. 智能体');
      assert.deepStrictEqual(items, ['MCP', 'RAG', '智能体']);
    }
  },
  {
    name: '非广域目标不误伤',
    fn: async () => {
      assert.strictEqual(planner.detectWide('对比分析：RAG 与长上下文该怎么选'), null);
      assert.strictEqual(planner.detectWide('写一份《2027年AI智能体技术趋势调研报告》'), null);
      assert.strictEqual(planner.detectWide('帮我写一份求职简历'), null);
    }
  },
  {
    name: '广域计划：N 个研究员并行 + 全流程参与',
    fn: async () => {
      const p = planner.offlinePlan('分别调研 MCP、RAG、智能体、端侧小模型');
      assert.strictEqual(p.intent, 'wide');
      const rs = p.steps.filter((s) => s.agent === 'researcher');
      assert.strictEqual(rs.length, 4);
      assert.ok(rs.every((s) => s.group === 1 && s.item));
      assert.strictEqual(p.steps[p.steps.length - 1].agent, 'reviewer');
      for (const role of ['analyst', 'engineer', 'writer', 'reviewer']) {
        assert.ok(p.steps.some((s) => s.agent === role), '缺少角色 ' + role);
      }
    }
  },
  {
    name: '广域任务端到端：每个对象成卡 + 对比总览表 + 覆盖图',
    fn: async () => {
      const c = collector();
      const m = await runMission({ goal: '分别调研 MCP、RAG、智能体、端侧小模型', emit: c.emit });
      const r = m.report || '';
      assert.ok(r.includes('## 对象总览'));
      assert.ok(r.includes('## 逐个对象'));
      for (const it of ['MCP', 'RAG', '智能体', '端侧小模型']) {
        assert.ok(r.includes('### ' + it), '缺少对象章节 ' + it);
      }
      const items = new Set(c.events.filter((e) => e.type === 'note').map((e) => e.data.item));
      assert.ok(items.size >= 3, '笔记应带对象归属: ' + [...items]);
      const charts = c.events.filter((e) => e.type === 'artifact' && e.data.kind === 'chart');
      assert.ok(charts.some((x) => /广域覆盖/.test(x.data.name)), '应有广域覆盖图');
      assert.ok(m.review && m.review.score >= 85, '评分: ' + (m.review && m.review.score));
    }
  },
  {
    name: '未覆盖对象诚实标注，不臆造',
    fn: async () => {
      const c = collector();
      const m = await runMission({ goal: '分别调研 香蕉、菠萝、西瓜', emit: c.emit });
      const r = m.report || '';
      assert.ok(r.includes('未覆盖'), '应标注未覆盖');
      assert.ok(r.includes('未检索到'), '应诚实说明');
    }
  }
];
