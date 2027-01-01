// 规划师：把目标拆解为步骤序列。
// 离线模式：意图识别 + 任务模板；大模型模式：JSON 模式规划，失败自动回退离线。
const { ROLES } = require('./roles');
const llm = require('./llm');
const config = require('../config');

const AGENT_KEYS = Object.keys(ROLES);

// 创作类工件识别：简历 / 方案书 / 邮件 / 总结 / 演讲稿
const ARTIFACT_NAMES = { resume: '简历', proposal: '方案书', email: '邮件', summary: '总结', speech: '演讲稿' };
const ARTIFACT_RULES = [
  { re: /简历|求职|应聘|resume/i, artifact: 'resume' },
  { re: /方案书|策划案|提案|写.{0,6}方案|做.{0,6}方案|拟.{0,6}方案/, artifact: 'proposal' },
  { re: /邮件|邀请函|通知稿/, artifact: 'email' },
  { re: /总结|复盘|汇报/, artifact: 'summary' },
  { re: /演讲|发言稿|致辞|宣讲稿/, artifact: 'speech' }
];

function detectArtifact(goal) {
  const g = String(goal || '');
  for (const r of ARTIFACT_RULES) {
    if (r.re.test(g)) return r.artifact;
  }
  return null;
}

function stepsOf(pairs) {
  return pairs.map(([agent, title, detail, group], i) => ({
    id: 's' + (i + 1), agent, title, detail, group: group || null
  }));
}

// ===== 广域并行研究（Wide Research，借鉴 Manus Wide Research）=====
// 从目标里解析出「一组对象」：如「分别调研 MCP、RAG、智能体、端侧小模型」
// → 每个对象派一名研究员（独立上下文）并行摸底 → 汇总对比表。
function parseWideItems(goal) {
  let g = String(goal || '').trim();
  if (!g) return [];
  const colon = Math.max(g.lastIndexOf('：'), g.lastIndexOf(':'));
  if (colon >= 0) g = g.slice(colon + 1);
  let parts = g.split(/[、，,；;\n]/).map((s) => s.trim()).filter(Boolean);
  parts = parts.map((s) => s.replace(/^(\d+[.、)）]|[①-⑳]|[-*•])\s*/, '').trim());
  if (parts.length) {
    parts[0] = parts[0]
      .replace(/^(?:(?:请|帮我|麻烦)\s*)*(?:(?:分别|逐一|一一|逐个|一起)\s*)*(?:(?:调研|研究|分析|了解|对比|评估|考察|梳理|看看|查查|查一下)\s*)*/, '')
      .trim();
  }
  parts = parts.map((s) => s.replace(/等[^，。；]*$/, '').trim()).filter(Boolean);
  parts = parts.filter((s, i) => parts.indexOf(s) === i); // 去重
  if (parts.length < 2 || parts.length > 12) return [];
  if (parts.some((s) => s.length > 24)) return [];
  return parts;
}

function detectWide(goal) {
  const g = String(goal || '');
  if (detectArtifact(g)) return null; // 创作类优先，不走广域
  const items = parseWideItems(g);
  if (items.length < 2) return null;
  const explicit = /分别|逐一|一一|逐个|每个|各个|所有|以下|这些|广域|批量|并行/.test(g);
  if (!explicit && items.length < 3) return null;
  return items;
}

function widePlan(items) {
  const steps = items.map((it, i) => ({
    id: 's' + (i + 1), agent: 'researcher', title: '并行·' + it,
    detail: '独立上下文研究：' + it, group: 1, item: it
  }));
  let n = steps.length;
  const push = (agent, title, detail, group) => {
    n += 1;
    steps.push({ id: 's' + n, agent, title, detail, group: group || null });
  };
  push('analyst', '广域覆盖图表', '按对象统计命中并生成覆盖度图表', 2);
  push('engineer', '数据校验', '用沙箱脚本校验研究中的数据集', 2);
  push('writer', '汇总对比报告', '对象总览对比表 + 逐个对象要点 + 图表');
  push('engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查');
  push('reviewer', '质量审校', '检查覆盖与对比维度并评分');
  return { intent: 'wide', artifact: null, wideItems: items, steps };
}

