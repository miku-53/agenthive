// 智能体名册：前端流水线卡片与消息总线的统一角色定义
const ROLES = {
  planner: { key: 'planner', name: '规划师', emoji: '🗺️', color: '#5b8cff', intro: '把目标拆解为可执行步骤' },
  researcher: { key: 'researcher', name: '研究员', emoji: '🔍', color: '#38bdf8', intro: '检索知识库与网络，收集事实与数据' },
  analyst: { key: 'analyst', name: '分析师', emoji: '📊', color: '#3ecf8e', intro: '整理数据集，生成图表与关键指标' },
  engineer: { key: 'engineer', name: '工程师', emoji: '🛠️', color: '#f0a35e', intro: '在代码沙箱里验证计算与数据' },
  writer: { key: 'writer', name: '写手', emoji: '✍️', color: '#8b5cf6', intro: '把研究与分析组装成结构化报告' },
  reviewer: { key: 'reviewer', name: '审校', emoji: '✅', color: '#ef6a6a', intro: '按清单评审报告并给出改进项' }
};

function roster() {
  return Object.values(ROLES);
}

module.exports = { ROLES, roster };
