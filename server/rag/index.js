// 知识库检索（BM25）：加载 data/corpus/*.json 建倒排索引
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { tokenize } = require('./tokenizer');
const { expandQuery } = require('./synonyms');

const K1 = 1.5;
const B = 0.75;
let index = null;

function loadEntries() {
  const entries = [];
  for (const file of fs.readdirSync(config.corpusDir)) {
    if (!file.endsWith('.json')) continue;
    const arr = JSON.parse(fs.readFileSync(path.join(config.corpusDir, file), 'utf8'));
    if (!Array.isArray(arr)) continue;
    for (const e of arr) {
      entries.push({
        id: String(e.id || file + '-' + entries.length),
        category: String(e.category || 'general'),
        title: String(e.title || '未命名条目'),
        tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
        text: String(e.text || ''),
        data: Array.isArray(e.data) ? e.data : null,
        date: e.date ? String(e.date) : '',
        file: file.replace(/\.json$/, '')
      });
    }
  }
  return entries;
}

function buildIndex() {
  const docs = loadEntries().map((entry) => {
    // 索引侧对称扩展：别名与正名互达
    const tokens = tokenize(expandQuery([entry.title, entry.tags.join(' '), entry.text].join('\n')));
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    return { entry, tf, len: tokens.length };
  });
  const df = new Map();
  for (const d of docs) {
    for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  }
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1);
  index = { docs, df, avgLen: avgLen || 1, total: docs.length };
  return index;
}

function idf(term) {
  const n = index.df.get(term) || 0;
  return Math.log(1 + (index.total - n + 0.5) / (n + 0.5));
}

// search(query, { k=6, category }) → [{ score, entry }]
function search(query, opts = {}) {
  if (!index) buildIndex();
  const k = opts.k || 6;
  // 查询侧扩展：LLM → 大模型/基座模型…，别名查询也能命中正名条目
  const terms = tokenize(expandQuery(query));
  if (!terms.length || !index.total) return [];
  const scores = new Map();
  for (let i = 0; i < index.docs.length; i++) {
    const d = index.docs[i];
    if (opts.category && d.entry.category !== opts.category) continue;
    const norm = K1 * (1 - B + (B * d.len) / index.avgLen);
    let s = 0;
    for (const term of terms) {
      const f = d.tf.get(term);
      if (!f) continue;
      s += (idf(term) * f * (K1 + 1)) / (f + norm);
    }
    if (s > 0) scores.set(i, s);
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([i, score]) => ({ score: Number(score.toFixed(4)), entry: index.docs[i].entry }));
}

function stats() {
  if (!index) buildIndex();
  return { entries: index.total };
}

module.exports = { buildIndex, search, stats };
