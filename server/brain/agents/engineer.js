// 工程师：编写 JS 统计脚本在沙箱中校验数据集；目标含数学表达式时用计算器精确计算
async function execute(step, ctx) {
  const { mission, blackboard, emit, runTool } = ctx;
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

module.exports = { execute };
