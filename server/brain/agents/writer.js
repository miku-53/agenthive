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
  ecosystem: '生态与趋势',
  writing: '写作方法论'
};
const CAT_ORDER = ['agents', 'rag', 'models', 'safety', 'applications', 'ecosystem', 'writing'];

// ---- 创作类工件：标题 / 正文框架 / 自查清单 ----
const ARTIFACT_TITLES = { resume: '简历', proposal: '方案书', email: '邮件', summary: '总结', speech: '演讲稿' };

const ARTIFACT_BODIES = {
  resume: [
    '**基本信息**：姓名｜电话｜邮箱｜求职意向：［填写］',
    '**教育经历**：［学校｜专业｜学历｜起止时间］（倒序排列）',
    '**实习 / 项目经历**（每段 2-3 条，STAR 法则 + 量化）：',
    '- ［公司 / 项目｜职位｜起止时间］',
    '  - 情境 / 任务 (S/T)：［业务场景与你要解决的问题］',
    '  - 行动 (A)：［动词开头：主导 / 搭建 / 优化 / 推动…］',
    '  - 结果 (R)：［量化数字：提升 X% / 覆盖 X 人 / 节省 X 小时］',
    '**专业技能**：［按 精通 / 熟练 / 了解 分层，只写能当场证会的］',
    '**自我评价**：［2-3 条，对齐目标岗位 JD，拒绝空话］'
  ],
  proposal: [
    '**背景与问题**：［现状、痛点、为什么现在要做］',
    '**目标与衡量指标**：［可验收的数字目标，如 上线后 NPS ≥ 40］',
    '**备选方案对比**：［至少两个方案 × 成本 / 风险 / 周期 三维对比表］',
    '**推荐方案与理由**：［结论先行，再给论据］',
    '**风险与预案**：［每条风险配一个可执行的预案］',
    '**里程碑与预算**：［阶段 / 交付物 / 负责人 / 费用］'
  ],
  email: [
    '**主题行**：［一句话：事项 + 截止时间，如「请于 1/15 前确认 Q1 预算」］',
    '**称呼**：［收件人 + 职务］',
    '**结论先行 (BLUF)**：［第一段直接说请求或结论］',
    '**要点列表**：［背景 / 依据 / 附件说明，每条一行］',
    '**行动请求**：［请于 X 月 X 日 X 点前 回复 / 确认 / 审批］',
    '**署名**：［姓名 + 部门 + 联系方式］'
  ],
  summary: [
    '**总体结论**：［一句话概括本周期表现与最大变化］',
    '**主要成果**：［全部数据化：完成 X、提升 Y%、节省 Z 人天］',
    '**问题与不足**：［写现象 + 影响，不写借口］',
    '**原因分析**：［每条问题追到可改变的原因层］',
    '**下一步计划**：［事项 / 责任人 / 截止时间 三要素齐全］'
  ],
  speech: [
    '**开场钩子（30 秒）**：［一个问题 / 一个小故事 / 一个反直觉数据］',
    '**主体三点**：［每点 = 观点 + 故事或数据 + 一句小结］',
    '**收尾金句**：［可被引用的一句话］',
    '**行动号召**：［听完后希望大家立刻做的一件事］',
    '**字数核对**：［按 200 字/分钟 核：3 分钟 ≈ 600 字］'
  ]
};

const ARTIFACT_CHECKLISTS = {
  resume: ['一页以内（应届）', '导出 PDF，命名「姓名-岗位-学校」', '每条经历动词开头且有量化结果', '通读查错别字（一票否决项）', '联系方式真实可达'],
  proposal: ['目标可衡量（有数字）', '至少两个备选方案并对比', '风险有可执行预案', '里程碑与预算对齐'],
  email: ['主题行含事项 + 截止时间', '结论先行（BLUF）', '一封邮件只办一件事', '附件在正文提及'],
  summary: ['成果全部数据化', '问题写原因不写借口', '下一步有计划有责任人', '不报喜藏忧'],
  speech: ['开场 30 秒内有钩子', '主体只讲 3 点', '每点有故事或数据支撑', '结尾有金句 + 行动号召', '按 200 字/分钟核字数']
};

