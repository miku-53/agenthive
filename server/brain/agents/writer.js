// 写手：把黑板上的研究笔记、图表、洞察、校验结果组装成结构化 Markdown 报告。
// 分节流式输出（chunk 事件）；大模型模式下摘要与结论由 LLM 润色。
const config = require('../../config');
const llm = require('../llm');

const CAT_HEADINGS = {
  agents: '智能体技术',
  rag: '检索增强生成（RAG）',
  models: '模型与算力',
  safety: '安全与治理',
  applications: '行业应用',
  ecosystem: '生态与趋势'
};
const CAT_ORDER = ['agents', 'rag', 'models', 'safety', 'applications', 'ecosystem'];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function stream(ctx, text) {
  ctx.emit('chunk', { text });
  await sleep(50);
}

function clip(s, n) {
  s = String(s || '').trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function topInsightLine(blackboard) {
  if (blackboard.insights.length) return '**关键洞察**：' + blackboard.insights[0];
  if (blackboard.notes.length) return '**关键发现**：' + clip(blackboard.notes[0].title + '——' + blackboard.notes[0].bullets.join('；'), 120);
  return '**关键发现**：暂无（研究覆盖不足，见审校意见）';
}

async function execute(step, ctx) {
  const { mission, blackboard, emit, runTool } = ctx;
  const goal = mission.goal;
  const title = clip(goal, 40);

  const time = await runTool(step, 'time_now', {});
  const dateStr = time.ok ? time.result.zh : new Date().toLocaleString('zh-CN', { hour12: false });
  const modeLabel = mission.mode === 'llm' ? '大模型在线增强' : '离线演示（内置语料引擎）';

  const tools = [...new Set(mission.spans.map((s) => s.tool))];
  const cats = [...new Set(blackboard.notes.map((n) => n.category))];
  const parts = [];

  parts.push('# ' + title);
  parts.push('');
  parts.push('> 本报告由 **AgentHive 多智能体团队**自主完成 · ' + dateStr + ' · ' + modeLabel);
  parts.push('');

  // 摘要（大模型模式下用 LLM 流式润色）
  let summaryLines = [
    '**任务目标**：' + goal,
    '**研究覆盖**：' + blackboard.notes.length + ' 条来源笔记，横跨 ' + cats.length + ' 个主题领域' + (blackboard.charts.length ? '，含 ' + blackboard.charts.length + ' 个数据集可视化' : ''),
    topInsightLine(blackboard)
  ];
  parts.push('## 摘要', '');
  if (config.llm.enabled) {
    try {
      const polished = await llm.chatStream([
        { role: 'system', content: '你是科技报告写手。用简体中文把要点润色成 3 条摘要（每条以 - 开头，保留数字），不要输出其他内容。' },
        { role: 'user', content: summaryLines.join('\n') }
      ], { onDelta: (t) => emit('chunk', { text: t }) });
      summaryLines = polished.split('\n').filter((l) => l.trim().startsWith('-')).slice(0, 3);
      for (const l of summaryLines) parts.push(l);
    } catch (err) {
      for (const l of summaryLines) parts.push('- ' + l);
    }
  } else {
    for (const l of summaryLines) parts.push('- ' + l);
  }
  parts.push('');

  for (const p of parts.splice(0)) {
    mission.report += p + '\n';
    await stream(ctx, p + '\n');
  }

  // 一、研究范围与方法
  let sec = '## 一、研究范围与方法\n\n'
    + '- **团队流水线**：规划师拆解任务 → 研究员检索 → 分析师可视化 → 工程师沙箱校验 → 写手成稿 → 审校评分\n'
    + '- **调用工具**：' + (tools.length ? tools.join('、') : 'knowledge_search') + '\n'
    + '- **数据口径**：本报告数据为内置语料中的示意数据，正式发布前请替换为官方来源\n\n';
  mission.report += sec;
  await stream(ctx, sec);

  // 二、核心发现
  sec = '## 二、核心发现\n\n';
  for (const cat of CAT_ORDER) {
    const ns = blackboard.notes.filter((n) => n.category === cat);
    if (!ns.length) continue;
    sec += '### ' + (CAT_HEADINGS[cat] || cat) + '\n\n';
    for (const n of ns) {
      sec += '- **' + n.title + '**' + (n.data ? '（含数据集）' : '') + '：' + clip(n.bullets.join('；'), 160) + ' [' + n.ref + ']\n';
    }
    sec += '\n';
  }
  mission.report += sec;
  await stream(ctx, sec);

  // 三、数据与图表
  if (blackboard.charts.length || blackboard.calc || blackboard.stats.length) {
    sec = '## 三、数据与图表\n\n';
    blackboard.reportCharts = blackboard.reportCharts || new Set();
    for (const c of blackboard.charts) {
      sec += '**' + c.title + '**' + (c.unit ? '（' + c.unit + '）' : '') + '\n\n{{chart:' + c.id + '}}\n\n';
      blackboard.reportCharts.add(c.id);
    }
    for (const ins of blackboard.insights) sec += '- ' + ins + '\n';
    if (blackboard.insights.length) sec += '\n';
    if (blackboard.calc) sec += '**计算复核**：' + blackboard.calc.expr + ' = **' + blackboard.calc.value + '**\n\n';
    for (const s of blackboard.stats) {
      sec += '**沙箱校验 · ' + s.source + '**：共 ' + s.result.count + ' 项，合计 ' + s.result.sum + '，均值 ' + s.result.avg + '，极值 ' + s.result.min + '~' + s.result.max + '\n\n';
    }
    mission.report += sec;
    await stream(ctx, sec);
  }

  // 四、结论与建议（大模型模式下由 LLM 生成）
  let conclusion = null;
  if (config.llm.enabled) {
    try {
      const noteText = blackboard.notes.map((n) => n.title + '：' + clip(n.bullets.join('；'), 100)).join('\n');
      conclusion = await llm.chatStream([
        { role: 'system', content: '你是报告主笔。基于给定材料写「结论与建议」：3 条结论 + 3 条建议，用 - 开头，简体中文，保留数字，不要输出其他内容。' },
        { role: 'user', content: '目标：' + goal + '\n材料：\n' + noteText }
      ], { onDelta: (t) => emit('chunk', { text: t }) });
    } catch (err) { /* 回退离线结论 */ }
  }
  if (!conclusion) {
    const outlook = blackboard.notes.find((n) => /展望|趋势|建议/.test(n.title));
    conclusion = [
      '- **总体判断**：围绕「' + clip(goal, 30) + '」的研究显示，相关方向正处于快速演进期，技术与生态双轮驱动。',
      '- **核心趋势**：' + clip(outlook ? outlook.bullets.join('；') : '智能体、检索增强与协议标准化是当前三条主线。', 120),
      '- **落地建议**：先在小场景完成「检索-工具-评测」闭环，再逐步扩大权限与范围；全程保留可追溯引用。'
    ].join('\n');
  }
  sec = '## 四、结论与建议\n\n' + conclusion.trim() + '\n\n';
  mission.report += sec;
  await stream(ctx, sec);

  // 参考资料
  sec = '## 参考资料\n\n';
  for (const n of blackboard.notes) {
    sec += '[' + n.ref + '] ' + n.title + ' — ' + n.source + '\n';
  }
  mission.report += sec;
  await stream(ctx, sec);

  emit('artifact', { id: 'report', kind: 'report', name: '报告.md', chars: mission.report.length });
  emit('msg', {
    from: 'writer',
    to: 'reviewer',
    text: '报告初稿完成：' + blackboard.notes.length + ' 条引用、' + blackboard.charts.length + ' 张图表、约 ' + mission.report.length + ' 字，请按清单审校。'
  });
}

// 审校回路的补充章节：把尚未嵌入报告的图表补进「补充」一节
async function appendSection(step, ctx) {
  const { mission, blackboard, emit } = ctx;
  const pending = blackboard.charts.filter((c) => !(blackboard.reportCharts && blackboard.reportCharts.has(c.id)));
  if (!pending.length) return;
  let sec = '## 补充：数据图表（审校回路）\n\n';
  blackboard.reportCharts = blackboard.reportCharts || new Set();
  for (const c of pending) {
    sec += '**' + c.title + '**' + (c.unit ? '（' + c.unit + '）' : '') + '\n\n{{chart:' + c.id + '}}\n\n';
    blackboard.reportCharts.add(c.id);
  }
  mission.report += sec;
  emit('chunk', { text: sec });
  emit('msg', { from: 'writer', to: 'reviewer', text: '已按审校意见补充 ' + pending.length + ' 张图表，请复审。' });
}

module.exports = { execute, appendSection };
