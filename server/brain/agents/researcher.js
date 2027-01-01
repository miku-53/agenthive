// 研究员：把步骤与目标展开成多路检索词 → 知识库 + 联网 → 产出带引用的研究笔记

const TOPIC_DICT = [
  { re: /简历|求职|应聘|resume/i, qs: ['简历 STAR 法则 量化成果', '简历 格式 规范 常见错误', '项目经历 写法 动词开头'] },
  { re: /方案书|策划案|提案|方案/, qs: ['方案书 结构 写法', '提案 论证 逻辑 对比'] },
  { re: /邮件|邀请函|通知稿/, qs: ['邮件 写作 结构 礼仪 BLUF'] },
  { re: /总结|复盘|汇报/, qs: ['工作总结 结构 数据 问题 计划', '复盘 方法 四步'] },
  { re: /演讲|发言稿|致辞|宣讲/, qs: ['演讲稿 结构 技巧 开场钩子'] },
  { re: /智能体|agent|agentic|协作|数字员工/i, qs: ['智能体 Agentic AI 自主行动 规划', '多智能体协作 A2A 协议', '智能体记忆系统'] },
  { re: /rag|检索增强|知识库/i, qs: ['RAG 检索增强生成 演进', '混合检索 向量数据库 重排', 'Agentic RAG 检索策略'] },
  { re: /趋势|展望|2027|未来/i, qs: ['2027 展望 智能体操作系统', '推理成本 下降 趋势', 'scaling law 下一阶段'] },
  { re: /安全|治理|监管|合规|幻觉|对齐/i, qs: ['越狱 红队 提示注入', '幻觉 抑制 溯源', 'AI 治理 监管 法案'] },
  { re: /成本|算力|芯片|模型/i, qs: ['推理成本 下降', 'AI 芯片 算力 HBM', '端侧小模型 本地智能'] },
  { re: /教育|学习/i, qs: ['教育 AI 导师 个性化'] },
  { re: /编程|代码|开发者|研发/i, qs: ['AI 编程 自主工程', '开发者 AI 辅助编码 数据'] },
  { re: /mcp|协议|工具/i, qs: ['MCP 协议 生态 Server'] },
  { re: /应用|行业|办公|机器人/i, qs: ['数字员工 办公自动化', '具身智能 机器人 VLA'] }
];

const config = require('../../config');
const llm = require('../llm');

function deriveQueries(goal, step, max = 3) {
  const text = goal + ' ' + step.title + ' ' + (step.detail || '');
  // 数据收集类步骤：专攻数据集条目（语料中的数据集条目文本短，普通查询排不进 Top-K）
  if (/数据|案例|图表|指标/.test(step.title + ' ' + (step.detail || ''))) {
    return ['数据集 数据 图表', '采用率 成本 指数 数据', 'MCP Server 生态 数据'];
  }
  const qs = [];
  for (const t of TOPIC_DICT) {
    if (t.re.test(text)) {
      for (const q of t.qs) {
        if (!qs.includes(q)) qs.push(q);
      }
    }
  }
  if (!qs.length) {
    qs.push('智能体 Agentic AI 自主行动 规划', 'RAG 检索增强生成 演进', 'MCP 协议 生态 Server');
  }
  return qs.slice(0, max);
}

function toBullets(text, cap = 3) {
  return String(text || '').split('\n')
    .map((l) => l.replace(/^-\s*/, '').trim())
    .filter(Boolean)
    .slice(0, cap);
}

async function execute(step, ctx) {
  const { mission, blackboard, emit, runTool } = ctx;
  const wideItem = step.item || null;
  let queries;
  if (wideItem) {
    // 广域研究：每个对象独立上下文 —— 只用对象名 + 词典中该对象主题的检索词
    queries = [wideItem];
    for (const t of TOPIC_DICT) {
      if (t.re.test(wideItem)) {
        for (const q of t.qs) {
          if (!queries.includes(q)) queries.push(q);
        }
      }
    }
    queries = queries.slice(0, 4);
  } else {
    queries = deriveQueries(mission.goal, step);
  }
  // 大模型查询扩展：配置了模型就用 LLM 生成检索词，失败回退词典（广域对象不走 LLM，保持隔离）
  if (config.llm.enabled && !wideItem) {
    try {
      const raw = await llm.chatOnce([
        { role: 'system', content: '你是检索查询规划员。针对任务目标输出 3 个中文检索词，JSON 数组格式 {"queries":["...","...","..."]}，覆盖方法论与范例。' },
        { role: 'user', content: '目标：' + mission.goal + '\n步骤：' + step.title }
      ], { json: true, temperature: 0.2 });
      const arr = JSON.parse(raw).queries;
      if (Array.isArray(arr) && arr.length) queries = arr.map(String).slice(0, 3);
    } catch (err) { /* 保持词典查询 */ }
  }
  emit('msg', { from: 'orchestrator', to: 'researcher', text: '请围绕「' + step.title + '」检索，建议关键词：' + queries.join(' / ') });

  const seen = new Map(); // entryId → note（本次步骤内去重）
  for (const q of queries) {
    const res = await runTool(step, 'knowledge_search', { query: q, k: 5 });
    if (res.ok) {
      for (const hit of res.result.hits || []) {
        if (!seen.has(hit.id)) seen.set(hit.id, hit);
      }
    }
  }

  // 展示「联网检索」能力（离线模式 web_search 自动回退内置语料并标注 simulated）
  const web = await runTool(step, 'web_search', { query: wideItem ? wideItem : mission.goal.slice(0, 60) + ' 最新进展' });
  let webSimulated = false;
  if (web.ok && web.result && Array.isArray(web.result.results)) {
    webSimulated = Boolean(web.result.simulated);
    for (const r of web.result.results.slice(0, 2)) {
      const key = 'web:' + r.title;
      if (![...seen.values()].some((h) => h.title === r.title)) {
        seen.set(key, {
          id: key,
          title: r.title,
          category: 'ecosystem',
          text: r.snippet,
          file: webSimulated ? 'web(模拟检索)' : 'web'
        });
      }
    }
  }

  const hits = [...seen.values()].slice(0, 8);
  const notes = hits.map((h) => {
    // 并行安全：普通任务用全局台账去重；广域研究每个对象独立成卡，允许同一资料服务不同对象
    if (!wideItem) {
      if (blackboard.knownEntries.has(h.id)) return null;
      blackboard.knownEntries.add(h.id);
    }
    blackboard.refCounter += 1;
    const note = {
      id: 'n' + blackboard.refCounter,
      agent: 'researcher',
      entryId: h.id,
      item: wideItem || undefined,
      title: h.title,
      category: h.category,
      bullets: toBullets(h.text),
      source: h.file + (h.date ? '（' + h.date + '）' : ''),
      data: h.data || null,
      ref: blackboard.refCounter
    };
    blackboard.notes.push(note);
    emit('note', note);
    return note;
  });

  emit('msg', {
    from: 'researcher',
    to: 'analyst',
    text: (wideItem ? '对象「' + wideItem + '」' : '')
      + (notes.length ? '已交付 ' + notes.length + ' 条研究笔记' : '知识库未命中该对象（诚实标注未覆盖）')
      + (webSimulated ? '（联网检索走的是内置语料模拟）' : '')
      + (notes.length ? '，其中 ' + notes.filter((n) => n.data).length + ' 条带数据集' : '') + '，请查收。'
  });
  return notes;
}

module.exports = { execute, deriveQueries };