// 示例驱动半成品稿：离线无模型时，给「可直接替换」的示例句，而非空框架
const ARTIFACT_EXAMPLES = {
  resume: [
    '示例·项目经历：主导检索模块改造（S/T：报告检索延迟 3s），实现 BM25 倒排索引 + 同义词扩展（A），延迟降至 0.4s、命中率 +22%（R）。',
    '示例·技能：精通 Node.js 与原生前端；熟悉 BM25 / RRF 混合检索、MCP 协议；能独立阅读并修改 agent 编排框架。'
  ],
  proposal: [
    '示例·目标：上线后检索命中率 ≥ 85%、P95 延迟 ≤ 800ms（可验收数字）。',
    '示例·对比：方案A 自建倒排索引（成本低/周期长） vs 方案B 接向量服务（周期短/依赖外部）—— 推荐 A，理由附后。'
  ],
  summary: [
    '示例·成果：本季度完成 3 个模块上线，检索命中率 +22%，报告生成耗时下降 60%（数据化）。',
    '示例·下一步：Q2 完成向量检索适配（责任人：本人，截止 4/30）。'
  ],
  email: [
    '示例·主题行：请于 1/15 前确认 Q1 检索模块预算。',
    '示例·BLUF 首段：申请 Q1 预算 2 万元用于向量检索适配，附报价单；盼 1/15 前批复。'
  ],
  speech: [
    '示例·钩子：「三年前我们问 AI 能不能写代码，今天问它能不能做完整个项目。」',
    '示例·三点主体：① 编排取代单模型；② 评测取代感觉；③ 进化取代静态。每点配一个数据。'
  ]
};

