// UI 假 DOM 测试场：在 Node 里模拟浏览器环境，加载真实前端代码（app.js），
// 对真实后端服务跑完整任务流 —— 专抓「点了没反应」「ID 引用错误」这类纯单测抓不到的 bug。
const assert = require('assert');
const tools = require('../server/tools');
const helper = require('./server-helper');

tools.setup();
const startServer = helper.startServer;
const base = helper.base;

module.exports.teardown = function teardown() {
  return helper.stopServer();
};

// ---------- 极简 DOM 桩 ----------
function makeEl(id) {
  const listeners = {};
  const el = {
    id,
    children: [],
    style: {},
    _html: '',
    // 真实 DOM 语义：给 innerHTML 赋值会清空子节点（桩必须一致，否则累积出假象）
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); this.children.length = 0; },
    textContent: '',
    value: '',
    hidden: false,
    scrollTop: 0,
    scrollHeight: 120,
    _attrs: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, force) {
        const has = this._set.has(c);
        const want = force === undefined ? !has : force;
        if (want) this._set.add(c); else this._set.delete(c);
      },
      contains(c) { return this._set.has(c); }
    },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c) { this.children.unshift(c); return c; },
    remove() { },
    querySelector() { return makeEl(id + '-qs'); },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    focus() { },
    click() { },
    _listeners: listeners
  };
  return el;
}

const els = {};
global.document = {
  getElementById(id) {
    if (!els[id]) els[id] = makeEl(id);
    return els[id];
  },
  createElement(tag) { return makeEl('el-' + tag + '-' + Math.random().toString(36).slice(2)); },
  createTextNode(text) {
    const n = makeEl('text-' + Math.random().toString(36).slice(2));
    n.textContent = String(text);
    return n;
  },
  querySelector() { return makeEl('qs-' + Math.random().toString(36).slice(2)); },
  querySelectorAll() { return []; },
  documentElement: makeEl('html'),
  body: makeEl('body'),
  addEventListener() { }
};
global.window = global;
global.addEventListener = function () { };
global.localStorage = {
  _s: {},
  getItem(k) { return this._s[k] || null; },
  setItem(k, v) { this._s[k] = String(v); },
  removeItem(k) { delete this._s[k]; }
};
global.requestAnimationFrame = function (fn) { fn(); };
global.navigator = { clipboard: { writeText: async function () { } } };
// 注意：不要覆盖 global.URL / global.Blob —— undici 的 fetch 内部依赖它们，
// 覆盖后所有 fetch 都会抛 "Failed to parse URL"。只补 app.js 需要的两个方法。
if (!global.URL.createObjectURL) {
  global.URL.createObjectURL = function () { return 'blob:x'; };
  global.URL.revokeObjectURL = function () { };
}
global.MD = require('../web/js/markdown.js');

const realFetch = global.fetch;
global.fetch = function (url, opts) {
  if (typeof url === 'string' && url.charAt(0) === '/') url = base() + url;
  return realFetch(url, opts);
};

async function waitUntil(fn, timeoutMs = 45000, what = '条件') {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  // 诊断：把关键面板的实际内容打出来
  const dumpText = function (el) {
    let t = el.textContent || '';
    (el.children || []).forEach(function (c) { t += ' ' + dumpText(c); });
    return t.trim();
  };
  const msgs = global.document.getElementById('msgList').children.map(dumpText);
  const spans = global.document.getElementById('spanList').children.map(dumpText);
  const card = global.document.getElementById('reviewCard');
  throw new Error('等待超时: ' + what
    + '\n[noteCount] ' + global.document.getElementById('noteCount').textContent
    + '\n[reviewCard.hidden] ' + card.hidden
    + '\n[report长度] ' + global.document.getElementById('reportView').innerHTML.length
    + '\n[missionList数] ' + global.document.getElementById('missionList').children.length
    + '\n[planList数] ' + global.document.getElementById('planList').children.length
    + '\n[msgList] ' + JSON.stringify(msgs).slice(0, 800)
    + '\n[spanList] ' + JSON.stringify(spans).slice(0, 500));
}

