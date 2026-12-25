const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate, judge, explain, histogram } = require('./calc.js');

const base = {
  price: 1000, total: 10, remaining: 5, buyAll: true, buy: 1,
  prizes: [{ price: 5000, count: 1 }], guarantee: 100, lastOne: 0,
};
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// 全組み合わせを列挙して確率と平均を求める
function brute(i) {
  const v = i.prizes.flatMap((p) => Array(p.count).fill(p.price));
  while (v.length < i.total) v.push(i.guarantee);
  const n = i.buyAll ? i.remaining : i.buy;
  const bonus = n === i.remaining ? i.lastOne : 0;
  const r = { list: [], all: 0, win: 0, even: 0, sum: 0, best: -Infinity, worst: Infinity };
  for (let m = 0; m < 1 << i.total; m++) {
    let c = 0, s = bonus - n * i.price;
    for (let k = 0; k < i.total; k++) if (m & (1 << k)) { c++; s += v[k]; }
    if (c !== n) continue;
    r.all++; r.sum += s; r.list.push(s);
    if (s > 0) r.win++;
    if (s === 0) r.even++;
    r.best = Math.max(r.best, s); r.worst = Math.min(r.worst, s);
  }
  return r;
}

test('手計算できる例', () => {
  const r = calculate(base); // 5口5000円。当たりが残る確率は1/2
  assert.equal(r.cost, 5000);
  near(r.expected, 2950);
  assert.equal(r.best, 400);
  assert.equal(r.worst, -4500);
  near(r.win, 0.5);
});

test('ラストワンは全買いなら加算、途中までなら加算しない', () => {
  near(calculate({ ...base, lastOne: 3000 }).expected, 5950);
  near(calculate({ ...base, lastOne: 3000, buyAll: false, buy: 4 }).expected, 2360);
  near(calculate({ ...base, lastOne: 3000, buyAll: false, buy: 5 }).expected, 5950);
});

test('未開封を全買いすると結果は1通り', () => {
  const r = calculate({ ...base, remaining: 10 });
  assert.equal(r.best, r.worst);
  near(r.profit, r.best);
  assert.equal(r.win, 0);
});

test('全組み合わせの列挙と一致する', () => {
  let s = 7;
  const rnd = (n) => (s = (s * 48271) % 2147483647) % n;
  let evens = 0;
  for (let t = 0; t < 150; t++) {
    const total = 4 + rnd(8);
    const remaining = 1 + rnd(total);
    const prizes = [0, 1, 2].map(() => ({ price: rnd(8) * 500, count: rnd(2 + (total > 7)) }))
      .filter((p) => p.count);
    if (prizes.reduce((a, p) => a + p.count, 0) > total) continue;
    const i = { price: 500 + rnd(3) * 500, total, remaining, buyAll: rnd(2) === 0, buy: 1 + rnd(remaining),
      prizes, guarantee: rnd(3) * 500, lastOne: rnd(4) * 500 };
    const r = calculate(i), b = brute(i);
    if (b.even) evens++;
    near(r.win, b.win / b.all); near(r.even, b.even / b.all);
    near(r.profit, b.sum / b.all, 1e-6);
    b.list.sort((x, y) => x - y);
    const count = new Map();
    for (const s of b.list) count.set(s, (count.get(s) || 0) + 1);
    assert.equal(r.dist.length, count.size);
    for (const [s, p] of r.dist) near(p, count.get(s) / b.all);
    for (const [k, q] of [['unlucky', 0.1], ['median', 0.5], ['lucky', 0.9]]) {
      assert.equal(r[k], b.list[Math.ceil(b.all * q - 1e-7) - 1]);
    }
    assert.equal(r.best, b.best); assert.equal(r.worst, b.worst);
  }
  assert.ok(evens > 0);
});

test('シミュレーションは厳密計算に近い', () => {
  const i = { price: 1000, total: 500, remaining: 120, buyAll: true, buy: 1, guarantee: 200, lastOne: 10000,
    prizes: [{ price: 80000, count: 1 }, { price: 20000, count: 5 }, { price: 3000, count: 40 }] };
  const a = calculate(i), b = calculate(i, { budget: 0 });
  assert.equal(a.approx, false); assert.equal(b.approx, true);
  near(a.win, b.win, 0.01);
});

test('大きな入力でも時間内に終わる', () => {
  const prizes = Array.from({ length: 30 }, (_, k) => ({ price: 1237 * (k + 1) + k * k, count: 1 + k * 10 }));
  const t = Date.now();
  const r = calculate({ price: 1500, total: 100000, remaining: 40000, buyAll: true, buy: 1, guarantee: 111, lastOne: 5, prizes });
  assert.ok(r.win >= 0 && r.win <= 1);
  assert.ok(Date.now() - t < 5000);
});

