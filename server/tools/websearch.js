// 联网检索：配置 SERPER_API_KEY 时真实联网；否则回退内置语料（结果标注 simulated）。
const config = require('../config');
const rag = require('../rag');

async function search(query) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'query 不能为空', simulated: true, results: [] };
  if (config.webSearch.enabled) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(config.webSearch.endpoint, {
        method: 'POST',
        headers: { 'X-API-KEY': config.webSearch.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num: 6 }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('搜索接口返回 ' + res.status);
      const data = await res.json();
      const results = (data.organic || []).slice(0, 6).map((r) => ({
        title: r.title || '',
        snippet: (r.snippet || '').slice(0, 200),
        source: r.link || ''
      }));
      return { ok: true, simulated: false, results };
    } catch (err) {
      // 网络失败 → 静默回退本地语料，保证任务不中断
    }
  }
  const hits = await rag.search(q, { k: 5 });
  return {
    ok: true,
    simulated: true,
    results: hits.map((h) => ({
      title: h.entry.title,
      snippet: h.entry.text.slice(0, 180),
      source: '内置语料 · ' + h.entry.file + '（示意数据）'
    }))
  };
}

module.exports = { search };
