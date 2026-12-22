// 检索分词：中文按「字 + 相邻二字组（bigram）」切分，英文/数字按整词切分。
function tokenize(text) {
  const s = String(text || '').toLowerCase();
  const tokens = [];
  for (const w of s.match(/[a-z0-9]+/g) || []) tokens.push(w);
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) {
    if (run.length === 1) {
      tokens.push(run);
      continue;
    }
    for (let i = 0; i < run.length; i++) {
      tokens.push(run[i]);
      if (i + 1 < run.length) tokens.push(run[i] + run[i + 1]);
    }
  }
  return tokens;
}

module.exports = { tokenize };
