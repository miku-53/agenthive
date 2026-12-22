const sandbox = require('../server/tools/sandbox');

module.exports = [
  {
    name: '执行计算并返回结果',
    fn: async () => {
      const r = sandbox.runJs('return 2**10;');
      if (!r.ok || r.result !== 1024) throw new Error('计算失败');
    }
  },
  {
    name: '捕获 console.log',
    fn: async () => {
      const r = sandbox.runJs('console.log("hi", 42); return 1;');
      if (!r.ok || r.logs.join("|") !== 'hi 42') throw new Error('日志捕获失败: ' + JSON.stringify(r.logs));
    }
  },
  {
    name: '数组统计脚本（工程师的真实工作形态）',
    fn: async () => {
      const r = sandbox.runJs('const d=[100,23,6,1.6];return {avg:+(d.reduce((a,b)=>a+b,0)/d.length).toFixed(2)};');
      if (!r.ok || Math.abs(r.result.avg - 32.65) > 0.01) throw new Error('统计失败');
    }
  },
  {
    name: '无法访问 require/process（隔离生效）',
    fn: async () => {
      const r1 = sandbox.runJs('return typeof require;');
      if (!r1.ok || r1.result !== 'undefined') throw new Error('require 应不可见');
      const r2 = sandbox.runJs('return typeof process;');
      if (!r2.ok || r2.result !== 'undefined') throw new Error('process 应不可见');
    }
  },
  {
    name: '死循环被超时终止',
    fn: async () => {
      const started = Date.now();
      const r = sandbox.runJs('while(true){}', { timeoutMs: 200 });
      const cost = Date.now() - started;
      if (r.ok !== false) throw new Error('死循环应失败');
      if (cost > 2000) throw new Error('超时未生效');
    }
  }
];
