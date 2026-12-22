// 安全计算器：自写词法分析 + 调度场算法（shunting-yard）+ RPN 求值。
// 支持 + - * / % ^ 括号、一元负号、sqrt/abs/min/max/round/floor/ceil、pi/e。
// 不用 eval，天然免疫注入。

const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round,
  floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max
};
const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3, 'u-': 4 };
const RIGHT = { '^': true, 'u-': true };

function tokenize(expr) {
  const tokens = [];
  const s = String(expr).replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const num = Number(s.slice(i, j));
      if (!Number.isFinite(num)) throw new Error('非法数字: ' + s.slice(i, j));
      tokens.push({ type: 'num', value: num });
      i = j;
    } else if (/[a-z]/i.test(c)) {
      let j = i;
      while (j < s.length && /[a-z]/i.test(s[j])) j++;
      const word = s.slice(i, j).toLowerCase();
      if (word === 'pi') tokens.push({ type: 'num', value: Math.PI });
      else if (word === 'e') tokens.push({ type: 'num', value: Math.E });
      else if (FUNCS[word]) tokens.push({ type: 'func', value: word });
      else throw new Error('未知符号: ' + word);
      i = j;
    } else if ('+-*/%^(),'.includes(c)) {
      tokens.push({ type: 'op', value: c });
      i++;
    } else {
      throw new Error('无法解析的字符: ' + c);
    }
  }
  return tokens;
}

function toRPN(tokens) {
  const out = [];
  const ops = [];
  let prev = null;
  for (const t of tokens) {
    if (t.type === 'num') {
      out.push(t);
    } else if (t.type === 'func') {
      ops.push(t);
    } else if (t.value === '(') {
      ops.push(t);
    } else if (t.value === ',') {
      // 函数多参数分隔：把参数依次输出，停在 '(' 上
      while (ops.length && ops[ops.length - 1].value !== '(') out.push(ops.pop());
      if (!ops.length) throw new Error('括号不匹配');
    } else if (t.value === ')') {
      while (ops.length && ops[ops.length - 1].value !== '(') out.push(ops.pop());
      if (!ops.length) throw new Error('括号不匹配');
      ops.pop();
      if (ops.length && ops[ops.length - 1].type === 'func') out.push(ops.pop());
    } else {
      let op = t.value;
      if (op === '-' && (!prev || (prev.type === 'op' && prev.value !== ')'))) op = 'u-';
      if (op === '+' && (!prev || (prev.type === 'op' && prev.value !== ')'))) { prev = t; continue; } // 一元加号直接忽略
      while (ops.length) {
        const top = ops[ops.length - 1];
        if (top.value === '(') break;
        const p1 = top.type === 'func' ? PREC['u-'] : PREC[top.value];
        const p2 = PREC[op];
        if (p1 > p2 || (p1 === p2 && !RIGHT[op])) out.push(ops.pop());
        else break;
      }
      ops.push({ type: 'op', value: op });
    }
      prev = t;
  }
  while (ops.length) {
    const top = ops.pop();
    if (top.value === '(') throw new Error('括号不匹配');
    out.push(top);
  }
  return out;
}

function evalRPN(rpn) {
  const st = [];
  for (const t of rpn) {
    if (t.type === 'num') st.push(t.value);
    else if (t.type === 'func') {
      const arity = ['min', 'max'].includes(t.value) ? 2 : 1;
      if (st.length < arity) throw new Error('函数参数不足: ' + t.value);
      if (arity === 2) {
        const b = st.pop();
        const a = st.pop();
        st.push(FUNCS[t.value](a, b));
      } else {
        const a = st.pop();
        st.push(FUNCS[t.value](a));
      }
    } else if (t.value === 'u-') {
      if (!st.length) throw new Error('表达式不完整');
      st.push(-st.pop());
    } else {
      if (st.length < 2) throw new Error('表达式不完整');
      const b = st.pop(), a = st.pop();
      let v;
      switch (t.value) {
        case '+': v = a + b; break;
        case '-': v = a - b; break;
        case '*': v = a * b; break;
        case '/': v = a / b; break;
        case '%': v = a % b; break;
        case '^': v = Math.pow(a, b); break;
        default: throw new Error('未知运算符: ' + t.value);
      }
      if (!Number.isFinite(v)) throw new Error('计算结果非法（除零或溢出）');
      st.push(v);
    }
  }
  if (st.length !== 1) throw new Error('表达式不完整');
  return st[0];
}

function evaluate(expr) {
  try {
    const value = evalRPN(toRPN(tokenize(expr)));
    return { ok: true, expr: String(expr), value };
  } catch (err) {
    return { ok: false, expr: String(expr), error: err.message };
  }
}

module.exports = { evaluate };
