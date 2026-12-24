// 本地模型探测（Ollama 等 OpenAI 兼容服务）：有就接入，没有就保持离线引擎
const config = require('./config');

async function probeLocalModel(log) {
  if (!config.localModel.enabled || config.llm.enabled) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    const res = await fetch(config.localModel.baseUrl + '/models', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = await res.json();
    const first = data.data && data.data[0] && data.data[0].id;
    if (!first) return false;
    config.llm.enabled = true;
    config.llm.source = 'local';
    config.llm.baseUrl = config.localModel.baseUrl;
    config.llm.model = first;
    if (log) log('[local-model] 检测到本地模型 ' + first + '，已接入大模型增强');
    return true;
  } catch (err) {
    return false;
  }
}

module.exports = { probeLocalModel };
