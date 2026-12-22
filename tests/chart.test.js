const chart = require('../server/tools/chart');

const DATA = [
  { label: '2024', value: 17 },
  { label: '2025', value: 39 },
  { label: '2026E', value: 61 }
];

module.exports = [
  {
    name: '柱状图输出合法 SVG',
    fn: async () => {
      const r = chart.renderChart({ type: 'bar', title: '采用率', unit: '%', data: DATA });
      if (!r.ok || !r.svg.startsWith('<svg') || !r.svg.includes('<rect')) throw new Error('柱状图失败');
    }
  },
  {
    name: '折线图包含路径',
    fn: async () => {
      const r = chart.renderChart({ type: 'line', title: '成本', data: DATA });
      if (!r.ok || !r.svg.includes('<path')) throw new Error('折线图失败');
    }
  },
  {
    name: '饼图包含扇区路径与图例',
    fn: async () => {
      const r = chart.renderChart({ type: 'pie', title: '分布', data: [{ label: 'A', value: 6 }, { label: 'B', value: 4 }] });
      if (!r.ok || !r.svg.includes('A r') && !r.svg.includes('A118')) throw new Error('饼图扇区失败');
      if (!r.svg.includes('%）')) throw new Error('饼图图例失败');
    }
  },
  {
    name: '数据点不足返回错误',
    fn: async () => {
      const r = chart.renderChart({ type: 'bar', title: 'x', data: [{ label: 'A', value: 1 }] });
      if (r.ok !== false) throw new Error('应拒绝单点数据');
    }
  },
  {
    name: 'SVG 文本被转义（防注入）',
    fn: async () => {
      const r = chart.renderChart({ type: 'bar', title: '<script>', data: DATA });
      if (r.svg.includes('<script>')) throw new Error('标题未转义');
    }
  }
];
