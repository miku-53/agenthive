// 浏览器分支回归：markdown.js 在无 module 的环境下必须把渲染器挂到 window.MD
// （用户侧曾因此类问题整页崩溃：MD undefined → .render 读取失败）
const vm = require('vm');
const fs = require('fs');
const path = require('path');

module.exports = [
  {
    name: '无 module 环境：window.MD 挂载且 render/esc 可用',
    fn: async () => {
      const ctx = { window: {}, console };
      vm.createContext(ctx);
      const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'markdown.js'), 'utf8');
      vm.runInContext(src, ctx, { filename: 'markdown.js' });
      if (typeof ctx.window.MD !== 'object' || !ctx.window.MD) throw new Error('window.MD 未挂载');
      if (typeof ctx.window.MD.render !== 'function') throw new Error('render 缺失');
      if (typeof ctx.window.MD.esc !== 'function') throw new Error('esc 缺失');
      const html = ctx.window.MD.render('# hi\n\n- a\n- b');
      if (html.indexOf('<h1>hi</h1>') < 0) throw new Error('标题渲染失败');
      if (html.indexOf('<li>a</li>') < 0) throw new Error('列表渲染失败');
    }
  },
  {
    name: 'app.js 在 MD 缺失时自动注入降级渲染器（页面不致崩溃）',
    fn: async () => {
      // 提取 app.js 顶部的容错块并独立执行：window 无 MD → 应注入 window.MD
      const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'app.js'), 'utf8');
      const start = src.indexOf('if (typeof window !==');
      const end = src.indexOf('function $(id)');
      if (start < 0 || end < 0 || end <= start) throw new Error('未找到容错块');
      const block = src.slice(start, end);
      const ctx = { window: {}, console };
      vm.createContext(ctx);
      vm.runInContext(block, ctx, { filename: 'app-fallback.js' });
      if (typeof ctx.window.MD !== 'object' || typeof ctx.window.MD.render !== 'function') {
        throw new Error('降级渲染器未注入');
      }
      const html = ctx.window.MD.render('**重点** 与 <b>x</b>');
      if (html.indexOf('<strong>重点</strong>') < 0) throw new Error('降级渲染失败');
      if (html.indexOf('<b>') >= 0) throw new Error('降级渲染未转义 HTML');
    }
  }
];
