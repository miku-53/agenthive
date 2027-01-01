// AgentHive 指挥舱前端 v2：任务台（SSE 实时编排）/ 对话 / 工具箱 / 轨迹 + 首次引导。
// 原生 JS 零框架；动态文本一律 textContent 或经 MD.render 转义。
(function () {
  'use strict';

  var EXAMPLES = [
    {
      emoji: '📊', tag: '调研报告',
      title: 'AI 智能体趋势调研报告',
      desc: '六智能体联合产出：检索语料、画趋势图表、沙箱校验数据、成稿带引用',
      goal: '写一份《2027年AI智能体技术趋势调研报告》'
    },
    {
      emoji: '⚖️', tag: '对比分析',
      title: 'RAG vs 长上下文',
      desc: '分别研究两条技术路线，归纳异同并给出选型建议',
      goal: '对比分析：RAG 与长上下文该怎么选'
    },
    {
      emoji: '🧮', tag: '数据计算',
      title: '推理成本降了多少',
      desc: '计算器 + 代码沙箱精确核算，给出过程与结论',
      goal: '计算大模型推理成本三年下降了多少个百分点'
    },
    {
      emoji: '🔌', tag: '生态调研',
      title: 'MCP 协议生态发展',
      desc: '研究 MCP 的生态增长曲线，并给出落地建议',
      goal: '调研 MCP 协议生态的发展并给出建议'
    },
    {
      emoji: '🧭', tag: '广域并行',
      title: '4 个对象 · 并行摸底',
      desc: '每个对象各派一名研究员独立检索，再汇总成对象总览对比表 + 覆盖图',
      goal: '分别调研 MCP、RAG、智能体、端侧小模型'
    }
  ];

  var TOOL_ICON = {
    knowledge_search: '📚', web_search: '🌐', calculator: '🧮',
    chart_maker: '📊', code_sandbox: '🧪', time_now: '🕒'
  };

  var CHAT_EXAMPLES = ['MCP 是什么？', 'RAG 怎么防幻觉？', '端侧小模型有什么用？', '2027 年 AI 会怎么发展？'];

  var state = {
    view: 'mission',
    running: false,
    controller: null,
    theme: localStorage.getItem('ah.theme') || 'dark',
    charts: {},
    reportText: '',
    spans: [],
    missions: [],
    history: [],
    stepStates: [],
    chatBusy: false,
    runActive: false,
    openMissionId: null,
    anime: false
  };

  // 容错兜底：markdown.js 因缓存/扩展/拦截等原因没加载成功时，注入安全降级渲染器，
  // 保证页面在任何环境下都不会因为 MD 未定义而崩溃
  if (typeof window !== 'undefined' &&
      (!window.MD || typeof window.MD.render !== 'function' || typeof window.MD.esc !== 'function')) {
    window.MD = (function () {
      function esc(s) {
        return String(s)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;')
          .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      }
      function render(src) {
        return String(src || '').split(/\n{2,}/).map(function (block) {
          var lines = block.split('\n').map(function (l) {
            return esc(l)
              .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
              .replace(/`([^`]+)`/g, '<code>$1</code>');
          });
          if (/^#{1,4}\s/.test(block)) return '<h2>' + lines.join('<br>') + '</h2>';
          if (/^[-*]\s/.test(block)) {
            return '<ul>' + lines.map(function (l) {
              return '<li>' + l.replace(/^[-*]\s*/, '') + '</li>';
            }).join('') + '</ul>';
          }
          return '<p>' + lines.join('<br>') + '</p>';
        }).join('');
      }
      return { render: render, esc: esc };
    })();
    window.__MD_DEGRADED__ = true;
  }

  function $(id) { return document.getElementById(id); }

  function qsAll(el, selector) {
    try { return Array.prototype.slice.call(el.querySelectorAll(selector)); } catch (e) { return []; }
  }

  // ---------- SSE 通用客户端 ----------
  function sseRequest(url, body, handlers, signal) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal || undefined
    }).then(function (res) {
      if (!res.ok || !res.body) {
        return res.text().catch(function () { return ''; }).then(function (t) {
          throw new Error('接口返回 ' + res.status + (t ? '：' + t.slice(0, 120) : ''));
        });
      }
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = '';
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          buf += dec.decode(r.value, { stream: true });
          var i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            var block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            var event = 'message';
            var data = null;
            block.split('\n').forEach(function (line) {
              if (line.charAt(0) === ':') return;
              if (line.indexOf('event:') === 0) event = line.slice(6).trim();
              else if (line.indexOf('data:') === 0) {
                try { data = JSON.parse(line.slice(5).trim()); } catch (e) { /* 忽略坏块 */ }
              }
            });
            if (data && handlers[event]) handlers[event](data);
          }
          return pump();
        });
      }
      return pump();
    });
  }

  // ---------- 视图切换 ----------
  function positionGlider() {
    try {
      var glider = $('tabGlider');
      var active = null;
      document.querySelectorAll('.tab').forEach(function (t) {
        if (t.classList.contains('active')) active = t;
      });
      if (!glider || !active || typeof active.getBoundingClientRect !== 'function' || !glider.parentElement) return;
      var r = active.getBoundingClientRect();
      var nr = glider.parentElement.getBoundingClientRect();
      glider.style.left = (r.left - nr.left) + 'px';
      glider.style.width = r.width + 'px';
    } catch (e) { /* 桩环境静默 */ }
  }

  function switchView(view) {
    state.view = view;
    ['mission', 'chat', 'tools', 'trace', 'evolution'].forEach(function (v) {
      $('view-' + v).hidden = v !== view;
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-view') === view);
    });
    positionGlider();
    if (view === 'evolution') { renderEvolution(); renderSelfcheck(); }
  }

  // ---------- 进化账本 ----------
  function renderEvolution() {
    fetch('/api/missions').then(function (r) { return r.json(); }).then(function (d) {
      var ms = (d.missions || []).slice(0, 20).reverse();
      var curve = $('evoCurve');
      curve.innerHTML = '';
      if (!ms.length) {
        curve.innerHTML = '<div class="mini-empty">还没有任务数据</div>';
        return;
      }
      ms.forEach(function (m) {
        var col = document.createElement('div');
        col.className = 'evo-col';
        var score = (m.score === null || m.score === undefined) ? 0 : m.score;
        var lbl = document.createElement('div');
        lbl.className = 'evo-lbl';
        lbl.textContent = String(score);
        var bar = document.createElement('div');
        bar.className = 'evo-bar';
        bar.style.height = Math.max(4, score) + '%';
        bar.title = (m.title || '') + ' · ' + score + ' 分 · 应用教训 ' + (m.appliedLessons || 0) + ' 条';
        col.appendChild(lbl);
        col.appendChild(bar);
        curve.appendChild(col);
      });
    }).catch(function () { });
    fetch('/api/learned').then(function (r) { return r.json(); }).then(function (d) {
      var learned = d.learned || [];
      $('lessonCount').textContent = String(learned.length);
      var list = $('lessonList');
      list.innerHTML = '';
      if (!learned.length) {
        list.innerHTML = '<div class="mini-empty">还没有教训：任务完成后会自动蒸馏写回</div>';
        return;
      }
      learned.slice().reverse().forEach(function (e) {
        var card = document.createElement('div');
        card.className = 'lesson-card';
        var t = document.createElement('b');
        t.textContent = e.title;
        var p = document.createElement('p');
        p.textContent = e.text;
        card.appendChild(t);
        card.appendChild(p);
        list.appendChild(card);
      });
    }).catch(function () { });
  }

  // ---------- 引导 ----------
  function showTour() { $('tour').hidden = false; }
  function hideTour() {
    $('tour').hidden = true;
    localStorage.setItem('ah.onboarded', '1');
  }

  // ---------- 任务台 ----------
  // ---------- 蜂巢统计徽章 ----------
  function populateHeroStats(d) {
    var box = $('heroStats');
    if (!box || !d) return;
    var items = [
      [d.corpusEntries, '语料条目'],
      [d.tools, '工具'],
      [6, '智能体'],
      [state.missions.length, '历史任务']
    ];
    box.innerHTML = '';
    items.forEach(function (it) {
      var chip = document.createElement('div');
      chip.className = 'stat-hex';
      var b = document.createElement('b');
      b.textContent = String(it[0]);
      var s = document.createElement('span');
      s.textContent = it[1];
      chip.appendChild(b);
      chip.appendChild(s);
      box.appendChild(chip);
    });
  }

  function renderSelfcheck() {
    fetch('/api/selfcheck').then(function (r) { return r.json(); }).then(function (d) {
      var grid = $('selfcheckGrid');
      if (!grid) return;
      grid.innerHTML = '';
      var items = [
        ['存储', d.storage.driver === 'sqlite' ? 'sqlite · WAL 并发' : 'json 兜底', d.storage.driver === 'sqlite'],
        ['向量检索', d.vector.ready ? '启用 · ' + (d.vector.model || '') : 'BM25+同义词兜底', d.vector.ready],
        ['大模型', d.llm.enabled ? (d.llm.source === 'local' ? '本地' : '云端') + ' · ' + d.llm.model : '离线引擎', d.llm.enabled],
        ['HITL 门', d.hitlGate ? '开' : '关', true],
        ['语料', d.corpus.entries + ' 条 · 教训 ' + d.corpus.learned + ' 条', true],
        ['工具', d.tools + ' 个注册', true],
        ['任务', d.missions.total + ' 总 · ' + d.missions.running + ' 运行中', true],
        ['运行环境', d.node + ' · 并发上限 ' + d.maxConcurrent, true]
      ];
      items.forEach(function (it) {
        var box = document.createElement('div');
        box.className = 'sc-item';
        var b = document.createElement('b');
        b.textContent = it[0];
        var v = document.createElement('span');
        v.className = it[2] ? 'sc-ok' : 'sc-warn';
        v.textContent = it[1];
        box.appendChild(b);
        box.appendChild(v);
        grid.appendChild(box);
      });
    }).catch(function () { });
  }

  // ---------- HITL 审批门 ----------
  function showGate(d) {
    state.gateMissionId = d.missionId;
    var box = $('gateOutline');
    box.innerHTML = '';
    (d.outline || []).forEach(function (s, i) {
      var item = document.createElement('div');
      item.className = 'gate-step';
      item.textContent = (i + 1) + '. ' + s;
      box.appendChild(item);
    });
    var meta = document.createElement('div');
    meta.className = 'gate-meta';
    meta.textContent = '研究笔记 ' + (d.notes || 0) + ' 条 · 图表 ' + (d.charts || 0) + ' 张' + (d.artifact ? ' · 工件：' + d.artifact : '');
    box.appendChild(meta);
    $('gateNotes').value = '';
    $('gateModal').hidden = false;
  }

  function answerGate(approved) {
    if (!state.gateMissionId) return;
    var notes = $('gateNotes').value.trim();
    $('gateModal').hidden = true;
    fetch('/api/missions/' + state.gateMissionId + '/gate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved: approved, notes: notes })
    }).catch(function () { });
    state.gateMissionId = null;
  }

  // ---------- 实时消息地图（SVG 节点 + 消息粒子） ----------
  var MAP_POS = {
    planner: [50, 8], orchestrator: [50, 26], researcher: [16, 26], analyst: [50, 44],
    engineer: [84, 26], writer: [33, 54], reviewer: [67, 54], team: [50, 26], 'knowledge base': [50, 26]
  };
  function mapPos(key) { return MAP_POS[key] || MAP_POS.orchestrator; }
  function svgEl(tag) { return document.createElementNS('http://www.w3.org/2000/svg', tag); }
  function buildLiveMap(agents) {
    var box = $('liveMap');
    if (!box || typeof document.createElementNS !== 'function') return;
    try {
      box.innerHTML = '';
      var svg = svgEl('svg');
      svg.setAttribute('viewBox', '0 0 100 62');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      [['planner', 'orchestrator'], ['orchestrator', 'researcher'], ['orchestrator', 'analyst'],
        ['orchestrator', 'engineer'], ['orchestrator', 'writer'], ['orchestrator', 'reviewer']].forEach(function (e) {
        var a = mapPos(e[0]), b = mapPos(e[1]);
        var ln = svgEl('line');
        ln.setAttribute('x1', a[0]); ln.setAttribute('y1', a[1]);
        ln.setAttribute('x2', b[0]); ln.setAttribute('y2', b[1]);
        ln.setAttribute('class', 'map-edge');
        svg.appendChild(ln);
      });
      Object.keys(MAP_POS).forEach(function (key) {
        if (key === 'team' || key === 'knowledge base') return;
        var p = MAP_POS[key];
        var c = svgEl('polygon');
        var pts = [];
        for (var ha = 0; ha < 6; ha++) {
          var ang = (Math.PI / 180) * (60 * ha - 90);
          pts.push((p[0] + 5.2 * Math.cos(ang)).toFixed(2) + ',' + (p[1] + 5.8 * Math.sin(ang)).toFixed(2));
        }
        c.setAttribute('points', pts.join(' '));
        c.setAttribute('class', 'map-node');
        c.setAttribute('id', 'mapnode-' + key);
        var t = svgEl('text');
        t.setAttribute('x', p[0]); t.setAttribute('y', p[1] + 8.6);
        t.setAttribute('text-anchor', 'middle');
        t.setAttribute('class', 'map-label');
        var role = null;
        (agents || []).forEach(function (a) { if (a.key === key) role = a; });
        t.textContent = role ? role.name : key;
        svg.appendChild(c);
        svg.appendChild(t);
      });
      box.appendChild(svg);
      box.hidden = false;
    } catch (e) { /* SVG 不可用时静默跳过 */ }
  }
  function mapPacket(from, to) {
    var box = $('liveMap');
    if (!box || box.hidden || typeof document.createElementNS !== 'function') return;
    try {
      var svg = box.querySelector('svg');
      if (!svg || typeof svg.appendChild !== 'function') return;
      var a = mapPos(from), b = mapPos(to);
      var dot = svgEl('circle');
      dot.setAttribute('r', 2.2);
      dot.setAttribute('class', 'map-packet');
      svg.appendChild(dot);
      var t0 = Date.now();
      function step() {
        var k = Math.min(1, (Date.now() - t0) / 700);
        dot.setAttribute('cx', (a[0] + (b[0] - a[0]) * k).toFixed(2));
        dot.setAttribute('cy', (a[1] + (b[1] - a[1]) * k).toFixed(2));
        if (k < 1) requestAnimationFrame(step);
        else if (dot.remove) dot.remove();
      }
      requestAnimationFrame(step);
    } catch (e) { /* 静默 */ }
  }
  function flashNode(key) {
    try {
      var box = $('liveMap');
      if (!box || box.hidden) return;
      var node = box.querySelector('#mapnode-' + key);
      if (node && node.classList) {
        node.classList.add('flash');
        setTimeout(function () { node.classList.remove('flash'); }, 1200);
      }
    } catch (e) { /* 静默 */ }
  }

  // ---------- 模型接入向导 ----------
  function openModelModal() {
    fetch('/api/settings').then(function (r) { return r.json(); }).then(function (d) {
      var llm = d.llm || {};
      $('mmTitle').textContent = llm.enabled
        ? '当前：' + (llm.source === 'local' ? '本地模型 · ' + llm.model : '云端大模型 · ' + llm.model)
        : '当前：离线引擎';
      $('mmSub').textContent = llm.enabled
        ? '模型已接入，规划 / 起草 / 问答由模型驱动；离线引擎仍作为兜底与评测基线。'
        : '离线引擎已全功能可用（演示 / 兜底 / 评测基线）。接入大模型后，规划、起草、问答升级为模型驱动。';
      $('mmResult').textContent = '';
      $('mmProbeResult').textContent = '';
    }).catch(function () { });
    $('modelModal').hidden = false;
  }
  function closeModelModal() { $('modelModal').hidden = true; }

  function resetRunUI() {
    var lm = $('liveMap');
    if (lm) lm.hidden = true;
    state.charts = {};
    state.reportText = '';
    state.spans = [];
    state.stepStates = [];
    $('missionInput').hidden = true;
    $('missionRun').hidden = false;
    $('runTitle').textContent = '任务';
    $('runMode').textContent = '';
    $('runStats').innerHTML = '';
    $('stepper').innerHTML = '';
    $('progressFill').style.width = '0%';
    $('progressText').textContent = '0 / 0 步';
    $('planList').innerHTML = '';
    if ($('wideChips')) { $('wideChips').innerHTML = ''; $('wideChips').hidden = true; }
    $('noteList').innerHTML = '<div class="mini-empty">研究员检索后会出现在这里</div>';
    $('msgList').innerHTML = '<div class="mini-empty">智能体之间的沟通会实时显示在这里</div>';
    $('spanList').innerHTML = '<div class="mini-empty">每次调用检索/图表/沙箱都会记录在这里</div>';
    $('noteCount').textContent = '0';
    $('reviewCard').hidden = true;
    $('reviewCard').innerHTML = '';
    $('reportView').innerHTML = '<div class="report-empty">报告将在这里实时生成…<br /><small>完成后右上角会出现「下载 .md」按钮</small></div>';
    $('copyBtn').hidden = true;
    $('downloadBtn').hidden = true;
  }

  function buildStepper(agents) {
    var stepper = $('stepper');
    stepper.innerHTML = '';
    (agents || []).forEach(function (a) {
      var step = document.createElement('div');
      step.className = 'step';
      step.id = 'step-' + a.key;
      var dot = document.createElement('div');
      dot.className = 's-dot';
      dot.textContent = a.emoji;
      var lbl = document.createElement('div');
      lbl.className = 's-lbl';
      lbl.textContent = a.name;
      step.appendChild(dot);
      step.appendChild(lbl);
      stepper.appendChild(step);
    });
  }

  function setStepEl(key, cls) {
    var el = $('step-' + key);
    if (!el) return;
    el.classList.remove('current', 'done');
    if (cls) el.classList.add(cls);
  }

  function refreshProgress() {
    var total = state.stepStates.length;
    var done = state.stepStates.filter(function (s) { return s.status === 'done'; }).length;
    var pct = total ? Math.round(done / total * 100) : 0;
    $('progressFill').style.width = pct + '%';
    $('progressText').textContent = done + ' / ' + total + ' 步';
  }

  function onAgentWorking(key) {
    var idx = state.stepStates.findIndex(function (s) { return s.status === 'pending' && s.agent === key; });
    if (idx < 0) idx = state.stepStates.findIndex(function (s) { return s.status === 'pending'; });
    if (idx >= 0) {
      state.stepStates[idx].status = 'current';
      state.stepStates[idx].t0 = Date.now();
      setStepEl(state.stepStates[idx].agent, 'current');
      var planEl = $('plan-' + state.stepStates[idx].id);
      if (planEl) planEl.classList.add('current');
      var ico = planEl ? planEl.querySelector('.ps-ico') : null;
      if (ico) ico.textContent = '▸';
      refreshProgress();
    }
  }

  function onAgentDone(key) {
    var idx = state.stepStates.findIndex(function (s) { return s.status === 'current'; });
    if (idx < 0) idx = state.stepStates.findIndex(function (s) { return s.status === 'pending' && s.agent === key; });
    if (idx >= 0) {
      state.stepStates[idx].status = 'done';
      setStepEl(state.stepStates[idx].agent, 'done');
      var planEl = $('plan-' + state.stepStates[idx].id);
      if (planEl) {
        planEl.classList.remove('current');
        planEl.classList.add('done');
        var ico = planEl.querySelector('.ps-ico');
        if (ico) ico.textContent = '✓';
        var time = planEl.querySelector('.ps-time');
        if (time && state.stepStates[idx].t0) {
          time.textContent = fmtDuration(Date.now() - state.stepStates[idx].t0);
        }
      }
      refreshProgress();
    }
  }

  function clearMiniEmpty(listEl) {
    var empty = listEl.querySelector('.mini-empty');
    if (empty) empty.remove();
  }

  function addMsgItem(d) {
    var list = $('msgList');
    clearMiniEmpty(list);
    var item = document.createElement('div');
    item.className = 'msg-item';
    var who = document.createElement('b');
    who.textContent = (d.from || '') + ' → ' + (d.to || '') + '：';
    item.appendChild(who);
    item.appendChild(document.createTextNode(' ' + (d.text || '')));
    list.appendChild(item);
    list.scrollTop = list.scrollHeight;
  }

  function addSpanItem(d) {
    state.spans.push(d);
    var list = $('spanList');
    clearMiniEmpty(list);
    var item = document.createElement('div');
    item.className = 'span-item';
    var tool = document.createElement('span');
    tool.className = 's-tool';
    tool.textContent = (TOOL_ICON[d.tool] || '🔧') + ' ' + (d.tool || '');
    var sum = document.createElement('span');
    sum.className = 's-sum';
    sum.textContent = d.summary || '';
    var ms = document.createElement('span');
    ms.className = 's-ms';
    ms.textContent = (d.durationMs || 0) + 'ms';
    item.appendChild(tool);
    item.appendChild(sum);
    item.appendChild(ms);
    item.addEventListener('click', function () {
      var open = item.querySelector('.span-json');
      if (open) { open.remove(); return; }
      var json = document.createElement('div');
      json.className = 'span-json';
      json.textContent = JSON.stringify({ args: d.args, ok: d.ok }, null, 2);
      item.appendChild(json);
    });
    list.appendChild(item);
    list.scrollTop = list.scrollHeight;
  }

  function addNoteItem(d) {
    var list = $('noteList');
    clearMiniEmpty(list);
    $('noteCount').textContent = String(Number($('noteCount').textContent || '0') + 1);
    var item = document.createElement('div');
    item.className = 'note-item';
    var b = document.createElement('b');
    b.textContent = '[' + d.ref + '] ' + d.title;
    item.appendChild(b);
    item.appendChild(document.createTextNode(' — ' + (d.source || '') + (d.data ? ' · 含数据集' : '')));
    list.appendChild(item);
    list.scrollTop = list.scrollHeight;
  }

  var renderScheduled = false;
  function scheduleReportRender() {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(function () {
      renderScheduled = false;
      renderReport();
    });
  }

  function renderReport() {
    var html = MD.render(state.reportText);
    Object.keys(state.charts).forEach(function (id) {
      html = html.split('{{chart:' + id + '}}').join(state.charts[id]);
    });
    var view = $('reportView');
    view.innerHTML = html;
    // 报告目录：从 Markdown 的 ## 标题生成，点击滚动定位
    var tocItems = [];
    var re = /^##[ \t]+(.+)$/gm;
    var m;
    while ((m = re.exec(state.reportText)) !== null) tocItems.push(m[1].trim());
    var tocPanel = $('tocPanel');
    if (!tocItems.length) {
      tocPanel.hidden = true;
    } else {
      tocPanel.hidden = false;
      var list = $('tocList');
      list.innerHTML = '';
      var heads = qsAll(view, 'h2');
      tocItems.forEach(function (t, i) {
        if (heads[i]) heads[i].id = 'sec-' + i;
        var item = document.createElement('div');
        item.className = 'toc-item toc-h2';
        item.textContent = t;
        item.addEventListener('click', function () {
          var target = qsAll(view, 'h2')[i];
          if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        list.appendChild(item);
      });
    }
    view.scrollTop = view.scrollHeight;
  }

  function renderReview(d) {
    var card = $('reviewCard');
    card.hidden = false;
    card.innerHTML = '';
    var score = document.createElement('div');
    score.className = 'review-score';
    var C = 2 * Math.PI * 32;
    var color = d.score >= 90 ? '#34d399' : d.score >= 75 ? '#fbbf24' : '#fb7185';
    score.innerHTML = '<svg width="78" height="78" viewBox="0 0 78 78">'
      + '<circle cx="39" cy="39" r="32" fill="none" stroke="var(--panel2)" stroke-width="7"/>'
      + '<circle cx="39" cy="39" r="32" fill="none" stroke="' + color + '" stroke-width="7" stroke-linecap="round"'
      + ' stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - d.score / 100)).toFixed(1) + '"/>'
      + '</svg><div class="rs-num" style="color:' + color + '">' + d.score + '</div>';
    var checks = document.createElement('div');
    checks.className = 'review-checks';
    (d.checks || []).forEach(function (c) {
      var line = document.createElement('div');
      line.className = 'check-line';
      var mark = document.createElement('span');
      mark.className = c.pass ? 'c-ok' : 'c-no';
      mark.textContent = (c.pass ? '✓ ' : '✗ ') + c.name + '：';
      line.appendChild(mark);
      line.appendChild(document.createTextNode(c.note || ''));
      checks.appendChild(line);
    });
    card.appendChild(score);
    card.appendChild(checks);
  }

  function fmtDuration(ms) {
    return ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : ms + 'ms';
  }

  function renderStats(s) {
    var stats = $('runStats');
    stats.innerHTML = '';
    [
      ['耗时', fmtDuration(s.durationMs || 0)],
      ['工具调用', s.tools],
      ['研究笔记', s.notes],
      ['图表', s.charts],
      ['评分', s.score]
    ].filter(function (p) { return p[1] !== null && p[1] !== undefined; }).forEach(function (p) {
      var chip = document.createElement('span');
      chip.className = 'stat-chip';
      var b = document.createElement('b');
      b.textContent = String(p[1]);
      chip.appendChild(document.createTextNode(p[0] + ' '));
      chip.appendChild(b);
      stats.appendChild(chip);
    });
  }

  function runMission(goal) {
    goal = (goal || '').trim();
    if (!goal || state.running) return;
    resetRunUI();
    state.running = true;
    state.controller = new AbortController();
    state.runActive = true;
    $('backToRun').hidden = true;
    $('runBtn').disabled = true;

    sseRequest('/api/mission', { goal: goal }, {
      mission: function (d) {
        $('runTitle').textContent = d.title || goal;
        $('runMode').textContent = '模式：' + (d.mode === 'llm' ? '大模型在线增强' : '离线演示引擎') + ' · 团队：' + (d.agents || []).map(function (a) { return a.name; }).join(' / ');
        buildStepper(d.agents);
        buildLiveMap(d.agents);
      },
      plan: function (d) {
        state.stepStates = (d.steps || []).map(function (s) {
          return { id: s.id, agent: s.agent, title: s.title, status: 'pending' };
        });
        var list = $('planList');
        list.innerHTML = '';
        (d.steps || []).forEach(function (s, i) {
          var item = document.createElement('div');
          item.className = 'plan-step';
          item.id = 'plan-' + s.id;
          var ico = document.createElement('span');
          ico.className = 'ps-ico';
          ico.textContent = '○';
          var agent = document.createElement('span');
          agent.className = 'ps-agent';
          agent.textContent = 's' + (i + 1) + '·' + s.agent;
          var txt = document.createElement('span');
          txt.textContent = s.title + ' — ' + (s.detail || '');
          item.appendChild(ico);
          item.appendChild(agent);
          item.appendChild(txt);
          if (s.group) {
            var gb = document.createElement('span');
            gb.className = 'ps-group';
            gb.textContent = '⚡ 并行组 ' + s.group;
            item.appendChild(gb);
          }
          var time = document.createElement('span');
          time.className = 'ps-time';
          item.appendChild(time);
          list.appendChild(item);
        });
        setStepEl('planner', 'done');
        onAgentDone('planner');
        var wc = $('wideChips');
        if (wc) {
          wc.innerHTML = '';
          if (d.wideItems && d.wideItems.length) {
            var wl = document.createElement('span');
            wl.className = 'wc-label';
            wl.textContent = '🧭 广域并行 · ' + d.wideItems.length + ' 个对象，各派一名研究员独立检索：';
            wc.appendChild(wl);
            d.wideItems.forEach(function (it) {
              var chip = document.createElement('span');
              chip.className = 'wc-chip';
              chip.textContent = it;
              wc.appendChild(chip);
            });
            wc.hidden = false;
          } else {
            wc.hidden = true;
          }
        }
        addMsgItem({
          from: '🗺️ 规划师', to: '团队',
          text: '任务拆解为 ' + (d.steps || []).length + ' 步，开始执行！'
        });
      },
      agent: function (d) {
        if (d.status === 'working') { onAgentWorking(d.key); flashNode(d.key); }
        else onAgentDone(d.key);
      },
      msg: function (d) { addMsgItem(d); mapPacket(d.from, d.to); },
      gate: showGate,
      note: addNoteItem,
      span: addSpanItem,
      artifact: function (d) {
        if (d.kind === 'chart' && d.svg) {
          state.charts[d.id] = d.svg;
          scheduleReportRender();
        }
      },
      chunk: function (d) {
        state.reportText += d.text || '';
        scheduleReportRender();
      },
      review: renderReview,
      error: function (d) {
        addMsgItem({ from: '⚠ 系统', to: '你', text: d.message || '发生错误' });
      },
      done: function (d) {
        state.reportText = d.report || state.reportText;
        state.openMissionId = d.missionId;
        renderReport();
        renderStats(d.stats || {});
        $('copyBtn').hidden = false;
        $('downloadBtn').hidden = false;
        loadMissions();
        if (state.view === 'evolution') { renderEvolution(); renderSelfcheck(); }
      }
    }, state.controller.signal).catch(function (err) {
      if (!(err && err.name === 'AbortError')) {
        addMsgItem({ from: '⚠ 系统', to: '你', text: (err && err.message || '请求失败') + ' —— 若直接双击打开了页面，请先双击「启动AgentHive.bat」' });
      }
    }).then(function () {
      state.running = false;
      state.controller = null;
      state.runActive = false;
      $('backToRun').hidden = true;
      $('runBtn').disabled = false;
    });
  }

  // ---------- 任务档案 ----------
  function loadMissions() {
    return fetch('/api/missions')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        state.missions = d.missions || [];
        renderMissions();
        populateHeroStats(state.lastStatus || { corpusEntries: 0, tools: 0 });
        $('sbMissions').textContent = '任务 ' + state.missions.length + ' 个';
      })
      .catch(function () { });
  }

  function renderMissions() {
    var list = $('missionList');
    list.innerHTML = '';
    state.missions.forEach(function (m) {
      var item = document.createElement('div');
      item.className = 'mission-item';
      var title = document.createElement('span');
      title.className = 'm-title';
      title.textContent = m.title || '任务';
      title.title = m.goal || '';
      item.appendChild(title);
      if (m.score !== null && m.score !== undefined) {
        var score = document.createElement('span');
        score.className = 'm-score';
        score.textContent = m.score + '分';
        item.appendChild(score);
      }
      var time = document.createElement('span');
      time.className = 'm-time';
      time.textContent = new Date(m.createdAt).toLocaleString('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
      });
      item.appendChild(time);
      var del = document.createElement('button');
      del.className = 'm-del';
      del.textContent = '×';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        fetch('/api/missions/' + m.id, { method: 'DELETE' })
          .catch(function () { })
          .then(function () {
            loadMissions();
            if (m.id === state.openMissionId) {
              state.openMissionId = null;
              $('missionRun').hidden = true;
              $('missionInput').hidden = false;
              $('backToRun').hidden = true;
            }
          });
      });
      item.appendChild(del);
      item.addEventListener('click', function () { openMission(m.id); });
      list.appendChild(item);
    });
  }

  function openMission(id) {
    if (state.running && state.controller) state.controller.abort(); // 回放优先：中止正在直播的任务
    state.openMissionId = id;
    switchView('mission');
    resetRunUI();
    fetch('/api/missions/' + id)
      .then(function (r) { if (!r.ok) throw new Error('not found'); return r.json(); })
      .then(function (d) {
        var m = d.mission;
        $('runTitle').textContent = m.title || '任务';
        $('runMode').textContent = '历史回放 · ' + new Date(m.createdAt).toLocaleString('zh-CN', { hour12: false });
        var rolenames = {
          planner: ['🗺️', '规划师'], researcher: ['🔍', '研究员'], analyst: ['📊', '分析师'],
          engineer: ['🛠️', '工程师'], writer: ['✍️', '写手'], reviewer: ['✅', '审校']
        };
        buildStepper(Object.keys(rolenames).map(function (key) {
          return { key: key, emoji: rolenames[key][0], name: rolenames[key][1] };
        }));
        document.querySelectorAll('#stepper .step').forEach(function (el) { el.classList.add('done'); });
        var list = $('planList');
        (m.plan || []).forEach(function (s, i) {
          state.stepStates.push({ id: s.id, agent: s.agent, title: s.title, status: 'done' });
          var item = document.createElement('div');
          item.className = 'plan-step done';
          item.textContent = 's' + (i + 1) + '·' + s.agent + ' ' + s.title;
          list.appendChild(item);
        });
        refreshProgress();
        (m.spans || []).forEach(addSpanItem);
        var ml = $('msgList');
        ml.innerHTML = '';
        if ((m.messages || []).length) m.messages.forEach(addMsgItem);
        else ml.innerHTML = '<div class="mini-empty">该任务早于消息存档功能，未记录总线</div>';
        var nl = $('noteList');
        nl.innerHTML = '';
        if ((m.notes || []).length) m.notes.forEach(addNoteItem);
        else nl.innerHTML = '<div class="mini-empty">该任务早于笔记存档功能</div>';
        $('noteCount').textContent = String((m.notes || []).length);
        (m.artifacts || []).forEach(function (a) {
          if (a.kind === 'chart' && a.svg) state.charts[a.id] = a.svg;
        });
        if (m.review) renderReview(m.review);
        state.reportText = m.report || '';
        renderReport();
        renderStats({ durationMs: m.durationMs, tools: (m.spans || []).length, notes: (m.plan || []).length, score: m.review ? m.review.score : null });
        $('copyBtn').hidden = false;
        $('downloadBtn').hidden = false;
      })
      .catch(function () { });
  }

  // ---------- 工具箱 ----------
  function loadTools() {
    fetch('/api/tools')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var grid = $('toolGrid');
        grid.innerHTML = '';
        (d.tools || []).forEach(function (t) {
          var card = document.createElement('div');
          card.className = 'tool-card spot';
          var head = document.createElement('div');
          head.className = 't-head';
          var emoji = document.createElement('div');
          emoji.className = 't-emoji';
          emoji.textContent = TOOL_ICON[t.name] || '🧰';
          var nameBox = document.createElement('div');
          var name = document.createElement('div');
          name.className = 't-name';
          name.textContent = t.name;
          var title = document.createElement('div');
          title.className = 't-title';
          title.textContent = t.title || '';
          nameBox.appendChild(name);
          nameBox.appendChild(title);
          head.appendChild(emoji);
          head.appendChild(nameBox);
          var desc = document.createElement('div');
          desc.className = 't-desc';
          desc.textContent = t.description || '';
          var meta = document.createElement('div');
          meta.className = 't-meta';
          var calls = document.createElement('span');
          calls.className = 't-tag';
          calls.textContent = '已调用 ' + (t.calls || 0) + ' 次';
          meta.appendChild(calls);
          var params = t.inputSchema && t.inputSchema.properties ? Object.keys(t.inputSchema.properties) : [];
          var ptag = document.createElement('span');
          ptag.className = 't-tag';
          ptag.textContent = '参数: ' + (params.length ? params.join(', ') : '无');
          meta.appendChild(ptag);
          card.appendChild(head);
          card.appendChild(desc);
          card.appendChild(meta);

          // Try-it 控制台：按 Schema 生成表单，直接执行工具
          var tryBtn = document.createElement('button');
          tryBtn.className = 't-run2';
          tryBtn.textContent = '▶ 试一试';
          var form = document.createElement('div');
          form.className = 't-form';
          form.hidden = true;
          var result = document.createElement('div');
          result.className = 't-result';
          result.hidden = true;
          var props = (t.inputSchema && t.inputSchema.properties) || {};
          var required = (t.inputSchema && t.inputSchema.required) || [];
          var fields = [];
          Object.keys(props).forEach(function (pname) {
            var p = props[pname];
            var label = document.createElement('label');
            var nameLine = document.createElement('span');
            nameLine.className = 'tf-name';
            nameLine.textContent = pname;
            if (required.indexOf(pname) >= 0) {
              var req = document.createElement('span');
              req.className = 'req';
              req.textContent = ' *';
              nameLine.appendChild(req);
            }
            if (p.description) {
              var d2 = document.createElement('span');
              d2.className = 'tf-desc';
              d2.textContent = '（' + p.description + '）';
              nameLine.appendChild(d2);
            }
            var input;
            if (p.type === 'array' || p.type === 'object') {
              input = document.createElement('textarea');
              input.placeholder = p.type === 'array' ? '[{"label":"示例","value":1}]' : '{"key": "value"}';
            } else {
              input = document.createElement('input');
              input.type = p.type === 'number' ? 'number' : 'text';
              input.placeholder = p.description ? String(p.description).slice(0, 40) : pname;
            }
            label.appendChild(nameLine);
            label.appendChild(input);
            form.appendChild(label);
            fields.push({ name: pname, type: p.type || 'string', input: input });
          });
          var exec = document.createElement('button');
          exec.className = 't-run2';
          exec.textContent = '⚡ 执行';
          exec.addEventListener('click', function () {
            var args = {};
            try {
              fields.forEach(function (f) {
                var raw = f.input.value.trim();
                if (raw === '') return;
                if (f.type === 'number') args[f.name] = Number(raw);
                else if (f.type === 'array' || f.type === 'object') args[f.name] = JSON.parse(raw);
                else args[f.name] = raw;
              });
            } catch (e) {
              result.hidden = false;
              result.textContent = '参数 JSON 解析失败：' + e.message;
              return;
            }
            exec.disabled = true;
            exec.textContent = '执行中…';
            fetch('/api/tools/' + t.name + '/invoke', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ args: args })
            }).then(function (r) { return r.json(); }).then(function (d) {
              result.hidden = false;
              result.textContent = JSON.stringify(d, null, 2);
            }).catch(function (e) {
              result.hidden = false;
              result.textContent = '请求失败：' + e.message;
            }).then(function () {
              exec.disabled = false;
              exec.textContent = '⚡ 执行';
              loadTools();
            });
          });
          form.appendChild(exec);
          form.appendChild(result);
          tryBtn.addEventListener('click', function () { form.hidden = !form.hidden; });
          card.appendChild(tryBtn);
          card.appendChild(form);
          card.appendChild(result);
          grid.appendChild(card);
        });
      })
      .catch(function () { });
  }

  // ---------- 轨迹 ----------
  function renderTrace() {
    var body = $('traceBody');
    body.innerHTML = '';
    if (!state.spans.length) {
      var empty = document.createElement('div');
      empty.className = 'report-empty';
      empty.innerHTML = '暂无轨迹。<br /><small>去任务台启动一次任务，这里就会出现完整瀑布图。</small>';
      body.appendChild(empty);
      return;
    }
    var total = 1;
    state.spans.forEach(function (s) {
      total = Math.max(total, (s.at || 0) + (s.durationMs || 0));
    });
    state.spans.forEach(function (s) {
      var row = document.createElement('div');
      row.className = 'trace-row';
      var agent = document.createElement('div');
      agent.className = 'tr-agent';
      agent.textContent = (s.agent || '') + ' · ' + (s.tool || '');
      var step = document.createElement('span');
      step.textContent = s.summary || '';
      agent.appendChild(step);
      var lane = document.createElement('div');
      lane.className = 'trace-lane';
      var bar = document.createElement('div');
      bar.className = 'trace-bar';
      bar.style.left = ((s.at || 0) / total * 100).toFixed(2) + '%';
      bar.style.width = Math.max(0.8, (s.durationMs || 0) / total * 100).toFixed(2) + '%';
      lane.appendChild(bar);
      var ms = document.createElement('div');
      ms.className = 'tr-ms';
      ms.textContent = (s.durationMs || 0) + 'ms';
      row.appendChild(agent);
      row.appendChild(lane);
      row.appendChild(ms);
      body.appendChild(row);
    });
  }

  // ---------- 对话 ----------
  function chatWelcome() {
    var chat = $('chat');
    chat.innerHTML = '';
    var div = document.createElement('div');
    div.className = 'msg agent';
    var avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = '🐝';
    var wrap = document.createElement('div');
    wrap.className = 'bubble-wrap';
    var bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = MD.render(
      '你好，我是 **AgentHive** 的对话助手 🐝\n这里适合**快速问答**（回答会先检索语料并附来源）。\n要产出完整报告，请去「任务台」下达目标，智能体团队会分头干活。\n下面这些问题可以直接点：'
    );
    var chips = document.createElement('div');
    chips.className = 'chat-chips';
    CHAT_EXAMPLES.forEach(function (text) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'src-chip';
      chip.textContent = text;
      chip.addEventListener('click', function () { sendChat(text); });
      chips.appendChild(chip);
    });
    wrap.appendChild(bubble);
    wrap.appendChild(chips);
    div.appendChild(avatar);
    div.appendChild(wrap);
    chat.appendChild(div);
  }

  function addChatMsg(role, text) {
    var chat = $('chat');
    var div = document.createElement('div');
    div.className = 'msg ' + role;
    var avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = role === 'user' ? '🙂' : '🐝';
    var wrap = document.createElement('div');
    wrap.className = 'bubble-wrap';
    var bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (role === 'user') bubble.textContent = text;
    else bubble.innerHTML = MD.render(text);
    wrap.appendChild(bubble);
    div.appendChild(avatar);
    div.appendChild(wrap);
    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;
    return { div: div, wrap: wrap, bubble: bubble };
  }

  function sendChat(text) {
    text = (text || '').trim();
    if (!text || state.chatBusy) return;
    state.chatBusy = true;
    $('chatInput').value = '';
    addChatMsg('user', text);
    var shell = addChatMsg('agent', '');
    shell.bubble.classList.add('typing');
    shell.bubble.textContent = '';
    var buf = { text: '' };
    var stepsEl = document.createElement('div');
    stepsEl.className = 'sources';
    shell.wrap.insertBefore(stepsEl, shell.bubble);
    var sourcesEl = document.createElement('div');
    sourcesEl.className = 'sources';
    shell.wrap.insertBefore(sourcesEl, shell.bubble.nextSibling);
    state.history.push({ role: 'user', content: text });
    var chatCtrl = new AbortController();

    sseRequest('/api/chat', { message: text, history: state.history.slice(-10) }, {
      span: function (d) {
        var chip = document.createElement('span');
        chip.className = 'src-chip';
        chip.textContent = (TOOL_ICON[d.tool] || '🔧') + ' ' + (d.summary || d.tool);
        stepsEl.appendChild(chip);
      },
      delta: function (d) {
        buf.text += d.text || '';
        shell.bubble.innerHTML = MD.render(buf.text);
        $('chat').scrollTop = $('chat').scrollHeight;
      },
      sources: function (d) {
        (d.items || []).forEach(function (s) {
          var chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'src-chip';
          chip.textContent = '📄 ' + (s.title || '');
          var detail = null;
          chip.addEventListener('click', function () {
            if (!detail) {
              detail = document.createElement('div');
              detail.className = 'src-detail';
              detail.textContent = s.text || '';
              sourcesEl.appendChild(detail);
            } else {
              detail.remove();
              detail = null;
            }
          });
          sourcesEl.appendChild(chip);
        });
      },
      error: function (d) {
        shell.bubble.innerHTML = MD.render('⚠ ' + (d.message || '对话异常'));
      },
      done: function () {
        shell.bubble.classList.remove('typing');
        shell.bubble.innerHTML = MD.render(buf.text);
        state.history.push({ role: 'agent', content: buf.text });
        state.chatBusy = false;
        $('chat').scrollTop = $('chat').scrollHeight;
      }
    }, chatCtrl.signal).catch(function (err) {
      shell.bubble.classList.remove('typing');
      shell.bubble.textContent = '⚠ ' + (err && err.message || '请求失败') + '（若直接双击打开了页面，请先双击「启动AgentHive.bat」）';
      state.chatBusy = false;
    });
  }

  // ---------- 状态栏 / 命令面板 ----------
  function updateStatusbar(d) {
    $('sbMode').textContent = '模式：' + (d.mode === 'llm'
      ? '大模型在线（' + (d.llmSource === 'local' ? '本地' : '云端') + '）'
      : '离线演示引擎');
    if (d.hitlGate) $('sbMode').textContent += ' · HITL 门开';
    $('sbCorpus').textContent = '语料 ' + d.corpusEntries + ' 条';
    $('sbTools').textContent = '工具 ' + d.tools + ' 个';
    if (window.__MD_DEGRADED__) $('sbMode').textContent += ' · MD 降级';
  }
  function tickUptime() {
    fetch('/api/health')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        $('sbUptime').textContent = '已运行 ' + fmtDuration(Math.floor((d.uptime || 0) * 1000));
      })
      .catch(function () { });
  }

  var paletteState = { items: [], active: 0 };
  function paletteCommands() {
    return [
      { ico: '🚀', label: '打开任务台', hint: '视图', run: function () { switchView('mission'); } },
      { ico: '💬', label: '打开对话', hint: '视图', run: function () { switchView('chat'); } },
      { ico: '🧰', label: '打开工具箱', hint: '视图', run: function () { switchView('tools'); } },
      { ico: '📈', label: '打开轨迹', hint: '视图', run: function () { switchView('trace'); renderTrace(); } },
      { ico: '🌙', label: '切换明暗主题', hint: '外观', run: toggleTheme },
      { ico: '❓', label: '查看使用指南', hint: '帮助', run: showTour }
    ].concat(EXAMPLES.map(function (ex) {
      return {
        ico: ex.emoji,
        label: '运行示例：' + ex.title,
        hint: ex.tag,
        run: function () { switchView('mission'); runMission(ex.goal); }
      };
    }));
  }
  function setPaletteActive(i) {
    paletteState.active = i;
    qsAll($('paletteList'), '.palette-item').forEach(function (el, j) {
      el.classList.toggle('active', j === i);
    });
  }
  function renderPalette(query) {
    var q = String(query || '').toLowerCase();
    var items = paletteCommands().filter(function (c) {
      return !q || c.label.toLowerCase().indexOf(q) >= 0;
    });
    paletteState.items = items;
    paletteState.active = 0;
    var list = $('paletteList');
    list.innerHTML = '';
    items.forEach(function (c, i) {
      var item = document.createElement('div');
      item.className = 'palette-item' + (i === 0 ? ' active' : '');
      var ico = document.createElement('span');
      ico.className = 'p-ico';
      ico.textContent = c.ico;
      var label = document.createElement('span');
      label.className = 'p-label';
      label.textContent = c.label;
      var hint = document.createElement('span');
      hint.className = 'p-hint';
      hint.textContent = c.hint || '';
      item.appendChild(ico);
      item.appendChild(label);
      item.appendChild(hint);
      item.addEventListener('click', function () {
        closePalette();
        c.run();
      });
      list.appendChild(item);
    });
  }
  function openPalette() {
    $('palette').hidden = false;
    $('paletteInput').value = '';
    renderPalette('');
    $('paletteInput').focus();
  }
  function closePalette() { $('palette').hidden = true; }

  // ---------- 状态 / 主题 ----------
  function loadStatus() {
    fetch('/api/status')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var dot = document.querySelector('#statusPill .dot');
        if (d.mode === 'llm') {
          dot.classList.add('ok');
          $('statusText').textContent = '大模型在线 · ' + (d.model || '');
          $('statusPill').title = '规划/润色/评审由大模型增强；工具与编排逻辑不变';
        } else {
          $('statusText').textContent = '离线演示引擎 · 语料' + d.corpusEntries + '条';
          $('statusPill').title = '未配置 LLM_API_KEY。多智能体编排、工具、图表全部可用；配置后规划与成稿由大模型增强';
        }
    updateStatusbar(d);
    populateHeroStats(d);
    state.lastStatus = d;
    var banner = $('offlineBanner');
    if (banner) banner.hidden = d.mode !== 'offline';
    var stale = $('staleBanner');
    if (stale) stale.hidden = !d.codeChangedAt;
    if (d.startedAt) {
      $('sbMode').textContent += ' · 启动于 ' + new Date(d.startedAt).toLocaleTimeString('zh-CN', { hour12: false });
    }
    if (d.version && d.version.sha) $('sbMode').textContent += ' · @' + d.version.sha;
      })
      .catch(function () {
        $('statusText').textContent = '未连接服务 · 请先启动';
      });
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('ah.theme', state.theme);
    $('themeBtn').textContent = state.theme === 'dark' ? '🌙' : '☀️';
  }

  // ---------- 樱花动漫模式 ----------
  function applyAnime(on) {
    state.anime = on;
    document.documentElement.setAttribute('data-anime', on ? '1' : '0');
    localStorage.setItem('ah.anime', on ? '1' : '0');
    var btn = $('animeBtn');
    if (btn) btn.classList.toggle('active', on);
    var box = $('petals');
    if (!box) return;
    if (on) {
      if (!box.children.length) {
        for (var i = 0; i < 14; i++) {
          var p = document.createElement('div');
          p.className = 'petal';
          p.style.left = (Math.random() * 100).toFixed(1) + '%';
          p.style.width = p.style.height = (8 + Math.random() * 10).toFixed(0) + 'px';
          p.style.animationDuration = (7 + Math.random() * 8).toFixed(1) + 's';
          p.style.animationDelay = (-Math.random() * 12).toFixed(1) + 's';
          box.appendChild(p);
        }
      }
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        if ($('palette').hidden) openPalette(); else closePalette();
        return;
      }
      if (e.key === 'Escape' && !$('palette').hidden) closePalette();
    });
    $('palette').addEventListener('click', function (e) {
      if (e.target === $('palette')) closePalette();
    });
    $('paletteInput').addEventListener('input', function () {
      renderPalette($('paletteInput').value);
    });
    $('paletteInput').addEventListener('keydown', function (e) {
      var items = paletteState.items;
      if (e.key === 'ArrowDown' && items.length) {
        e.preventDefault();
        setPaletteActive(Math.min(paletteState.active + 1, items.length - 1));
      } else if (e.key === 'ArrowUp' && items.length) {
        e.preventDefault();
        setPaletteActive(Math.max(paletteState.active - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var c = items[paletteState.active];
        if (c) { closePalette(); c.run(); }
      } else if (e.key === 'Escape') {
        closePalette();
      }
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () {
        switchView(t.getAttribute('data-view'));
        if (t.getAttribute('data-view') === 'trace') renderTrace();
      });
    });
    $('menuBtn').addEventListener('click', function () { document.body.classList.add('side-open'); });
    $('overlay').addEventListener('click', function () { document.body.classList.remove('side-open'); });
    $('themeBtn').addEventListener('click', toggleTheme);
    $('gateApprove').addEventListener('click', function () { answerGate(true); });
    $('gateReject').addEventListener('click', function () { answerGate(false); });
    $('statusPill').addEventListener('click', openModelModal);
    $('bannerConnect').addEventListener('click', openModelModal);
    $('mmClose').addEventListener('click', closeModelModal);
    $('modelModal').addEventListener('click', function (e) {
      if (e.target === $('modelModal')) closeModelModal();
    });
    $('mmConnect').addEventListener('click', function () {
      var key = $('mmKey').value.trim();
      if (!key) { $('mmResult').textContent = '请先粘贴 API Key'; return; }
      $('mmResult').textContent = '校验中…';
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          llmApiKey: key,
          llmBaseUrl: $('mmBase').value.trim() || undefined,
          persist: $('mmPersist').checked
        })
      }).then(function (r) {
        return r.json().then(function (d) { return { status: r.status, d: d }; });
      }).then(function (x) {
        if (x.status === 200 && x.d.ok) {
          $('mmResult').textContent = '✓ 接入成功：' + (x.d.llm.source === 'local' ? '本地' : '云端') + ' · ' + x.d.llm.model + ($('mmPersist').checked ? '（已写入 .env）' : '');
          $('mmKey').value = '';
          loadStatus();
        } else {
          $('mmResult').textContent = '✗ ' + (x.d.error || '接入失败');
        }
      }).catch(function (e) { $('mmResult').textContent = '✗ ' + e.message; });
    });
    $('mmProbe').addEventListener('click', function () {
      $('mmProbeResult').textContent = '扫描中…';
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ probeLocal: true })
      }).then(function (r) { return r.json(); }).then(function (d) {
        $('mmProbeResult').textContent = d.probeLocal && d.probeLocal.found
          ? '✓ 检测到本地模型并已接入'
          : '未发现本地 Ollama（127.0.0.1:11434）';
        loadStatus();
      }).catch(function (e) { $('mmProbeResult').textContent = '✗ ' + e.message; });
    });
    $('hitlToggle').addEventListener('change', function () {
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hitlGate: $('hitlToggle').checked })
      }).catch(function () { });
    });
    $('animeBtn').addEventListener('click', function () { applyAnime(!state.anime); });
    $('helpBtn').addEventListener('click', showTour);
    $('tourDone').addEventListener('click', hideTour);
    $('tour').addEventListener('click', function (e) {
      if (e.target === $('tour')) hideTour();
    });
    $('newMission').addEventListener('click', function () {
      switchView('mission');
      $('missionRun').hidden = true;
      $('missionInput').hidden = false;
      $('backToRun').hidden = !state.runActive;
      $('goalInput').focus();
    });
    $('backToRun').addEventListener('click', function () {
      $('missionInput').hidden = true;
      $('missionRun').hidden = false;
      $('backToRun').hidden = true;
    });
    $('runBtn').addEventListener('click', function () { runMission($('goalInput').value); });
    $('goalInput').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') runMission($('goalInput').value);
    });
    EXAMPLES.forEach(function (ex) {
      var card = document.createElement('div');
      card.className = 'example-card spot';
      var emoji = document.createElement('div');
      emoji.className = 'e-emoji';
      emoji.textContent = ex.emoji;
      var tag = document.createElement('span');
      tag.className = 'e-tag';
      tag.textContent = ex.tag;
      var title = document.createElement('div');
      title.className = 'e-title';
      title.textContent = ex.title;
      var desc = document.createElement('div');
      desc.className = 'e-desc';
      desc.textContent = ex.desc;
      var go = document.createElement('div');
      go.className = 'e-go';
      go.textContent = '▶ 点卡片立即开跑';
      card.appendChild(emoji);
      card.appendChild(tag);
      card.appendChild(title);
      card.appendChild(desc);
      card.appendChild(go);
      card.addEventListener('click', function () {
        $('goalInput').value = ex.goal;
        runMission(ex.goal);
      });
      $('exampleGrid').appendChild(card);
    });
    $('copyBtn').addEventListener('click', function () {
      navigator.clipboard.writeText(state.reportText).then(function () {
        $('copyBtn').textContent = '✓ 已复制';
        setTimeout(function () { $('copyBtn').textContent = '复制'; }, 1200);
      }).catch(function () { });
    });
    $('downloadBtn').addEventListener('click', function () {
      var blob = new Blob([state.reportText], { type: 'text/markdown;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'AgentHive-报告-' + Date.now() + '.md';
      a.click();
      URL.revokeObjectURL(a.href);
    });
    $('composer').addEventListener('submit', function (e) {
      e.preventDefault();
      sendChat($('chatInput').value);
    });
    // 光标跟随聚光：示例卡/工具卡打光
    document.addEventListener('mousemove', function (e) {
      var card = e.target && e.target.closest ? e.target.closest('.spot') : null;
      if (!card || typeof card.getBoundingClientRect !== 'function') return;
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    }, { passive: true });
    window.addEventListener('resize', positionGlider);
    var tabsNav = document.querySelector('.tabs');
    if (tabsNav) tabsNav.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
      var idx = -1;
      tabs.forEach(function (t, i) { if (t.classList.contains('active')) idx = i; });
      var next = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
      switchView(tabs[next].getAttribute('data-view'));
      if (tabs[next].focus) tabs[next].focus();
    });
    $('chatInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendChat($('chatInput').value);
      }
    });
  }

  // 脚本异常可见化：出错时页面底部弹出横幅，方便直接反馈
  window.addEventListener('error', function (e) {
    try {
      var banner = document.createElement('div');
      banner.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99;'
        + 'background:rgba(251,113,133,.96);color:#fff;padding:10px 14px;border-radius:12px;'
        + 'font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.4);line-height:1.6';
      banner.textContent = '⚠ 页面脚本异常：' + (e.message || 'unknown') + ' —— 请截图这个提示发给助手';
      document.body.appendChild(banner);
      setTimeout(function () { banner.remove(); }, 20000);
    } catch (err) { /* 忽略 */ }
  });

  function init() {
    fetch('/api/settings').then(function (r) { return r.json(); }).then(function (d) {
      $('hitlToggle').checked = Boolean(d.hitlGate);
    }).catch(function () { });
    document.documentElement.setAttribute('data-theme', state.theme);
    $('themeBtn').textContent = state.theme === 'dark' ? '🌙' : '☀️';
    if (localStorage.getItem('ah.anime') === '1') applyAnime(true);
    bindEvents();
    positionGlider();
    chatWelcome();
    loadStatus();
    loadMissions();
    loadTools();
    tickUptime();
    setInterval(tickUptime, 30000);
    if (!localStorage.getItem('ah.onboarded')) showTour();
  }

  init();
})();
