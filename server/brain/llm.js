// 大模型客户端（可选增强层）：OpenAI 兼容协议。
// chatStream：流式输出（写手成稿用）；chatOnce：非流式（规划/评审 JSON 用）。
// 未配置 Key 时上层永远走离线引擎 —— 本文件出现异常也只会导致降级，不会让任务失败。
const config = require('../config');

function headers() {
  return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + config.llm.apiKey };
}

async function chatOnce(messages, { json = false, temperature = 0.4 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.llm.timeoutMs);
  try {
    const res = await fetch(config.llm.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: headers(),
      signal: controller.signal,
      body: JSON.stringify({
        model: config.llm.model,
        messages,
        temperature,
        response_format: json ? { type: 'json_object' } : undefined
      })
    });
    if (!res.ok) throw new Error('接口返回 ' + res.status);
    const data = await res.json();
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
  } finally {
    clearTimeout(timer);
  }
}

async function chatStream(messages, { temperature = 0.5, onDelta } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.llm.timeoutMs);
  try {
    const res = await fetch(config.llm.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: headers(),
      signal: controller.signal,
      body: JSON.stringify({ model: config.llm.model, messages, temperature, stream: true })
    });
    if (!res.ok) throw new Error('接口返回 ' + res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let content = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of block.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let chunk;
          try { chunk = JSON.parse(payload); } catch { continue; }
          const delta = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
          if (delta && delta.content) {
            content += delta.content;
            if (onDelta) onDelta(delta.content);
          }
        }
      }
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

// 非流式 + 工具调用：返回完整 message（content 与 tool_calls），对话模式的多轮工具循环用
async function chatMsg(messages, { tools, temperature = 0.3 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.llm.timeoutMs);
  try {
    const res = await fetch(config.llm.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: headers(),
      signal: controller.signal,
      body: JSON.stringify({
        model: config.llm.model,
        messages,
        tools: tools && tools.length ? tools : undefined,
        temperature
      })
    });
    if (!res.ok) throw new Error('接口返回 ' + res.status);
    const data = await res.json();
    return (data.choices && data.choices[0] && data.choices[0].message) || { content: '' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { chatOnce, chatStream, chatMsg };
