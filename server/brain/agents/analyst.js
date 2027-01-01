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

  // 观察图表：检索覆盖度分布 —— 每次任务都产出，分析师在任何任务类型下都有真实工作
  const cats = {};
  blackboard.notes.forEach((n) => { cats[n.category] = (cats[n.category] || 0) + 1; });
  const catList = Object.keys(cats).map((k) => ({ label: CAT_LABEL[k] || k, value: cats[k] }));
  if (catList.length >= 2) {
    const obsId = 'chart-obs-' + (blackboard.charts.length + 1);
    const obs = await runTool(step, 'chart_maker', {
      type: 'bar', title: '检索覆盖度分布（本任务）', unit: '条', data: catList, id: obsId
    });
    if (obs.ok && obs.result.ok) {
      blackboard.charts.push({ id: obsId, type: 'bar', title: '检索覆盖度分布（本任务）', unit: '条', data: catList, source: '执行观察' });
      mission.artifacts.push({ id: obsId, kind: 'chart', name: '检索覆盖度分布（本任务）', svg: obs.result.svg });
      emit('artifact', { id: obsId, kind: 'chart', name: '检索覆盖度分布（本任务）', svg: obs.result.svg });
      made.push(obsId);
    }
  }

  // 广域研究：按对象统计命中笔记数 —— 覆盖面一眼可见（0 就是未覆盖）
  if (mission.wideItems && mission.wideItems.length >= 2) {
    const perItem = mission.wideItems.map((it) => ({
      label: it,
      value: blackboard.notes.filter((n) => n.item === it).length
    }));
    const wid = 'chart-wide-' + (blackboard.charts.length + 1);
    const wres = await runTool(step, 'chart_maker', {
      type: 'bar', title: '广域覆盖：各对象命中笔记数', unit: '条', data: perItem, id: wid
    });
    if (wres.ok && wres.result.ok) {
      blackboard.charts.push({
        id: wid, type: 'bar', title: '广域覆盖：各对象命中笔记数', unit: '条', data: perItem, source: '广域覆盖'
      });
      mission.artifacts.push({ id: wid, kind: 'chart', name: '广域覆盖：各对象命中笔记数', svg: wres.result.svg });
      emit('artifact', { id: wid, kind: 'chart', name: '广域覆盖：各对象命中笔记数', svg: wres.result.svg });
      made.push(wid);
    }
  }

  emit('msg', {
    from: 'analyst',
    to: 'writer',
    text: (datasets.length ? '已生成 ' + made.length + ' 张图表（含检索覆盖度观察图）' : '本轮无结构化数据集，已生成检索覆盖度观察图')
      + (blackboard.insights.length ? '和 ' + blackboard.insights.length + ' 条量化洞察' : '') + '，可直接嵌入报告。'
  });
  return made;
}

const CAT_LABEL = {
  agents: '智能体技术', rag: 'RAG', models: '模型与算力', safety: '安全与治理',
  applications: '行业应用', ecosystem: '生态与趋势', writing: '写作方法论', learned: '自我进化'
};

module.exports = { execute, pickType };
