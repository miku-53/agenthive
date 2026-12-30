// 统一配置：读取 .env（零依赖版 dotenv）+ 环境变量
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    const val = m[2].replace(/^["']|["']$/g, '').trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}
loadDotEnv();

const llmKey = process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || '';
const searchKey = process.env.SERPER_API_KEY || '';

const config = {
  root: ROOT,
  port: Number(process.env.PORT || 3210),
  startedAt: Date.now(),
  codeChangedAt: 0,
  learnEnabled: true,
  embedEnabled: /^(1|true|yes)$/i.test(process.env.EMBED_ENABLED || 'true'),
  embedModel: process.env.EMBED_MODEL || 'nomic-embed-text',
  maxConcurrentMissions: Number(process.env.MAX_CONCURRENT) || 2,
  lan: /^(1|true|yes)$/i.test(process.env.LAN || ''),
  hitlGate: /^(1|true|yes)$/i.test(process.env.HITL_GATE || ''),
  localModel: {
    enabled: /^(1|true|yes)$/i.test(process.env.AUTO_LOCAL_MODEL || 'true'),
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1'
  },
  llm: {
    apiKey: llmKey,
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, ''),
    model: process.env.LLM_MODEL || 'deepseek-chat',
    enabled: Boolean(llmKey),
    source: llmKey ? 'cloud' : null,
    timeoutMs: 60000
  },
  webSearch: {
    apiKey: searchKey,
    enabled: Boolean(searchKey),
    endpoint: 'https://google.serper.dev/search'
  },
  corpusDir: path.join(ROOT, 'data', 'corpus'),
  tasksFile: path.join(ROOT, 'data', 'tasks', 'missions.json')
};

module.exports = config;