test('一言評価', () => {
  const j = (x) => {
    const q = judge({ best: 100, worst: -100, profit: 10, returnRate: 1.1, win: 0.6, median: 5, lucky: 50, cost: 1000, expected: 1010, n: 1, ...x });
    return q.rank + ' ' + q.label;
  };
  assert.equal(j({ best: -1 }), 'E 絶対に買わない方がいい');
  assert.equal(j({ best: 0 }), 'E 買う意味なし');
  assert.equal(j({ worst: 1 }), 'S 今すぐ買い!');
  assert.equal(j({ worst: 0 }), 'S 今すぐ買い!');
  assert.equal(j({ win: 0.8, returnRate: 1.2 }), 'S すぐに買い!');
  assert.equal(j({ win: 0.8, returnRate: 1.19 }), 'A 堅実に買い');
  assert.equal(j({ win: 0.79, returnRate: 1.5 }), 'A かなりおすすめ');
  assert.equal(j({ win: 0.5, returnRate: 1.2 }), 'A 買い');
  assert.equal(j({ win: 0.5, returnRate: 1.19 }), 'B 買ってよし');
  assert.equal(j({ win: 0.4999999999999, returnRate: 1.1999999999999 }), 'A 買い');
  assert.equal(j({ win: 0.49, returnRate: 1.5 }), 'B 攻めるなら買い');
  assert.equal(j({ win: 0.3, returnRate: 1.49 }), 'C 一発狙いならあり');
  assert.equal(j({ win: 0.29, returnRate: 3 }), 'C かなりの勝負');
  assert.equal(j({ win: 0.09, returnRate: 3 }), 'D ほぼ運だめし');
  assert.equal(j({ profit: 0, returnRate: 1, win: 0.5 }), 'C 勝ちやすいが、うまみなし');
  assert.equal(j({ profit: -5, returnRate: 0.95, win: 0.4 }), 'C ほぼトントン、迷うなら見送り');
  assert.equal(j({ profit: -5, returnRate: 0.85 }), 'D 見送りが無難');
  assert.equal(j({ profit: -5, returnRate: 0.6 }), 'D 買わない方がいい');
  assert.equal(j({ profit: -5, returnRate: 0.59 }), 'E やめておこう');
});

test('評価の補足は結果の数字と合う', () => {
  const text = (x) => judge(calculate({ ...base, ...x })).points.map((p) => (p.good ? '○' : '×') + p.text);
  // 5口5000円。平均2950円、最悪−4500円、最高+400円、勝率50%
  assert.deepEqual(text({}), ['○勝てるのは10回に約5回', '×最悪の場合、購入額の約90%を失う', '○運が良ければ(上位10%)+400円以上', '×1口590円以下なら、平均で損をしない']);
  // 590円なら損をせず、591円だと損をする
  assert.ok(calculate({ ...base, price: 590 }).profit >= 0);
  assert.ok(calculate({ ...base, price: 591 }).profit < 0);
  assert.deepEqual(text({ guarantee: 1200 }), ['○最悪でも1,000円の得が確定']);
  assert.ok(text({ prizes: [{ price: 90000, count: 1 }], remaining: 4 }).includes('×平均はプラスでも、真ん中の結果(中央値)は−3,600円'));
  assert.ok(text({ guarantee: 800 }).includes('○最悪でも損は購入額の20%まで'));
});

test('index.html が読み込む calc.js の版が中身と一致する', () => {
  const read = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
  const v = require('node:crypto').createHash('sha256').update(read('calc.js')).digest('hex').slice(0, 8);
  assert.ok(read('index.html').includes(`src="calc.js?v=${v}"`), `index.html の calc.js?v= を ${v} に更新してください`);
});

