const planner = require('../server/brain/planner');

module.exports = [
  {
    name: '调研目标 → research 模板',
    fn: async () => {
      const p = planner.offlinePlan('写一份《AI智能体趋势调研报告》');
      if (p.intent !== 'research') throw new Error('意图错误: ' + p.intent);
      if (p.steps[p.steps.length - 1].agent !== 'reviewer') throw new Error('末步应是审校');
    }
  },
  {
    name: '对比目标 → compare 模板',
    fn: async () => {
      const p = planner.offlinePlan('对比分析 RAG 与长上下文的优劣');
      if (p.intent !== 'compare') throw new Error('意图错误: ' + p.intent);
    }
  },
  {
    name: '计算目标 → compute 模板（工程师参与）',
    fn: async () => {
      const p = planner.offlinePlan('统计这批数据的平均值并计算总和');
      if (p.intent !== 'compute') throw new Error('意图错误: ' + p.intent);
      if (!p.steps.some((s) => s.agent === 'engineer')) throw new Error('缺少工程师');
    }
  },
  {
    name: '代码目标 → code 模板',
    fn: async () => {
      const p = planner.offlinePlan('用代码验证斐波那契数列算法正确性');
      if (p.intent !== 'code') throw new Error('意图错误: ' + p.intent);
    }
  },
  {
    name: '任意目标都有合法步骤结构',
    fn: async () => {
      const p = planner.offlinePlan('随便聊聊今天的天气怎么样');
      if (p.intent !== 'general') throw new Error('意图错误: ' + p.intent);
      p.steps.forEach((s, i) => {
        if (s.id !== 's' + (i + 1)) throw new Error('步骤 ID 错误');
      });
    }
  }
];
