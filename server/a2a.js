// A2A（Agent2Agent）互操作：暴露代理卡 + 任务委托端点。
// 其他 agent 读到 /.well-known/agent.json 后即可把任务 POST 给 AgentHive 执行。
const { runMission } = require('./brain/orchestrator');
const { roster } = require('./brain/roles');
const config = require('./config');

function card() {
  return {
    name: 'AgentHive 群智蜂巢',
    description: '多智能体自主任务平台：规划/研究/分析/工程/写手/审校六角色协作，MCP 风格工具中心，全链路可观测。',
    url: 'http://localhost:' + config.port,
    version: '3.0.0',
    provider: { organization: 'AgentHive' },
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: true },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/markdown'],
    skills: [
      { id: 'research-report', name: '调研报告', description: '检索语料/网络，产出带引用与图表的研究报告' },
      { id: 'compare-analysis', name: '对比分析', description: '多对象检索对比，量化差异并给出选型建议' },
      { id: 'data-compute', name: '数据计算', description: '沙箱脚本 + 计算器精确核算统计量' },
      { id: 'create-artifact', name: '创作类文书', description: '简历/方案书/邮件/总结/演讲稿：规范速查+正文框架+自查清单' }
    ],
    agents: roster().map((r) => ({ key: r.key, name: r.name, emoji: r.emoji, intro: r.intro }))
  };
}

// 委托执行：同步跑完一个任务（离线模式秒级；大模型模式可能数十秒）
async function runTask(goal) {
  const messages = [];
  const emit = (type, data) => {
    if (type === 'msg') messages.push((data.from || '') + '→' + (data.to || '') + ': ' + (data.text || ''));
  };
  const mission = await runMission({ goal: String(goal), emit, gate: false });
  return {
    id: mission.id,
    status: mission.status,
    mode: mission.mode,
    artifact: mission.artifact,
    score: mission.review ? mission.review.score : null,
    durationMs: mission.durationMs,
    report: mission.report,
    messages
  };
}

module.exports = { card, runTask };