// 创作类工件渲染：规范速查（真实检索）→ 正文框架（占位引导）→ 自查清单 → 参考资料
async function renderArtifact(ctx, meta) {
  const { mission, blackboard, emit } = ctx;
  const artifact = mission.artifact;
  const name = ARTIFACT_TITLES[artifact] || artifact;
  const notes = blackboard.notes.slice(0, 5);
  const lines = [];
  lines.push('# ' + clip(mission.goal, 40) + '（' + name + ' · 初稿框架）');
  lines.push('');
  lines.push('> 由 **AgentHive 多智能体团队**完成 · ' + meta.dateStr + ' · ' + meta.modeLabel);
  lines.push('');
  lines.push('## 一、写作规范速查（来自知识库）');
  lines.push('');
  if (!notes.length) lines.push('- （暂无检索结果）');
  for (const n of notes) {
    lines.push('- **' + n.title + '**：' + clip(n.bullets.join('；'), 150) + ' [' + n.ref + ']');
  }
  lines.push('');
  lines.push('## 二、' + name + '正文框架（占位符需替换）');
  lines.push('');
  for (const l of (ARTIFACT_BODIES[artifact] || ARTIFACT_BODIES.resume)) lines.push(l);
  const examples = ARTIFACT_EXAMPLES[artifact] || ARTIFACT_EXAMPLES.resume;
  if (examples.length) {
    lines.push('');
    lines.push('### 示例句（可直接替换为你的真实内容）');
    lines.push('');
    for (const ex of examples) lines.push('- ' + ex);
  }
  lines.push('');
  lines.push('## 三、提交前自查清单');
  lines.push('');
  for (const c of (ARTIFACT_CHECKLISTS[artifact] || ARTIFACT_CHECKLISTS.resume)) lines.push('- [ ] ' + c);
  lines.push('');
  lines.push('## 参考资料');
  lines.push('');
  if (!notes.length) lines.push('- （暂无）');
  for (const n of notes) lines.push('[' + n.ref + '] ' + n.title + ' — ' + n.source);

  // 大模型起草：配置了模型就直接成稿（流式），离线/失败回退模板骨架
  let drafted = false;
  if (config.llm.enabled) {
    try {
      const noteText = notes.map((n) => n.title + '：' + n.bullets.join('；')).join('\n') || '（暂无）';
      await llm.chatStream([
        {
          role: 'system',
          content: '你是资深' + name + '写手。根据用户目标与写作规范，直接起草一份完整' + name
            + '（Markdown，含小节标题，600-1200 字）。个人/项目信息用［占位］并附一句填写提示。'
            + (mission.userNotes ? '必须融入用户修改意见。' : '')
        },
        {
          role: 'user',
          content: '目标：' + mission.goal
            + '\n写作规范：\n' + noteText
            + '\n自查清单：' + (ARTIFACT_CHECKLISTS[artifact] || []).join('；')
            + (mission.userNotes ? '\n用户修改意见：' + mission.userNotes : '')
        }
      ], {
        onDelta: (t) => { mission.report += t; emit('chunk', { text: t }); }
      });
      drafted = mission.report.length > 200;
    } catch (err) {
      drafted = false;
    }
  }

  if (drafted) {
    mission.report += '\n\n';
    await stream(ctx, '\n\n');
  } else {
    const warn = '> ⚠ 离线模板模式：结构、规范与方法论真实可用，**个人 / 项目内容需你填写**；配置大模型后可自动润色成稿。'
      + (!notes.length ? '\n> ⚠ 知识库未检索到相关方法论，以下为通用模板。' : '');
    mission.report += warn + '\n\n';
    await stream(ctx, warn + '\n\n');
    for (const l of lines) {
      mission.report += l + '\n';
      await stream(ctx, l + '\n');
    }
  }

  const tail = [];
  tail.push('## 提交前自查清单');
  tail.push('');
  for (const c of (ARTIFACT_CHECKLISTS[artifact] || ARTIFACT_CHECKLISTS.resume)) tail.push('- [ ] ' + c);
  if (mission.userNotes) {
    tail.push('');
    tail.push('## 用户修改意见（HITL）');
    tail.push('');
    tail.push('- ' + mission.userNotes);
  }
  tail.push('');
  tail.push('## 参考资料');
  tail.push('');
  if (!notes.length) tail.push('- （暂无）');
  for (const n of notes) tail.push('[' + n.ref + '] ' + n.title + ' — ' + n.source);
  for (const l of tail) {
    mission.report += l + '\n';
    await stream(ctx, l + '\n');
  }
  emit('artifact', { id: 'report', kind: 'report', name: name + '.md', chars: mission.report.length });
  emit('msg', {
    from: 'writer',
    to: 'reviewer',
    text: (drafted ? name + '初稿（大模型起草）' : name + '初稿框架（离线模板）') + '完成，含规范速查 ' + notes.length + ' 条与自查清单，请按清单审校。'
  });
}

