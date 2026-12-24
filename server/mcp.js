// MCP Server 模式：把 AgentHive 的工具注册中心以 Model Context Protocol 暴露出去。
// 传输：Streamable HTTP（POST /mcp，JSON-RPC 2.0 请求/响应）。
// 任何 MCP 客户端（Claude Desktop / Cline / 其他 agent）接入后即可调用我们的工具。
const registry = require('./tools/registry');

const PROTOCOL_VERSION = '2025-06-18';

function handle(payload) {
  const id = payload && payload.id !== undefined ? payload.id : null;
  const method = payload && payload.method;
  const params = (payload && payload.params) || {};

  // 通知（无 id）：不回复结果
  if (typeof method === 'string' && method.startsWith('notifications/')) {
    return { jsonrpc: '2.0', id, result: {} };
  }

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'agenthive', version: '3.0.0' }
        }
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: registry.list().map((t) => ({
            name: t.name,
            description: t.title + ' — ' + t.description,
            inputSchema: t.inputSchema
          }))
        }
      };
    case 'tools/call': {
      const name = params.name;
      const args = params.arguments || {};
      if (!name) return jsonError(id, -32602, 'Missing parameter: name');
      try {
        registry.validate(name, args);
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err.message }) }], isError: true }
        };
      }
      return registry.call(name, args, { agent: 'mcp' }).then((res) => ({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
          isError: !res.ok
        }
      }));
    }
    default:
      return jsonError(id, -32601, 'Method not found: ' + method);
  }
}

function jsonError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

module.exports = { handle };
