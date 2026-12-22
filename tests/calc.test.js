const calc = require('../server/tools/calc');

module.exports = [
  {
    name: '四则与优先级',
    fn: async () => {
      if (calc.evaluate('2+3*4').value !== 14) throw new Error('优先级错误');
      if (calc.evaluate('(2+3)*4').value !== 20) throw new Error('括号错误');
    }
  },
  {
    name: '幂运算右结合与一元负号',
    fn: async () => {
      if (calc.evaluate('2^3^2').value !== 512) throw new Error('幂应右结合');
      if (calc.evaluate('2^-3').value !== 0.125) throw new Error('负指数错误');
      if (calc.evaluate('-5+3').value !== -2) throw new Error('一元负号错误');
      if (calc.evaluate('10-2').value !== 8) throw new Error('二元减号错误');
    }
  },
  {
    name: '函数（含多参数逗号）与常量',
    fn: async () => {
      if (calc.evaluate('sqrt(16)').value !== 4) throw new Error('sqrt 错误');
      if (calc.evaluate('min(3,5)+max(2,9)').value !== 12) throw new Error('min/max 错误');
      if (Math.abs(calc.evaluate('round(pi*100)/100').value - 3.14) > 1e-9) throw new Error('pi 错误');
    }
  },
  {
    name: '非法输入返回 ok:false 而不抛异常',
    fn: async () => {
      const r1 = calc.evaluate('1/0');
      if (r1.ok !== false) throw new Error('除零应失败');
      const r2 = calc.evaluate('hello(1)');
      if (r2.ok !== false) throw new Error('未知符号应失败');
      const r3 = calc.evaluate('(1+2');
      if (r3.ok !== false) throw new Error('括号不匹配应失败');
    }
  }
];