const TEMPLATES = [
  {
    intent: 'code',
    match: /代码|算法|验证|测试.*程序|算.*正确/,
    steps: () => stepsOf([
      ['engineer', '设计验证方案', '根据目标编写 JS 验证代码，在沙箱中运行并记录输出'],
      ['analyst', '整理验证数据', '把验证结果整理为可引用的数据点'],
      ['writer', '撰写说明', '按「问题-方法-验证结果-结论」结构成稿'],
      ['engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查'],
      ['reviewer', '质量审校', '检查来源、数据与结构完整性并评分']
    ])
  },
  {
    intent: 'compute',
    match: /计算|统计|预算|合计|平均|增长.*多少|多少.*增长/,
    steps: () => stepsOf([
      ['analyst', '收集相关数据集', '从研究笔记与语料中取出可用数据', 1],
      ['engineer', '沙箱计算', '编写 JS 统计脚本求和/均值/极值，计算器复核关键数值', 1],
      ['writer', '撰写结果说明', '给出计算过程、结果与解读'],
      ['engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查'],
      ['reviewer', '质量审校', '复核计算与表述']
    ])
  },
  {
    intent: 'compare',
    match: /对比|比较|区别|选型|评估|优劣/,
    steps: () => stepsOf([
      ['researcher', '对象A资料收集', '围绕对比对象A检索概念、特征与数据', 1],
      ['researcher', '对象B资料收集', '围绕对比对象B检索概念、特征与数据', 1],
      ['analyst', '对比分析', '归纳异同点，量化差异并可视化'],
      ['writer', '撰写对比报告', '按「对象-A-B-对比表-结论」结构成稿'],
      ['engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查'],
      ['reviewer', '质量审校', '检查对比维度是否对等、来源是否充分']
    ])
  },
  {
    intent: 'research',
    match: /调研|报告|综述|现状|趋势|分析|方案|规划/,
    steps: () => stepsOf([
      ['researcher', '主题研究', '检索核心概念、发展脉络与关键事实', 1],
      ['researcher', '数据与案例收集', '收集量化数据、行业案例与时间线', 1],
      ['analyst', '数据分析与可视化', '整理数据集，生成图表与关键指标', 2],
      ['engineer', '数据校验', '用沙箱脚本复核数据集的求和/均值/极值', 2],
      ['writer', '撰写报告', '按「摘要-现状-趋势-挑战-建议」结构成稿'],
      ['engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查'],
      ['reviewer', '质量审校', '检查来源、数据与结构完整性并评分']
    ])
  },
  {
    intent: 'general',
    match: /./,
    steps: () => stepsOf([
      ['researcher', '资料研究', '检索与目标相关的概念、事实与数据'],
      ['analyst', '观察图表', '检索覆盖度分布观察图（本任务执行画像）'],
      ['writer', '撰写成果', '按「背景-发现-建议」结构成稿'],
      ['engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查'],
      ['reviewer', '质量审校', '检查来源与结构并评分']
    ])
  }
];

function offlinePlan(goal) {
  const artifact = detectArtifact(goal);
  if (artifact) {
    return {
      intent: 'create',
      artifact,
      steps: stepsOf([
        ['researcher', '方法论与范例检索', '检索该类文书的结构规范与优秀范例'],
        ['analyst', '观察图表', '检索覆盖度分布观察图（本任务执行画像）'],
        ['writer', '按模板成稿', '按「规范速查 - 正文框架 - 自查清单」结构产出初稿'],
        ['engineer', '文档QA', '沙箱 lint：引用一致性 / 结构 / 占位符完整性检查'],
        ['reviewer', '规范质检', '检查结构、规范与引用完整性并评分']
      ])
    };
  }
  const wideItems = detectWide(goal);
  if (wideItems) return widePlan(wideItems);
  const tpl = TEMPLATES.find((t) => t.match.test(goal)) || TEMPLATES[TEMPLATES.length - 1];
  return { intent: tpl.intent, artifact: null, steps: tpl.steps() };
}

// 大模型规划：要求 JSON 输出并做严格校验，任何异常回退离线模板
async function llmPlan(goal) {
  const sys = '你是多智能体系统的规划师。可用角色：'
    + AGENT_KEYS.join('/') + '。'
    + '请把用户目标拆解为 3~6 个步骤，输出 JSON：{"intent":"research|compare|compute|code|general","steps":[{"agent":"角色","title":"步骤名","detail":"做什么"}]}。'
    + '第一个角色通常是 researcher，最后一步必须是 reviewer 做质量审校。';
  const raw = await llm.chatOnce([
    { role: 'system', content: sys },
    { role: 'user', content: '目标：' + goal }
  ], { json: true, temperature: 0.2 });
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.steps) || parsed.steps.length < 2) throw new Error('步骤过少');
  const steps = parsed.steps
    .filter((s) => AGENT_KEYS.includes(s.agent))
    .map((s, i) => ({
      id: 's' + (i + 1),
      agent: s.agent,
      title: String(s.title || '步骤' + (i + 1)).slice(0, 30),
      detail: String(s.detail || '').slice(0, 120)
    }));
  if (!steps.length) throw new Error('无有效步骤');
  return { intent: String(parsed.intent || 'general').slice(0, 20), steps };
}

async function makePlan(goal) {
  // 广域研究：扇出数量必须确定且可审计 —— 不走 LLM 规划，直接按对象列表并行派发
  const wideItems = detectWide(goal);
  if (wideItems) return widePlan(wideItems);
  let plan = null;
  if (config.llm.enabled) {
    try {
      plan = await llmPlan(goal);
    } catch (err) {
      // 回退离线规划（调用方会把 notice 展示出来）
    }
  }
  if (!plan) plan = offlinePlan(goal);
  if (!plan.artifact) plan.artifact = detectArtifact(goal);
  return plan;
}

module.exports = { makePlan, offlinePlan, detectArtifact, ARTIFACT_NAMES, parseWideItems, detectWide };
