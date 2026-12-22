// 轻量 Markdown 渲染器：零依赖；先整体 HTML 转义再按块解析，天然防注入。
// 支持：标题、粗斜体、行内代码、代码块、列表、引用、表格、链接、分隔线。
// 浏览器暴露 window.MD；Node（测试）环境走 module.exports。
var MD = (function () {
  'use strict';

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, function (_, c) { return '<code>' + c + '</code>'; })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|[^\w_])_([^_\n]+)_(?![A-Za-z0-9])/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }

  function renderTable(rows) {
    var cells = rows.map(function (r) {
      return r.replace(/^\s*\|/, '').replace(/\|\s*$/, '')
        .replace(/\\\|/g, '\u0000')
        .split('|')
        .map(function (c) { return c.trim().replace(/\u0000/g, '|'); });
    });
    var head = cells[0];
    var body = cells.slice(2);
    var html = '<table><thead><tr>';
    head.forEach(function (c) { html += '<th>' + inline(esc(c)) + '</th>'; });
    html += '</tr></thead><tbody>';
    body.forEach(function (row) {
      html += '<tr>';
      head.forEach(function (_, i) { html += '<td>' + inline(esc(row[i] || '')) + '</td>'; });
      html += '</tr>';
    });
    return html + '</tbody></table>';
  }

  function render(src) {
    var lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }

      var fence = line.match(/^```(.*)$/);
      if (fence) {
        var lang = (fence[1] || '').trim().split(/\s+/)[0] || '';
        var buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        out.push('<pre><code' + (lang ? ' class="lang-' + lang + '"' : '') + '>' + esc(buf.join('\n')) + '</code></pre>');
        continue;
      }

      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        var rows = [line];
        i++;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(lines[i]); i++; }
        out.push(renderTable(rows));
        continue;
      }

      var h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        var lvl = h[1].length; // # → h1…#### → h4，与 .report-view h1/h2/h3 样式对齐
        out.push('<h' + lvl + '>' + inline(esc(h[2])) + '</h' + lvl + '>');
        i++;
        continue;
      }

      if (/^(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }

      if (/^>\s?/.test(line)) {
        var q = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { q.push(lines[i].replace(/^>\s?/, '')); i++; }
        out.push('<blockquote>' + render(q.join('\n')) + '</blockquote>');
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        var ul = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) { ul.push(lines[i].replace(/^\s*[-*]\s+/, '')); i++; }
        out.push('<ul>' + ul.map(function (x) { return '<li>' + inline(esc(x)) + '</li>'; }).join('') + '</ul>');
        continue;
      }

      if (/^\s*\d+[.、)]\s+/.test(line)) {
        var ol = [];
        while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])) { ol.push(lines[i].replace(/^\s*\d+[.、)]\s+/, '')); i++; }
        out.push('<ol>' + ol.map(function (x) { return '<li>' + inline(esc(x)) + '</li>'; }).join('') + '</ol>');
        continue;
      }

      var para = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) &&
             !/^(```|#{1,4}\s|>\s?|[-*]\s|\d+[.、)]\s|\s*\|)/.test(lines[i])) {
        para.push(lines[i]);
        i++;
      }
      if (!para.length) {
        // 兜底：行首是 | 但不构成合法表格等「没人认领」的行也必须消费，
        // 否则 while 永不前进 → 渲染死循环（流式渲染 chunk 切在表格行中间即可触发）
        para.push(lines[i]);
        i++;
      }
      out.push('<p>' + para.map(function (x) { return inline(esc(x)); }).join('<br>') + '</p>');
    }
    return out.join('\n');
  }

  var api = { render: render, esc: esc };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    window.MD = api;
  }
})();
