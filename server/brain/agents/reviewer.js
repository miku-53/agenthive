// 审校：五项清单检查 + 打分；发现可离线修复的问题时向编排器提出「修复回路」
async function execute(step, ctx) {
  const { mission, blackboard, emit } = ctx;
  const report = mission.report || '';

  const checks = [
    {
      name: '研究覆盖度',
      pass: blackboard.notes.length >= 4,
      note: '研究笔记 ' + blackboard.notes.length + ' 条' + (blackboard.notes.length >= 4 ? '，覆盖充分' : '（建议 ≥4 条）')
    },
    {
      name: '数据可视化',
      pass: mission.artifact ? true : blackboard.charts.length >= 1,
      note: mission.artifact
        ? '创作类任务（' + mission.artifact + '）无数据集，免检'
        : (blackboard.charts.length
          ? '已嵌入 ' + blackboard.charts.length + ' 张图表'
          : (blackboard.notes.some((n) => n.data && n.data.length >= 2) ? '缺少图表，而研究材料中存在可用数据集' : '缺少图表（本轮研究未发现结构化数据集）'))
    },
    {
      name: '引用溯源',
      pass: blackboard.notes.filter((n) => n.ref).length >= 3,
      note: '报告含 ' + blackboard.notes.length + ' 条编号引用'
    },
    {
      name: '结构完整',
      pass: (/## 摘要/.test(report) || !!mission.artifact) && /## 参考/.test(report),
      note: '摘要或工件正文 / 参考资料结构' + ((/## 摘要/.test(report) || !!mission.artifact) && /## 参考/.test(report) ? '完整' : '缺失')
    },
    {
      name: '篇幅适中',
      pass: report.length >= 600,
      note: '约 ' + report.length + ' 字'
    },
    {
      name: '覆盖广度',
      pass: new Set(blackboard.notes.map((n) => n.category)).size >= 3,
      note: '横跨 ' + new Set(blackboard.notes.map((n) => n.category)).size + ' 个主题域（要求 ≥3）'
    },
    {
      name: '引用密度',
      pass: blackboard.notes.filter((n) => n.ref).length >= 5,
      note: '编号引用 ' + blackboard.notes.filter((n) => n.ref).length + ' 条（要求 ≥5）'
    },
    {
      name: '文档QA',
      pass: !blackboard.lint || blackboard.lint.every((c) => c.pass),
      note: blackboard.lint
        ? '工程师沙箱 lint ' + blackboard.lint.filter((c) => c.pass).length + '/' + blackboard.lint.length + ' 通过'
        : '本轮无文档QA步骤（不计为不通过）'
    }
  ];

  const passes = checks.filter((c) => c.pass).length;
  const score = Math.min(100, 60 + passes * 8);
  const improvements = checks.filter((c) => !c.pass).map((c) => c.name + '：' + c.note);

  const review = {
    score,
    checks,
    improvements,
    round: ctx.round || 1
  };

  // 可修复项：缺图表但语料里有数据集 → 请求补充图表（编排器执行修复回路）
  if (blackboard.charts.length === 0 && blackboard.notes.some((n) => n.data && n.data.length >= 2)) {
    review.fix = {
      agent: 'analyst',
      step: { id: 'fix-1', agent: 'analyst', title: '补充数据图表', detail: '为研究笔记中的数据集生成图表' }
    };
  }

  mission.review = review;
  emit('review', review);
  emit('msg', {
    from: 'reviewer',
    to: 'orchestrator',
    text: '评审完成：' + score + ' 分。' + (improvements.length ? '改进项：' + improvements.join('；') : '全部检查项通过，可交付。')
  });
  return review;
}

module.exports = { execute };
