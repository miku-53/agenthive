// 共享测试助手：所有 HTTP 测试文件用同一个服务器实例，幂等启动 / 统一关闭
const tools = require('../server/tools');
const { server } = require('../server/index');

tools.setup();

let port = null;

async function startServer() {
  if (port) return port;
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  port = server.address().port;
  return port;
}

async function stopServer() {
  if (server.listening) {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  port = null;
}

function base() {
  return 'http://127.0.0.1:' + port;
}

module.exports = { startServer, stopServer, base };