// 式の文字列から単位や見出しを除き、そのまま計算する
const evalExpr = (s) => Function('return ' + s.replace(/ラストワン|購入額|期待値|円|口|,|約/g, '')
  .replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-'))();
const parse = (s) => Number(s.replace(/[約円,+%]/g, '').replace('−', '-'));

test('計算式を計算し直すと結果と一致する', () => {
  const cases = [base, { ...base, lastOne: 3000 }, { ...base, lastOne: 3000, buyAll: false, buy: 3 },
    { ...base, total: 7, prizes: [{ price: 50, count: 2 }, { price: 9000, count: 1 }] },
    { ...base, remaining: 10, prizes: [{ price: 700, count: 10 }] }];
  for (const i of cases) {
    const r = calculate(i);
    const rows = explain(i, r);
    const want = [r.cost, null, r.expected, r.profit, r.returnRate * 100, r.best, r.worst];
    want.forEach((w, k) => {
      const v = evalExpr(rows[k].expr);
      if (w !== null) near(v, w, 0.51);
      near(parse(rows[k].answer), v, 0.51);
    });
  }
});

test('計算式の文', () => {
  const text = (x, o) => { const i = { ...base, ...x }; return explain(i, calculate(i, o)).map((q) => q.expr).join('\n'); };
  assert.match(text({}), /全組み合わせのうち、合計額/);
  assert.match(text({}, { budget: 0 }), /概算/);
  assert.match(text({ lastOne: 100 }), /ラストワンを含む合計額/);
  assert.doesNotMatch(text({ lastOne: 100, buyAll: false, buy: 2 }), /ラストワン/);
  assert.match(text({ guarantee: 2000 }), /必ず勝ち/);
  assert.match(text({ prizes: [] }), /勝ちなし/);
});

test('分布図は合計100%で、勝ち負けを混ぜない', () => {
  const i = { price: 3000, total: 50, remaining: 6, buyAll: true, buy: 1, guarantee: 1000, lastOne: 5000,
    prizes: [{ price: 40000, count: 3 }, { price: 50000, count: 1 }, { price: 100000, count: 1 }] };
  const many = { ...i, total: 500, remaining: 100, prizes: [{ price: 80000, count: 2 }, { price: 7300, count: 30 }, { price: 2900, count: 90 }] };
  const rare = { ...i, total: 1000, remaining: 5, lastOne: 0, prizes: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => ({ price: 20000 * k, count: 1 })) };
  const jackpotLoss = { ...i, total: 1000, remaining: 3, price: 9000, lastOne: 0, guarantee: 9500,
    prizes: [{ price: 100, count: 1 }, ...[1, 2, 3, 4, 5, 6, 7].map((k) => ({ price: 9500 + 700 * k, count: 60 }))] };
  for (const c of [i, many, rare, jackpotLoss, { ...many, price: 2000 }, { ...i, guarantee: 9000 }]) {
    for (const o of [{}, { budget: 0 }]) {
      const r = calculate(c, o);
      const { rows, locate } = histogram(r.dist);
      // 行は収支の低い順に並び、各行の確率はそこに入る結果の合計になる
      const order = r.dist.map(([v]) => rows.indexOf(locate(v)));
      assert.ok(order.every((k, j) => k >= 0 && (j === 0 || k >= order[j - 1])));
      rows.forEach((x, k) => near(x.p, r.dist.reduce((a, [, p], j) => a + (order[j] === k ? p : 0), 0), 1e-9));
      for (const [v] of r.dist) {
        const x = locate(v);
        assert.equal(x.sign, Math.sign(v));
        if (!x.step) { assert.equal(x.value, v); continue; }
        const { step } = x;
        const [from, to] = x.sign > 0 ? [(x.index - 1) * step, x.index * step] : [x.index * step, (x.index + 1) * step];
        assert.ok((v >= from || x.below) && (v <= to || x.above));
      }
      assert.ok(rows.length <= 13);
      const sum = (s) => rows.filter((x) => s === undefined || x.sign === s).reduce((a, x) => a + x.p, 0);
      near(sum(), 1, 1e-6);
      near(sum(1), r.win, 1e-6);
      near(sum(0), r.even, 1e-6);
    }
  }
  // 大当たりが高額でも、負けは細かく分かれる
  const spread = histogram(calculate(many).dist).rows.filter((x) => x.sign < 0);
  assert.ok(spread.length >= 3, String(spread.length));
  const r = calculate(i);
  assert.equal(r.median, -7000);
  assert.equal(r.lucky, 92000);
});

test('入力エラー', () => {
  const err = (x) => Object.keys(calculate({ ...base, ...x }).errors || {});
  assert.deepEqual(err({ remaining: 11 }), ['remaining']);
  assert.deepEqual(err({ prizes: [{ price: 1, count: 11 }] }), ['prizes']);
  assert.deepEqual(err({ buyAll: false, buy: 6 }), ['buy']);
  assert.deepEqual(err({ remaining: 1.5 }), ['remaining']);
  assert.deepEqual(err({ price: -1 }), ['price']);
  assert.deepEqual(err({ lastOne: NaN }), ['lastOne']);
  assert.deepEqual(err({}), []);
});