module.exports = [
  {
    name: '应用可加载，首次访问自动弹 30 秒导览',
    fn: async () => {
      await startServer();
      require('../web/js/app.js'); // 全局环境已就绪，此刻真实初始化
      assert.strictEqual(global.document.getElementById('tour').hidden, false, '首次应显示导览');
      global.document.getElementById('tourDone')._listeners.click[0]();
      assert.strictEqual(global.document.getElementById('tour').hidden, true, '点击后应关闭');
      assert.strictEqual(global.localStorage.getItem('ah.onboarded'), '1');
      global.document.getElementById('helpBtn')._listeners.click[0]();
      assert.strictEqual(global.document.getElementById('tour').hidden, false, '? 按钮应能重开');
      global.document.getElementById('tourDone')._listeners.click[0]();
    }
  },
  {
    name: '任务端到端：点启动 → 计划/笔记/图表/报告/审校 全部渲染',
    fn: async () => {
      await startServer();
      // 健康复检（最多 3 次）：规避连接池死 socket 造成的偶发 fetch 失败
      for (let i = 0; i < 3; i++) {
        try {
          const h = await (await fetch(base() + '/api/health')).json();
          if (h.ok) break;
        } catch (e) {
          if (i === 2) throw e;
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      global.document.getElementById('goalInput').value = '写一份《2027年AI智能体技术趋势调研报告》';
      global.document.getElementById('runBtn')._listeners.click[0]();
      await waitUntil(function () {
        const btn = global.document.getElementById('downloadBtn');
        const view = global.document.getElementById('reportView');
        const card = global.document.getElementById('reviewCard');
        return btn.hidden === false && view.innerHTML.indexOf('<svg') >= 0
          && view.innerHTML.indexOf('<h3') >= 0 && card.hidden === false;
      }, 45000, '任务完成（报告+图表渲染）');
      const plan = global.document.getElementById('planList');
      assert.ok(plan.children.length >= 5, '计划步骤: ' + plan.children.length);
      const notes = Number(global.document.getElementById('noteCount').textContent);
      assert.ok(notes >= 6, '研究笔记应 >= 6: ' + notes);
      assert.ok(global.document.getElementById('msgList').children.length >= 4, '消息总线应有往来');
      assert.ok(global.document.getElementById('spanList').children.length >= 8, '工具轨迹应 >= 8');
      assert.ok(global.document.getElementById('step-researcher').classList.contains('done'), '研究员步骭应完成');
      const reviewCard = global.document.getElementById('reviewCard');
      assert.ok(reviewCard.hidden === false, '审校卡应显示');
      assert.ok(reviewCard.children.length >= 2, '审校卡应渲染评分与清单');
      assert.ok(global.document.getElementById('reportView').innerHTML.indexOf('参考资料') >= 0, '报告应有参考资料');
      assert.ok(global.document.getElementById('reportView').innerHTML.indexOf('<h3') >= 0, '报告应渲染标题');
    }
  },
  {
    name: '历史回放：从任务档案还原图表/审校/报告',
    fn: async () => {
      await startServer();
      const url = base() + '/api/missions';
      let list;
      try {
        list = await (await fetch(url)).json();
      } catch (err) {
        const codes = Array.from(url).map(function (c) { return c.charCodeAt(0).toString(16); }).join(' ');
        throw new Error('URL[' + codes + '] → ' + err.message);
      }
      assert.ok(list.missions.length >= 1);
      const detail = await fetch(base() + '/api/missions/' + list.missions[0].id);
      console.log('[replay] mission detail status =', detail.status);
      global.document.getElementById('missionList').children[0]._listeners.click[0]();
      await waitUntil(function () {
        const card = global.document.getElementById('reviewCard');
        const view = global.document.getElementById('reportView');
        return card.hidden === false && view.innerHTML.indexOf('<svg') >= 0;
      }, 15000, '回放渲染');
      assert.ok(global.document.getElementById('reportView').innerHTML.indexOf('<h3') >= 0);
      assert.ok(global.document.getElementById('msgList').children.length > 0, '回放应还原消息总线');
      assert.ok(global.document.getElementById('noteCount').textContent !== '0', '回放应还原研究笔记计数');
    }
  },
  {
    name: '对话流程：提问 → 工具步骤 → 带来源回答',
    fn: async () => {
      await startServer();
      const before = global.document.getElementById('chat').children.length;
      global.document.getElementById('chatInput').value = 'MCP 是什么？';
      global.document.getElementById('composer')._listeners.submit[0]({ preventDefault() { } });
      await waitUntil(function () {
        return global.document.getElementById('chat').children.length >= before + 2;
      }, 15000, '对话消息渲染');
    }
  },
  {
    name: '主题切换在明暗间往返',
    fn: async () => {
      const themeBtn = global.document.getElementById('themeBtn');
      themeBtn._listeners.click[0]();
      assert.strictEqual(global.document.documentElement._attrs['data-theme'], 'light');
      themeBtn._listeners.click[0]();
      assert.strictEqual(global.document.documentElement._attrs['data-theme'], 'dark');
    }
  },
  {
    name: '樱花动漫模式开关往返',
    fn: async () => {
      const animeBtn = global.document.getElementById('animeBtn');
      animeBtn._listeners.click[0]();
      assert.strictEqual(global.document.documentElement._attrs['data-anime'], '1');
      assert.strictEqual(global.localStorage.getItem('ah.anime'), '1');
      const petals = global.document.getElementById('petals');
      assert.strictEqual(petals.hidden, false);
      assert.ok(petals.children.length >= 10, '花瓣应生成');
      animeBtn._listeners.click[0]();
      assert.strictEqual(global.document.documentElement._attrs['data-anime'], '0');
      assert.strictEqual(petals.hidden, true);
    }
  }
];
