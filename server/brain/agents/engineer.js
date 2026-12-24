// 工程师：编写 JS 统计脚本在沙箱中校验数据集；目标含数学表达式时用计算器精确计算
async function execute(step, ctx) {
  const { mission, blackboard, emit, runTool } = ctx;

  // 文档 QA 分支：在沙箱里对成稿做 lint（引用一致性/结构/占位符/图表残留/篇幅）
  if (/文档QA/i.test(step.title || '')) {
    const res = await runTool(step, 'code_sandbox', {
      code: lintCode(mission.report || ''),
      purpose: '文档 QA lint：引用 / 结构 / 占位符完整性'
    });
    blackboard.lint = res.ok && Array.isArray(res.result.result) ? res.result.result : null;
    emit('artifact', {
      id: 'lint-1',
      kind: 'data',
      name: '文档 QA 结果',
      content: { checks: blackboard.lint, logs: res.result && res.result.logs }
    });
    const fails = (blackboard.lint || []).filter((c) => !c.pass);
    emit('msg', {
      from: 'engineer',
      to: 'reviewer',
      text: blackboard.lint
        ? (fails.length
          ? '文档 QA：' + fails.length + ' 项未过（' + fails.map((f) => f.check).join('、') + '），请审校按清单处理'
          : '文档 QA 全过（' + blackboard.lint.length + ' 项检查）')
        : '文档 QA 执行失败：' + res.error
    });
    return;
  }

  let made = 0;

  const datasets = blackboard.notes.filter((n) => n.data && Array.isArray(n.data) && n.data.length >= 2);
  if (datasets.length) {
    const note = datasets[0];
    const values = note.data.map((d) => Number(d.value));
    const code = 'const d = ' + JSON.stringify(values) + ';\n'
      + 'const sum = d.reduce((a, b) => a + b, 0);\n'
      + 'const avg = +(sum / d.length).toFixed(2);\n'
      + 'return { count: d.length, sum: +sum.toFixed(2), avg, max: Math.max(...d), min: Math.min(...d) };';
    const res = await runTool(step, 'code_sandbox', { code, purpose: '校验数据集「' + note.title + '」的统计量' });
    if (res.ok) {
      const stat = { source: note.title, result: res.result.result, logs: res.result.logs };
      blackboard.stats.push(stat);
      emit('artifact', {
        id: 'stats-' + blackboard.stats.length,
        kind: 'data',
        name: '沙箱校验：' + note.title,
        content: { code, result: res.result.result, logs: res.result.logs }
      });
      made++;
      emit('msg', {
        from: 'engineer',
        to: 'writer',
        text: '沙箱校验完成：数据集「' + note.title + '」共 ' + res.result.result.count + ' 项、均值 ' + res.result.result.avg + '（极值 ' + res.result.result.min + '~' + res.result.result.max + '），结果可写入报告。'
      });
    } else {
      emit('msg', { from: 'engineer', to: 'reviewer', text: '沙箱校验失败（' + res.error + '），报告中将如实标注数据未复核。' });
    }
  }

  // 目标里带数学表达式时精确计算（如「计算 (12+8)*3/2 等于多少」）
  const goal = String(mission.goal);
  if (/计算|等于多少|等于几/.test(goal)) {
    const m = goal.match(/[-+*/%^().\d\s]{4,}/);
    if (m) {
      const expr = m[0].trim();
      if (/\d/.test(expr) && /[+\-*/%^]/.test(expr)) {
        const res = await runTool(step, 'calculator', { expr });
        if (res.ok) {
          blackboard.calc = { expr, value: res.result.value };
          emit('artifact', { id: 'calc-1', kind: 'calc', name: '计算：' + expr, content: res.result });
          emit('msg', { from: 'engineer', to: 'writer', text: '计算完成：' + expr + ' = ' + res.result.value });
          made++;
        }
      }
    }
  }

  if (!made) {
    emit('msg', { from: 'engineer', to: 'orchestrator', text: '本轮没有需要沙箱验证的数据，跳过。' });
  }
  return made;
}

// 生成沙箱 lint 代码：对成稿做 6 项完整性检查
function lintCode(report) {
  return 'const report = ' + JSON.stringify(report) + ';\n'
    + 'const idx = report.indexOf("## 参考资料");\n'
    + 'const body = idx >= 0 ? report.slice(0, idx) : report;\n'
    + 'const refsPart = idx >= 0 ? report.slice(idx) : "";\n'
    + 'const uniq = (s) => Array.from(new Set((s.match(/\\[(\\d+)\\]/g) || []).map((x) => x.slice(1, -1))));\n'
    + 'const cited = uniq(body), listed = uniq(refsPart);\n'
    + 'const out = [];\n'
    + 'out.push({ check: "参考资料章节存在", pass: idx >= 0 });\n'
    + 'out.push({ check: "引用与参考资料一致", pass: cited.length > 0 && cited.every((c) => listed.indexOf(c) >= 0) });\n'
    + 'out.push({ check: "正文章节完整", pass: (report.indexOf("## 摘要") >= 0 || report.indexOf("正文框架") >= 0) && idx >= 0 });\n'
    + 'out.push({ check: "占位符成对", pass: (report.match(/［/g) || []).length === (report.match(/］/g) || []).length });\n'
    + 'out.push({ check: "无图表占位残留", pass: report.indexOf("{{chart:") < 0 });\n'
    + 'out.push({ check: "篇幅达标", pass: report.length >= 300 });\n'
    + 'return out;';
}

module.exports = { execute };
