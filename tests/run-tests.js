// 测试隔离：任务档案写临时文件、关闭知识库自写回，避免污染真实数据
const path = require('path');
const os = require('os');
const config = require('../server/config');
config.tasksFile = path.join(os.tmpdir(), 'agenthive-test-missions-' + process.pid + '.json');
config.learnEnabled = false;

// 极简测试入口：node tests/run-tests.js（无需任何测试框架）
const files = [
  'calc.test.js',
  'chart.test.js',
  'sandbox.test.js',
  'markdown.test.js',
  'markdown-browser.test.js',
  'rag.test.js',
  'registry.test.js',
  'planner.test.js',
  'mission.test.js',
  'api.test.js',
  'robustness.test.js',
  'mcp.test.js',
  'a2a.test.js',
  'hitl.test.js',
  'settings.test.js',
  'vector.test.js',
  'storage.test.js',
  'wide.test.js',
  'ui.test.js'
];

(async () => {
  let pass = 0;
  let total = 0;
  const failures = [];
  const teardowns = [];
  for (const f of files) {
    const mod = require('./' + f);
    if (typeof mod.teardown === 'function') teardowns.push(mod.teardown);
    console.log('\n▶ ' + f);
    for (const t of mod) {
      total++;
      try {
        await t.fn();
        pass++;
        console.log('  ✓ ' + t.name);
      } catch (err) {
        failures.push({ file: f, name: t.name, err });
        console.log('  ✗ ' + t.name + ' — ' + (err && err.message));
      }
    }
  }
  for (const fn of teardowns) await fn();
  console.log('\n结果：' + pass + '/' + total + ' 通过');
  if (failures.length) {
    for (const x of failures) {
      console.error('\n失败: ' + x.file + ' :: ' + x.name);
      console.error(x.err && x.err.stack || x.err);
    }
  }
  // 服务关闭后沉降片刻再退出，避免 Windows 上与连接关闭竞态触发 libuv 断言
  const code = failures.length ? 1 : 0;
  setTimeout(() => process.exit(code), 800);
})();
