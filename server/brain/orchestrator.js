// 编排器：任务入口。生成计划 → 逐角色执行（带轨迹追踪）→ 审校修复回路 → 归档。
const storage = require('../storage');
const config = require('../config');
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

async function runMission({ goal, emit }) {
  const started = Date.now();
  const mission = storage.createMission(goal);
  mission.mode = config.llm.enabled ? 'llm' : 'offline';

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
  emit('plan', { intent: plan.intent, steps: plan.steps });
  emit('msg', {
    from: 'planner',
    to: 'orchestrator',
    text: plan.artifact
      ? '任务类型：创作·' + (ARTIFACT_NAMES[plan.artifact] || plan.artifact)
        + ' → 研究员(方法检索) → 写手(模板成稿) → 审校(规范质检)；本任务无数据集，分析师/工程师不介入'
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

module.exports = { runMission };
