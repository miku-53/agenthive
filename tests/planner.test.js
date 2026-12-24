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
  },
  {
    name: '简历目标 → create 模板 + resume 工件',
    fn: async () => {
      const p = planner.offlinePlan('帮我写一份求职简历');
      if (p.intent !== 'create') throw new Error('意图: ' + p.intent);
      if (p.artifact !== 'resume') throw new Error('工件: ' + p.artifact);
      if (p.steps[p.steps.length - 1].agent !== 'reviewer') throw new Error('末步应是审校');
      if (!p.steps.some((s) => s.agent === 'analyst')) throw new Error('分析师应参与');
      if (!p.steps.some((s) => s.agent === 'engineer')) throw new Error('工程师应参与');
    }
  },
  {
    name: '方案书 → proposal；调研报告不带工件',
    fn: async () => {
      const a = planner.offlinePlan('写一份项目方案书');
      if (a.artifact !== 'proposal') throw new Error('proposal 失败: ' + a.artifact);
      const b = planner.offlinePlan('写一份 AI 趋势调研报告');
      if (b.artifact !== null) throw new Error('调研不应带工件: ' + b.artifact);
      if (b.intent !== 'research') throw new Error('调研意图错误');
    }
  },
  {
    name: '总结 / 邮件 / 演讲 工件识别',
    fn: async () => {
      if (planner.offlinePlan('写一份季度工作总结').artifact !== 'summary') throw new Error('summary 失败');
      if (planner.offlinePlan('写一封邀请函邮件').artifact !== 'email') throw new Error('email 失败');
      if (planner.offlinePlan('准备 3 分钟获奖演讲稿').artifact !== 'speech') throw new Error('speech 失败');
    }
  }
];
