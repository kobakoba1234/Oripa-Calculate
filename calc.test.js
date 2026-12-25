const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate, judge } = require('./calc.js');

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
  const r = { all: 0, win: 0, even: 0, sum: 0, best: -Infinity, worst: Infinity };
  for (let m = 0; m < 1 << i.total; m++) {
    let c = 0, s = bonus - n * i.price;
    for (let k = 0; k < i.total; k++) if (m & (1 << k)) { c++; s += v[k]; }
    if (c !== n) continue;
    r.all++; r.sum += s;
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
  near(r.remainOdds[0], 0.5);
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
  const j = (x) => judge({ best: 100, worst: -100, profit: 10, returnRate: 1.1, win: 0.6, ...x }).label;
  assert.equal(j({ best: -1 }), '絶対に買わない方がいい');
  assert.equal(j({ best: 0 }), '買わない方がいい');
  assert.equal(j({ worst: 1 }), 'すぐに買い!');
  assert.equal(j({ worst: 0 }), 'すぐに買い!');
  assert.equal(j({ returnRate: 1.2, win: 0.5 }), 'すぐに買い!');
  assert.equal(j({ returnRate: 1.19 }), '買ってよし');
  assert.equal(j({ returnRate: 1.5, win: 0.49 }), '一発狙いならあり');
  assert.equal(j({ profit: 0, returnRate: 1 }), '見送りが無難');
  assert.equal(j({ profit: -10, returnRate: 0.9 }), '見送りが無難');
  assert.equal(j({ profit: -10, returnRate: 0.89 }), '買わない方がいい');
});

test('index.html が読み込む calc.js の版が中身と一致する', () => {
  const read = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
  const v = require('node:crypto').createHash('sha256').update(read('calc.js')).digest('hex').slice(0, 8);
  assert.ok(read('index.html').includes(`src="calc.js?v=${v}"`), `index.html の calc.js?v= を ${v} に更新してください`);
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
