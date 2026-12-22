// 分析师：扫描研究笔记中的数据集 → 选择图型 → 调用图表工具 → 用计算器提炼洞察
const CATEGORY = /占比|分布|构成/;
const RATE = /率|占比|分布|使用|采用/;

function pickType(note) {
  if (CATEGORY.test(note.title)) return 'pie';
  const labels = (note.data || []).map((d) => String(d.label));
  if (labels.length && labels.every((l) => /^\d{4}(-\d{2})?(E)?$/.test(l))) return 'line';
  return 'bar';
}

function pickUnit(note) {
  const text = note.title + ' ' + note.bullets.join(' ');
  if (RATE.test(text)) return '%';
  if (/指数/.test(text)) return '指数（2023=100）';
  if (/融资|投资/.test(text)) return '亿元';
  return '';
}

async function execute(step, ctx) {
  const { mission, blackboard, emit, runTool } = ctx;
  const datasets = blackboard.notes.filter((n) => n.data && Array.isArray(n.data) && n.data.length >= 2);
  if (!datasets.length) {
    emit('msg', { from: 'analyst', to: 'writer', text: '本轮研究没有拿到结构化数据集，报告将侧重定性结论。' });
    return [];
  }

  const made = [];
  for (const note of datasets.slice(0, 3)) {
    const chartId = 'chart-' + (blackboard.charts.length + 1);
    const type = pickType(note);
    const unit = pickUnit(note);
    const title = note.title.replace(/^数据集[:：]\s*/, '');
    const res = await runTool(step, 'chart_maker', { type, title, unit, data: note.data, id: chartId });
    if (!res.ok || !res.result.ok) continue;
    const chart = { id: chartId, type, title, unit, data: note.data, source: note.title, ref: note.ref };
    blackboard.charts.push(chart);
    emit('artifact', { id: chartId, kind: 'chart', name: title, svg: res.result.svg });
    mission.artifacts.push({ id: chartId, kind: 'chart', name: title, svg: res.result.svg });

    // 用计算器提炼一个量化洞察（首末点变化幅度）
    const vals = note.data.map((d) => Number(d.value));
    const first = vals[0];
    const last = vals[vals.length - 1];
    const calc = await runTool(step, 'calculator', { expr: '(' + last + '-' + first + ')/' + first + '*100' });
    if (calc.ok && Number.isFinite(calc.result.value)) {
      const delta = calc.result.value;
      const trend = delta >= 0 ? '增长' : '下降';
      blackboard.insights.push(
        '「' + title + '」从 ' + first + ' 变化到 ' + last + '，累计' + trend + ' ' + Math.abs(Number(delta.toFixed(1))) + '%（' + note.data[0].label + ' → ' + note.data[note.data.length - 1].label + '）。'
      );
    }
    made.push(chart);
  }

  emit('msg', { from: 'analyst', to: 'writer', text: '已生成 ' + made.length + ' 张图表' + (blackboard.insights.length ? '和 ' + blackboard.insights.length + ' 条量化洞察' : '') + '，可直接嵌入报告。' });
  return made;
}

module.exports = { execute, pickType };
