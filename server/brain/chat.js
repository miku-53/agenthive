// 对话模式大脑：快速问答，复用工具中心。
// 离线：意图规则（计算/检索）；大模型：knowledge_search + calculator 工具循环。
const config = require('../config');
const registry = require('../tools/registry');
const llm = require('./llm');

function fmtKnowledge(hits) {
  if (!hits.length) {
    return '语料库里暂时没有相关内容。可以换个关键词，或者到「任务台」发起一个完整的调研任务，让智能体团队分头研究。';
  }
  let content = '';
  hits.forEach((h, i) => {
    content += '**' + (i + 1) + '. ' + h.title + '**\n' + h.text + '\n\n';
  });
  content += '_来源：' + hits.map((h) => h.title).join('、') + '_';
  return content;
}

async function offlineChat(message, emit) {
  const m = String(message || '');

  if (/计算|等于多少|等于几/.test(m)) {
    const match = m.match(/[-+*/%^().\d\s]{4,}/);
    if (match) {
      const expr = match[0].trim();
      if (/\d/.test(expr) && /[+\-*/%^]/.test(expr)) {
        const res = await registry.call('calculator', { expr }, { agent: 'chat' });
        emit('span', {
          tool: 'calculator', args: { expr }, ok: res.ok, durationMs: res.durationMs, at: 0,
          summary: '计算 ' + expr + (res.ok ? ' = ' + res.result.value : '失败：' + res.error)
        });
        if (res.ok) {
          return {
            emitted: false,
            content: '**' + expr + ' = ' + res.result.value + '**\n\n（由安全计算器完成：词法分析 + 调度场算法，不用 eval）',
            sources: []
          };
        }
      }
    }
  }

  const res = await registry.call('knowledge_search', { query: m, k: 4 }, { agent: 'chat' });
  const hits = res.ok ? res.result.hits : [];
  emit('span', {
    tool: 'knowledge_search', args: { query: m }, ok: res.ok, durationMs: res.durationMs, at: 0,
    summary: '检索「' + m.slice(0, 30) + '」命中 ' + hits.length + ' 条'
  });
  return {
    emitted: false,
    content: fmtKnowledge(hits),
    sources: hits.map((h) => ({ title: h.title, category: h.category, text: h.text }))
  };
}

async function llmChat(message, history, emit) {
  const msgs = [
    { role: 'system', content: '你是 AgentHive 平台的对话助手。回答前用 knowledge_search 检索内置语料，基于结果作答并在末尾附来源标题；语料没有的直说不知道。简体中文，保持简洁。' },
    ...history.slice(-8),
    { role: 'user', content: message }
  ];
  const sources = [];
  for (let i = 0; i < 3; i++) {
    const msg = await llm.chatMsg(msgs, { tools: registry.openaiTools(['knowledge_search', 'calculator']) });
    if (msg.tool_calls && msg.tool_calls.length) {
      msgs.push({ role: 'assistant', content: msg.content || null, tool_calls: msg.tool_calls });
      for (const tc of msg.tool_calls) {
        let args = {};
        try { args = JSON.parse(tc.function.arguments || '{}'); } catch { /* 空参数 */ }
        const res = await registry.call(tc.function.name, args, { agent: 'chat' });
        emit('span', {
          tool: tc.function.name, args, ok: res.ok, durationMs: res.durationMs, at: 0,
          summary: tc.function.name === 'knowledge_search'
            ? '检索「' + (args.query || '') + '」'
            : tc.function.name + '（' + JSON.stringify(args).slice(0, 40) + '）'
        });
        if (tc.function.name === 'knowledge_search' && res.ok) {
          for (const h of res.result.hits || []) {
            sources.push({ title: h.title, category: h.category, text: h.text });
          }
        }
        msgs.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(res.ok ? res.result : { error: res.error }) });
      }
      continue;
    }
    emit('delta', { text: msg.content || '' });
    return { emitted: true, content: msg.content || '', sources };
  }
  return { emitted: false, content: '这次没能完成回答，请换个问法。', sources };
}

async function runChat({ message, history, emit }) {
  if (config.llm.enabled) {
    try {
      return await llmChat(message, history || [], emit);
    } catch (err) {
      emit('span', {
        tool: 'notice', args: {}, ok: true, durationMs: 0, at: 0,
        summary: '大模型异常（' + String(err.message || '').slice(0, 60) + '），已切换离线模式'
      });
    }
  }
  return offlineChat(message, emit);
}

module.exports = { runChat };
