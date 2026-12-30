const tools = require('../server/tools');
const assert = require('assert');
const { runMission } = require('../server/brain/orchestrator');

tools.setup();

function collector() {
  const events = [];
  return {
    events,
    emit: (type, data) => events.push({ type, data })
  };
}

module.exports = [
  {
    name: '离线任务端到端：计划→研究→图表→沙箱→报告→审校',
    fn: async () => {
      const c = collector();
      const mission = await runMission({ goal: '写一份《2027年AI智能体技术趋势调研报告》', emit: c.emit });
      assert.ok(mission.plan.some(function (s) { return s.group; }), 'research 计划应有并行分组');
      const types = c.events.map((e) => e.type);
      for (const need of ['mission', 'plan', 'note', 'span', 'artifact', 'chunk', 'review', 'done']) {
        if (!types.includes(need)) throw new Error('缺少事件: ' + need);
      }
      // 研究覆盖
      const notes = c.events.filter((e) => e.type === 'note');
      if (notes.length < 6) throw new Error('研究笔记不足: ' + notes.length);
      // 图表产物（含 SVG）
      const charts = c.events.filter((e) => e.type === 'artifact' && e.data.kind === 'chart');
      if (!charts.length || !charts[0].data.svg.includes('<svg')) throw new Error('缺少图表产物');
      // 报告结构
      const report = mission.report || '';
      for (const sec of ['## 摘要', '## 二、核心发现', '## 三、数据与图表', '## 四、结论与建议', '## 参考资料']) {
        if (!report.includes(sec)) throw new Error('报告缺少章节: ' + sec);
      }
      if (!report.includes('{{chart:chart-1}}')) throw new Error('报告未嵌入图表占位');
      if (report.length < 2000) throw new Error('报告过短: ' + report.length);
      // 审校评分
      if (!mission.review || mission.review.score < 85) {
        throw new Error('评分过低: ' + (mission.review && mission.review.score));
      }
      // 沙箱校验发生过
      if (!mission.spans.some((s) => s.tool === 'code_sandbox' && s.ok)) throw new Error('缺少沙箱校验轨迹');
      if (!mission.spans.some((s) => s.tool === 'calculator' && s.ok)) throw new Error('缺少计算器轨迹');
      // 归档
      if (mission.status !== 'done') throw new Error('状态错误');
    }
  },
  {
    name: '任务按 goal 意图生成不同计划',
    fn: async () => {
      const c = collector();
      const m = await runMission({ goal: '对比分析：RAG 与长上下文该怎么选', emit: c.emit });
      if (!m.plan.some((s) => s.agent === 'researcher')) throw new Error('对比计划应有研究步骤');
      const c2 = collector();
      const m2 = await runMission({ goal: '随便介绍一下今天 date 的概念', emit: c2.emit });
      if (!m2.plan.length) throw new Error('通用计划为空');
    }
  },
  {
    name: '简历任务端到端：创作流水线产出框架+方法论+引用',
    fn: async () => {
      const c = collector();
      const m = await runMission({ goal: '帮我写一份求职简历', emit: c.emit });
      if (m.artifact !== 'resume') throw new Error('artifact 未存档');
      if (!m.plan.some((s) => s.agent === 'analyst')) throw new Error('分析师应参与简历任务');
      if (!m.plan.some((s) => s.agent === 'engineer')) throw new Error('工程师应参与简历任务');
      if (!m.spans.some((s) => s.tool === 'code_sandbox' && s.ok)) throw new Error('文档QA 沙箱检查应执行');
      const r = m.report || '';
      for (const sec of ['写作规范速查', '简历正文框架', '自查清单', '## 参考资料']) {
        if (!r.includes(sec)) throw new Error('缺章节: ' + sec);
      }
      if (!r.includes('STAR')) throw new Error('未引用 STAR 方法论');
      if (!r.includes('量化')) throw new Error('未引用量化要求');
      if (!r.includes('示例句')) throw new Error('应含示例驱动半成品稿');
      if (!m.review || m.review.score < 85) {
        throw new Error('评分过低: ' + (m.review && m.review.score));
      }
      // 消息总线应解释完整流水线（分析师/工程师现在全任务参与）
      const explain = c.events.some((e) => e.type === 'msg' && /分析师/.test(e.data.text || '') && /工程师/.test(e.data.text || ''));
      if (!explain) throw new Error('规划师应解释完整流水线（含分析师/工程师）');
    }
  },
  {
    name: '知识库自我进化：隔离语料副本中验证复盘写回 + 二次任务应用教训',
    fn: async () => {
      const fs = require('fs');
      const path = require('path');
      const os = require('os');
      const rag = require('../server/rag');
      const config = require('../server/config');
      const tmpCorpus = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthive-learn-'));
      const realCorpus = config.corpusDir;
      for (const f of fs.readdirSync(realCorpus)) {
        if (f.endsWith('.json')) fs.copyFileSync(path.join(realCorpus, f), path.join(tmpCorpus, f));
      }
      config.corpusDir = tmpCorpus;
      config.learnEnabled = true;
      try {
        const goal = '帮我写一份求职简历（进化验证）';
        const m1 = await runMission({ goal: goal, emit: function () { }, gate: false });
        const learnedFile = path.join(tmpCorpus, '_learned.json');
        if (!fs.existsSync(learnedFile)) throw new Error('_learned.json 应生成');
        const learned = JSON.parse(fs.readFileSync(learnedFile, 'utf8'));
        if (learned.length !== 1) throw new Error('同目标去重后应只有 1 条 learned，实际 ' + learned.length);
        if (typeof m1.appliedLessons !== 'number') throw new Error('appliedLessons 应为数字');
        // 二次任务：应检索到历史教训
        const c2 = collector();
        const m2 = await runMission({ goal: goal, emit: c2.emit, gate: false });
        if (m2.appliedLessons < 1) throw new Error('二次任务应应用历史教训，实际 ' + m2.appliedLessons);
        const announced = c2.events.some((e) => e.type === 'msg' && /自我进化闭环/.test(e.data.text || ''));
        if (!announced) throw new Error('应播报自我进化闭环');
      } finally {
        config.corpusDir = realCorpus;
        config.learnEnabled = false;
        rag.buildIndex();
      }
    }
  }
];
