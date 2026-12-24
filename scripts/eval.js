// 内置评测 harness：对标准目标集跑完整任务，输出评分对比报告（data/eval-report.md）。
// 用法：npm run eval（离线引擎模式；配置 LLM/本地模型后重跑即得大模型对照）
const fs = require('fs');
const path = require('path');
const tools = require('../server/tools');
const config = require('../server/config');
const { runMission } = require('../server/brain/orchestrator');

tools.setup();
// 评测隔离：不写真实任务档案、不写 learned 语料
config.tasksFile = require('path').join(require('os').tmpdir(), 'agenthive-eval-missions-' + process.pid + '.json');
config.learnEnabled = false;

const GOALS = [
  '写一份《2027年AI智能体技术趋势调研报告》',
  '对比分析：RAG 与长上下文该怎么选',
  '帮我写一份求职简历',
  '写一份季度工作总结'
];

(async () => {
  const rows = [];
  for (const goal of GOALS) {
    const m = await runMission({ goal, emit: function () { }, gate: false });
    rows.push({
      goal: goal,
      score: m.review ? m.review.score : null,
      chars: (m.report || '').length,
      steps: (m.plan || []).length,
      tools: (m.spans || []).length,
      ms: m.durationMs
    });
    console.log('✓ ' + goal + ' → 评分 ' + (m.review ? m.review.score : '-') + ' · ' + m.durationMs + 'ms');
  }

  let md = '# AgentHive 评测报告\n\n';
  md += '生成时间：' + new Date().toISOString() + '\n';
  md += '运行模式：' + (config.llm.enabled
    ? '大模型（' + (config.llm.source || 'cloud') + ' · ' + config.llm.model + '）'
    : '离线引擎（零依赖确定性模式）') + '\n\n';
  md += '| 目标 | 审校评分 | 报告字数 | 步骤 | 工具调用 | 耗时 |\n';
  md += '|---|---|---|---|---|---|\n';
  for (const r of rows) {
    md += '| ' + r.goal + ' | ' + r.score + ' | ' + r.chars + ' | ' + r.steps + ' | ' + r.tools + ' | ' + r.ms + 'ms |\n';
  }
  md += '\n> 评分为审校智能体五项清单打分（覆盖度/可视化/引用/结构/篇幅）；离线模式用于建立确定性基线，配置大模型后重跑即得对照组。\n';

  const out = path.join(__dirname, '..', 'data', 'eval-report.md');
  fs.writeFileSync(out, md);
  console.log('\n' + md);
  console.log('报告已写入 ' + out);
  process.exit(0);
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