// 广域并行研究汇总报告：对象总览对比表 + 逐个对象卡 + 图表 + 参考资料
async function renderWide(ctx, meta) {
  const { mission, blackboard, emit } = ctx;
  const items = mission.wideItems || [];
  const notes = blackboard.notes;
  const byItem = (it) => notes.filter((n) => n.item === it);
  const covered = items.filter((it) => byItem(it).length > 0);
  const lines = [];

  lines.push('# 广域并行研究报告：' + clip(mission.goal, 40));
  lines.push('');
  lines.push('> 由 **AgentHive 多智能体团队**完成 · ' + meta.dateStr + ' · ' + meta.modeLabel
    + ' · 广域并行研究（' + items.length + ' 个对象，各自独立上下文）');
  lines.push('');
  lines.push('## 摘要');
  lines.push('');
  lines.push('- **研究对象（' + items.length + '）**：' + items.join('、'));
  lines.push('- **覆盖情况**：' + covered.length + '/' + items.length + ' 个对象在知识库中命中资料'
    + (covered.length < items.length ? '；未覆盖对象已在总览表中如实标注' : ''));
  lines.push('- **并行方式**：每个对象一名研究员独立检索、互不污染上下文，由写手汇总为对比总览');
  lines.push('');
  lines.push('## 对象总览');
  lines.push('');
  lines.push('| 对象 | 覆盖 | 核心要点 | 来源 |');
  lines.push('|---|---|---|---|');
  for (const it of items) {
    const ns = byItem(it);
    if (!ns.length) {
      lines.push('| **' + it + '** | 未覆盖 | 知识库未检索到资料 | — |');
      continue;
    }
    const key = clip(ns.filter((n) => !n.data).map((n) => n.bullets[0] || n.title).join('；') || ns[0].title, 70)
      .replace(/\|/g, '\\|');
    lines.push('| **' + it + '** | ' + ns.length + ' 条笔记 | ' + key + ' | '
      + ns.slice(0, 3).map((n) => '[' + n.ref + ']').join(' ') + ' |');
  }
  lines.push('');
  lines.push('## 逐个对象');
  for (const it of items) {
    lines.push('');
    lines.push('### ' + it);
    lines.push('');
    const ns = byItem(it);
    if (!ns.length) {
      lines.push('- 知识库中未检索到「' + it + '」的相关资料，本对象暂无结论（不臆造）。');
      continue;
    }
    for (const n of ns.slice(0, 4)) {
      lines.push('- **' + n.title + '**：' + clip(n.bullets.join('；'), 130) + ' [' + n.ref + ']');
    }
  }
  lines.push('');
  if (blackboard.charts.length) {
    lines.push('## 图表');
    lines.push('');
    for (const c of blackboard.charts) {
      lines.push('**' + c.title + '**' + (c.unit ? '（' + c.unit + '）' : ''));
      lines.push('');
      lines.push('{{chart:' + c.id + '}}');
      lines.push('');
    }
  }
  lines.push('## 方法与口径');
  lines.push('');
  lines.push('- 每个对象由独立研究员并行检索（知识库 + 联网检索），各自成卡后再统一汇总。');
  lines.push('- 覆盖不足的对象已如实标注「未覆盖」，不填充臆测内容。');
  lines.push('');
  lines.push('## 参考资料');
  lines.push('');
  const listed = new Set();
  for (const n of notes) {
    if (listed.has(n.ref)) continue;
    listed.add(n.ref);
    lines.push('[' + n.ref + '] ' + n.title + ' — ' + n.source);
  }
  for (const l of lines) {
    mission.report += l + '\n';
    await stream(ctx, l + '\n');
  }
  emit('artifact', { id: 'report', kind: 'report', name: '广域研究报告.md', chars: mission.report.length });
  emit('msg', {
    from: 'writer',
    to: 'reviewer',
    text: '广域报告完成：' + items.length + ' 个对象（覆盖 ' + covered.length + '）、总览对比表 + 逐个对象要点 + '
      + blackboard.charts.length + ' 张图表，请审校。'
  });
}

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

  // 创作类任务：走工件渲染器，不套研究报告骨架
  if (mission.artifact && ARTIFACT_BODIES[mission.artifact]) {
    await renderArtifact(ctx, { dateStr, modeLabel });
    return;
  }

  // 广域并行研究：对象总览对比表
  if (mission.intent === 'wide' && Array.isArray(mission.wideItems) && mission.wideItems.length) {
    await renderWide(ctx, { dateStr, modeLabel });
    return;
  }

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
  // 相关性闸门：检索不到相关内容时诚实声明，不许拿无关内容硬拼
  if (!blackboard.notes.length) {
    summaryLines.splice(1, 0, '**覆盖警告**：知识库未检索到与目标相关的内容，以下为通用结构初稿；建议配置大模型或补充语料后再正式使用。');
  }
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

  // 用户修改意见（HITL 审批门产物）
  if (mission.userNotes) {
    sec = '## 用户修改意见（HITL）\n\n- ' + mission.userNotes + '\n\n';
    mission.report += sec;
    await stream(ctx, sec);
  }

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
