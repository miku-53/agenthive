// 向量检索适配器：有可用模型（OpenAI 兼容 /v1/embeddings，如本地 Ollama）时
// 自动建 embedding 索引做 RRF 混合检索；无模型时保持关闭，search 自动落回
// BM25+同义词扩展。零依赖、可降级、查询向量带缓存。
const config = require('../config');

const docVectors = new Map(); // entryId → number[]
const queryCache = new Map();
let ready = false;
let building = false;
let model = null;
let failCount = 0;

function embedBase() {
  if (config.llm.enabled) return config.llm.baseUrl;
  if (config.localModel.enabled) return config.localModel.baseUrl;
  return null;
}

async function embed(texts) {
  const base = embedBase();
  if (!base) throw new Error('no embedding provider');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(base + '/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.llm.apiKey ? { Authorization: 'Bearer ' + config.llm.apiKey } : {})
      },
      body: JSON.stringify({ model: model || config.embedModel, input: texts }),
      signal: controller.signal
    });
    if (!res.ok) throw new Error('embeddings ' + res.status);
    const data = await res.json();
    const arr = Array.isArray(data.data) ? data.data.slice() : [];
    arr.sort((a, b) => (a.index || 0) - (b.index || 0));
    if (arr.length !== texts.length) throw new Error('embedding 数量不匹配');
    return arr.map((d) => d.embedding);
  } finally {
    clearTimeout(timer);
  }
}

async function probeAndBuild(log) {
  if (ready || building || failCount > 2 || !config.embedEnabled) return;
  building = true;
  try {
    await embed(['ping']); // 探测可用性
    const rag = require('./index');
    const entries = rag.allEntries();
    model = config.embedModel;
    const BATCH = 8;
    for (let i = 0; i < entries.length; i += BATCH) {
      const slice = entries.slice(i, i + BATCH);
      const vecs = await embed(slice.map((e) => e.title + ' ' + e.text));
      slice.forEach((e, j) => docVectors.set(e.id, vecs[j]));
    }
    ready = true;
    if (log) log('[vector] embedding 索引就绪（' + docVectors.size + ' 条 · ' + model + '），混合检索已启用');
  } catch (err) {
    failCount += 1;
    if (log) log('[vector] embedding 不可用，保持 BM25+同义词兜底：' + err.message);
  } finally {
    building = false;
  }
}

async function queryVec(text) {
  const key = String(text || '');
  if (queryCache.has(key)) return queryCache.get(key);
  if (!ready) return null;
  try {
    const vecs = await embed([key]);
    const v = vecs[0] || null;
    if (queryCache.size > 200) queryCache.clear();
    queryCache.set(key, v);
    return v;
  } catch (err) {
    return null;
  }
}

function cos(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

function vecFor(entryId) { return docVectors.get(entryId) || null; }
function isReady() { return ready; }

function getModel() { return model; }

module.exports = { probeAndBuild, queryVec, cos, vecFor, isReady, getModel };
