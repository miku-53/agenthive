// 中文同义词/别名扩展 —— 离线「语义抢救」。
// 零依赖约束下没有真 embedding，用 curated 同义词组做对称扩展：
// 查询侧与索引侧都扩展，别名与正名互达（LLM ↔ 大模型 ↔ 基座模型…）。
const GROUPS = [
  ['大模型', 'LLM', '语言模型', '基座模型', '模型'],
  ['智能体', 'Agent', '代理', 'AI Agent', '智能体团队', '数字员工'],
  ['成本', '价格', '贵', '便宜', '多少钱', '费用', '推理成本', '开销'],
  ['简历', 'CV', '履历', '求职材料', '应聘'],
  ['检索', '搜索', '召回', '查资料', '查询'],
  ['报告', '综述', '调研', '分析', '白皮书'],
  ['趋势', '前景', '未来', '走向', '动向'],
  ['安全', '对齐', '合规', '治理', '护栏'],
  ['编程', '代码', '开发', '工程', '写代码'],
  ['教育', '学习', '培训', '教学'],
  ['图表', '可视化', '画图', '曲线'],
  ['助手', '助理', 'Copilot', '副驾驶']
];

const ALIAS = new Map();
for (const group of GROUPS) {
  for (const term of group) {
    if (!ALIAS.has(term)) ALIAS.set(term, new Set());
    for (const other of group) {
      if (other !== term) ALIAS.get(term).add(other);
    }
  }
}

// 查询/文本中出现某词时，把同组其余词追加进去（去重、不重复追加已存在的）
function expandQuery(text) {
  const s = String(text || '');
  const extra = [];
  ALIAS.forEach(function (set, term) {
    if (s.indexOf(term) < 0) return;
    set.forEach(function (other) {
      if (s.indexOf(other) < 0 && extra.indexOf(other) < 0) extra.push(other);
    });
  });
  return extra.length ? s + ' ' + extra.join(' ') : s;
}

module.exports = { GROUPS, ALIAS, expandQuery };
