// JS 代码沙箱：node:vm 隔离上下文 + 硬超时。
// 上下文只注入纯计算能力（Math/JSON/数组字符串等），无 require/process/网络/文件系统。
const vm = require('vm');

function runJs(code, { timeoutMs = 800 } = {}) {
  const logs = [];
  const sandbox = {
    Math, JSON, Number, String, Boolean, Array, Object,
    parseInt, parseFloat, isNaN, isFinite,
    console: { log: (...a) => logs.push(a.map((x) => String(x)).join(' ')) }
  };
  try {
    const script = new vm.Script('(function(){\n' + String(code) + '\n})()');
    const result = script.runInNewContext(sandbox, { timeout: timeoutMs, displayErrors: true });
    return { ok: true, result: result === undefined ? null : result, logs };
  } catch (err) {
    return { ok: false, error: err.message, logs };
  }
}

module.exports = { runJs };
