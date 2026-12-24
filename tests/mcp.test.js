// MCP Server 模式测试：JSON-RPC 2.0 握手 / 工具列表 / 调用 / 错误码
const assert = require('assert');
const helper = require('./server-helper');

module.exports.teardown = () => helper.stopServer();

function mcpPost(body) {
  return fetch(helper.base() + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then((r) => r.json());
}

module.exports = [
  {
    name: 'initialize 握手',
    fn: async () => {
      await helper.startServer();
      const r = await mcpPost({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      assert.strictEqual(r.result.serverInfo.name, 'agenthive');
      assert.ok(r.result.protocolVersion);
      assert.ok(r.result.capabilities.tools);
    }
  },
  {
    name: 'tools/list 返回 6 个工具且带 inputSchema',
    fn: async () => {
      await helper.startServer();
      const r = await mcpPost({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      assert.strictEqual(r.result.tools.length, 6);
      assert.ok(r.result.tools.every((t) => t.inputSchema && t.inputSchema.type));
    }
  },
  {
    name: 'tools/call 计算器正常返回',
    fn: async () => {
      await helper.startServer();
      const r = await mcpPost({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'calculator', arguments: { expr: '6*7' } } });
      assert.strictEqual(r.result.isError, false);
      assert.ok(r.result.content[0].text.includes('42'));
    }
  },
  {
    name: 'tools/call 缺参 → isError true',
    fn: async () => {
      await helper.startServer();
      const r = await mcpPost({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'calculator', arguments: {} } });
      assert.strictEqual(r.result.isError, true);
    }
  },
  {
    name: '未知方法 → -32601',
    fn: async () => {
      await helper.startServer();
      const r = await mcpPost({ jsonrpc: '2.0', id: 5, method: 'nope/nope' });
      assert.strictEqual(r.error.code, -32601);
    }
  }
];
