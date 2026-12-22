// SSE 工具：任务执行过程的事件流通道（带心跳防代理断连）
function openSse(res, { heartbeatMs = 15000 } = {}) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write(': connected\n\n');

  const heartbeat = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { /* 连接已断 */ }
  }, heartbeatMs);

  const emit = (event, data) => {
    res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
  };
  const close = () => {
    clearInterval(heartbeat);
    try { res.end(); } catch { /* 已结束 */ }
  };
  return { emit, close };
}

module.exports = { openSse };
