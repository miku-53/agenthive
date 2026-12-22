const MD = require('../web/js/markdown.js');

module.exports = [
  {
    name: 'HTML 被转义（防 XSS）',
    fn: async () => {
      const html = MD.render('<script>alert(1)</script>');
      if (html.includes('<script>')) throw new Error('未转义');
      if (!html.includes('&lt;script&gt;')) throw new Error('转义形式缺失');
    }
  },
  {
    name: '粗体与行内代码',
    fn: async () => {
      const html = MD.render('**重点** 与 `code`');
      if (!html.includes('<strong>重点</strong>')) throw new Error('粗体失败');
      if (!html.includes('<code>code</code>')) throw new Error('行内代码失败');
    }
  },
  {
    name: '表格渲染',
    fn: async () => {
      const html = MD.render('| 课程 | 时间 |\n|---|---|\n| 高数 | 1月5日 |');
      if (!html.includes('<table>') || !html.includes('<th>课程</th>') || !html.includes('<td>高数</td>')) {
        throw new Error('表格渲染失败');
      }
    }
  },
  {
    name: '代码块内容整体转义',
    fn: async () => {
      const html = MD.render('```\n<b>\n```');
      if (!html.includes('&lt;b&gt;')) throw new Error('代码块未转义');
    }
  },
  {
    name: '伪表格行不死循环且正常渲染（流式 chunk 边界回归）',
    fn: async () => {
      const html = MD.render('| x |\n\nnext');
      if (html.indexOf('next') < 0) throw new Error('next 未渲染');
      if (html.indexOf('| x |') < 0) throw new Error('伪表格行丢失');
    }
  },
  {
    name: '围栏语言带中文说明不再卡死',
    fn: async () => {
      const html = MD.render('```js 输出示例\nvar a = 1;\n```');
      if (html.indexOf('<pre>') < 0 || html.indexOf('var a = 1;') < 0) throw new Error('代码块失败');
    }
  },
  {
    name: '表格支持 \\| 转义不炸列',
    fn: async () => {
      const html = MD.render('| a | b |\n|---|---|\n| x \\| y | z |');
      if (html.indexOf('x | y') < 0) throw new Error('转义失败');
      if ((html.match(/<td>/g) || []).length !== 2) throw new Error('单元格数量错误');
    }
  },
  {
    name: '标题层级映射与 CSS 一致（# → h1）',
    fn: async () => {
      const html = MD.render('# 标题一\n\n## 标题二');
      if (html.indexOf('<h1>标题一</h1>') < 0) throw new Error('# 应映射 h1');
      if (html.indexOf('<h2>标题二</h2>') < 0) throw new Error('## 应映射 h2');
    }
  }
];
