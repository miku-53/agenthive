// 编排器：任务入口。生成计划 → 逐角色执行（带轨迹追踪）→ 审校修复回路 → 归档。
const storage = require('../storage');
const config = require('../config');
const fs = require('fs');
const path = require('path');
const rag = require('../rag');
const registry = require('../tools/registry');
const planner = require('./planner');
const { ARTIFACT_NAMES } = require('./planner');
const { roster } = require('./roles');
const researcher = require('./agents/researcher');
const analyst = require('./agents/analyst');
const engineer = require('./agents/engineer');
const writer = require('./agents/writer');
const reviewer = require('./agents/reviewer');

const AGENTS = { researcher, analyst, engineer, writer, reviewer };

function roleName(key) {
  const r = roster().find((x) => x.key === key);
  return r ? r.name : key;
}

function summarizeTool(name, args, res) {
  switch (name) {
    case 'knowledge_search':
      return '检索「' + (args.query || '') + '」' + (res.ok ? '命中 ' + ((res.result.hits || []).length) + ' 条' : '失败：' + res.error);
    case 'web_search':
      return '联网搜索「' + (args.query || '') + '」' + (res.ok && res.result.simulated ? '（内置语料模拟）' : '');
    case 'calculator':
      return '计算 ' + (args.expr || '') + (res.ok ? ' = ' + res.result.value : '失败');
    case 'chart_maker':
      return '生成 ' + (args.type || 'bar') + ' 图「' + (args.title || '') + '」' + (res.ok ? '' : '失败：' + res.error);
    case 'code_sandbox':
      return '沙箱执行' + (args.purpose ? '（' + args.purpose + '）' : '') + (res.ok ? ' → ' + JSON.stringify(res.result.result).slice(0, 60) : '失败：' + res.error);
    case 'time_now':
      return '获取当前时间';
    default:
      return name;
  }
}

// 并发护栏：限制同时运行的任务数，多用户/多调用下不致资源耗尽
let runningCount = 0;
function getRunningCount() { return runningCount; }

async function runMission(opts) {
  const max = config.maxConcurrentMissions || 2;
  if (runningCount >= max) {
    const err = new Error('并发任务已满（最多 ' + max + ' 个），请稍后重试');
    err.code = 'CONCURRENT_FULL';
    throw err;
  }
  runningCount++;
  try {
    return await _runMission(opts);
  } finally {
    runningCount--;
  }
}

// 写教训到 learned 语料（立即重建索引，同进程可检索）
function writeLearned(entry) {
  if (!config.learnEnabled) return null;
  try {
    const file = path.join(config.corpusDir, '_learned.json');
    let arr = [];
    try { arr = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { arr = []; }
    if (!arr.some((e) => e.id === entry.id)) arr.push(entry);
    fs.writeFileSync(file, JSON.stringify(arr, null, 2));
    rag.buildIndex();
    return entry;
  } catch (err) {
    return null;
  }
}

async function _runMission({ goal, emit, gate }) {
  const started = Date.now();
  const mission = storage.createMission(goal);
  mission.mode = config.llm.enabled ? 'llm' : 'offline';

  // 记录总线消息与研究笔记到任务档案（历史回放可完整还原）
  const baseEmit = emit;
  emit = function (type, data) {
    if (type === 'msg' && mission.messages) mission.messages.push(data);
    else if (type === 'note' && mission.notes) mission.notes.push(data);
    baseEmit(type, data);
  };

  emit('mission', { id: mission.id, title: mission.title, goal, mode: mission.mode, agents: roster() });

  const blackboard = { notes: [], charts: [], insights: [], stats: [], calc: null, refCounter: 0, knownEntries: new Set() };
  let toolCalls = 0;

  const ctx = {
    mission,
    blackboard,
    emit,
    round: 1,
    runTool: async (step, name, args) => {
      toolCalls += 1;
      const res = await registry.call(name, args, { agent: step.agent });
      const span = {
        id: 'sp' + (mission.spans.length + 1),
        step: step.id,
        agent: step.agent,
        tool: name,
        args,
        ok: res.ok,
        durationMs: res.durationMs,
        summary: summarizeTool(name, args, res),
        at: Date.now() - started
      };
      mission.spans.push(span);
      emit('span', span);
      return res;
    }
  };

  // 1) 规划
  const plan = await planner.makePlan(goal);
  mission.plan = plan.steps;
  mission.artifact = plan.artifact || null;
  mission.intent = plan.intent;
  mission.wideItems = plan.wideItems || null;
  emit('plan', { intent: plan.intent, steps: plan.steps, wideItems: plan.wideItems || null });
  emit('msg', {
    from: 'planner',
    to: 'orchestrator',
    text: plan.intent === 'wide'
      ? '广域并行研究：' + plan.wideItems.length + ' 个对象各派一名研究员（独立上下文）并行摸底 → 分析师覆盖图表 → 写手汇总对比 → 工程师文档QA → 审校'
      : plan.artifact
      ? '任务类型：创作·' + (ARTIFACT_NAMES[plan.artifact] || plan.artifact)
        + ' → 研究员 → 分析师(观察图表) → 写手 → 工程师(文档QA) → 审校'
      : '任务拆解为 ' + plan.steps.length + ' 步：' + plan.steps.map((s) => s.title).join(' → ')
  });
  storage.persist(mission);

  // 2) 分组执行：group 相同且相邻的步骤并行（如 2 个研究员同时开工）
  const runs = [];
  for (const step of plan.steps) {
    const last = runs[runs.length - 1];
    if (step.group && last && last.group === step.group) last.steps.push(step);
    else runs.push({ group: step.group || null, steps: [step] });
  }

  for (const run of runs) {
    if (run.steps.length > 1) {
      emit('msg', {
        from: 'planner',
        to: '团队',
        text: '⚡ 并行执行：' + run.steps.map((s) => roleName(s.agent) + '·' + s.title).join(' ＋ ')
      });
    }

    // HITL 审批门：写手动笔前暂停，等用户确认或修改意见（config.hitlGate / runMission.gate）
    const gateOn = gate === undefined ? config.hitlGate : gate;
    if (gateOn && run.steps.some((s) => s.agent === 'writer')) {
      emit('gate', {
        missionId: mission.id,
        outline: plan.steps.map((s) => s.agent + '·' + s.title),
        artifact: mission.artifact,
        notes: blackboard.notes.length,
        charts: blackboard.charts.length
      });
      const decision = await new Promise((resolve) => {
        storage.setGateResolver(mission.id, (d) => { storage.takeGateResolver(mission.id); resolve(d); });
      });
      mission.userNotes = decision && decision.notes ? String(decision.notes).slice(0, 2000) : '';
      // 拒绝意见蒸馏为永久教训：改一次，以后同类任务自动生效
      if (!decision.approved && mission.userNotes) {
        const w = writeLearned({
          id: 'learned-hitl-' + mission.id,
          category: 'learned',
          title: '用户纠正：' + String(goal).slice(0, 40),
          tags: ['hitl', 'goal:' + String(goal).slice(0, 60)],
          text: '用户纠正意见（HITL）：' + mission.userNotes + '。后续同类任务须遵守该纠正，不再犯同样问题。'
        });
        if (w) {
          emit('msg', {
            from: 'orchestrator',
            to: '团队',
            text: '纠正意见已蒸馏为永久教训，后续同类任务会自动检索应用'
          });
        }
      }
      emit('msg', {
        from: 'orchestrator',
        to: 'writer',
        text: decision && decision.approved
          ? (mission.userNotes ? '用户已批准并附修改意见，写手请结合意见成稿' : '用户已批准大纲，写手开始成稿')
          : '用户未批准并给出修改意见，写手请按意见修订后成稿'
      });
    }

    await Promise.all(run.steps.map(async (step) => {
      const fn = AGENTS[step.agent];
      if (!fn) return;
      emit('agent', { key: step.agent, status: 'working' });
      try {
        await fn.execute(step, ctx);
      } catch (err) {
        emit('error', { message: roleName(step.agent) + '执行异常：' + err.message });
      }
      emit('agent', { key: step.agent, status: 'done' });
    }));
    storage.persist(mission);
  }

  // 自我进化闭环：统计本任务检索并应用的历史教训（learned 语料）
  mission.appliedLessons = blackboard.notes.filter((n) => n.category === 'learned').length;
  if (mission.appliedLessons > 0) {
    emit('msg', {
      from: 'reviewer',
      to: 'team',
      text: '自我进化闭环：本任务检索并应用了 ' + mission.appliedLessons + ' 条历史教训'
    });
  }

  // 3) 审校修复回路（最多一轮）：审校提出可修复项 → 对应角色修复 → 写手补章节 → 复审
  let review = mission.review;
  if (review && review.fix) {
    emit('agent', { key: review.fix.agent, status: 'working' });
    try {
      await AGENTS[review.fix.agent].execute(review.fix.step, ctx);
    } catch (err) { /* 修复失败不阻塞交付 */ }
    emit('agent', { key: review.fix.agent, status: 'done' });

    emit('agent', { key: 'writer', status: 'working' });
    await writer.appendSection(review.fix.step, ctx);
    emit('agent', { key: 'writer', status: 'done' });

    ctx.round = 2;
    emit('agent', { key: 'reviewer', status: 'working' });
    review = await reviewer.execute({ id: 'fix-review', agent: 'reviewer', title: '复审' }, ctx);
    emit('agent', { key: 'reviewer', status: 'done' });
    storage.persist(mission);
  }

  // 4) 归档交付
  // 3.5) 知识库自我进化：把任务复盘蒸馏写回语料（Voyager 式技能库）
  if (config.learnEnabled) try {
    const learnedFile = path.join(config.corpusDir, '_learned.json');
    let learned = [];
    try { learned = JSON.parse(fs.readFileSync(learnedFile, 'utf8')); } catch (e) { learned = []; }
    const key = String(goal).slice(0, 60);
    if (!learned.some((e) => Array.isArray(e.tags) && e.tags.indexOf('goal:' + key) >= 0)) {
      const improvements = mission.review && mission.review.improvements
        ? mission.review.improvements.join('；') : '无';
      learned.push({
        id: 'learned-' + (learned.length + 1),
        category: 'learned',
        title: '任务复盘：' + key,
        tags: ['goal:' + key, 'learned'],
        text: 'AgentHive 自动蒸馏的任务复盘：目标=' + key
          + '；流水线=' + mission.plan.map((s) => s.agent).join('→')
          + '；工具调用=' + mission.spans.length + ' 次'
          + '；审校评分=' + (mission.review ? mission.review.score : '-')
          + '；改进项=' + improvements
          + '。后续同类任务：研究员优先补充改进项涉及的知识，写手规避上述改进项。'
      });
      fs.writeFileSync(learnedFile, JSON.stringify(learned, null, 2));
      rag.buildIndex();
      emit('msg', {
        from: 'reviewer',
        to: 'knowledge base',
        text: '🧬 知识库自我进化 +1：任务复盘已蒸馏写回（类别 learned），累计 ' + learned.length + ' 条'
      });
    }
  } catch (err) {
    emit('error', { message: '知识写回失败：' + err.message });
  }

  mission.durationMs = Date.now() - started;
  mission.status = 'done';
  storage.persist(mission);
  emit('done', {
    missionId: mission.id,
    report: mission.report,
    stats: {
      durationMs: mission.durationMs,
      tools: toolCalls,
      spans: mission.spans.length,
      notes: blackboard.notes.length,
      charts: blackboard.charts.length,
      score: mission.review ? mission.review.score : null
    }
  });
  return mission;
}

module.exports = { runMission, getRunningCount };
