// オリパの計算だけを行う純粋関数。画面(index.html)とテスト(calc.test.js)の両方から使う。
(function (root) {
  'use strict';

  const MAX_TICKETS = 100000;
  const EXACT_BUDGET = 3000000; // 厳密計算で許す手数。超えたらシミュレーションに切り替える
  const DIST_BUDGET = 1000000; // 分布全体の厳密計算で許す手数

  const logFact = [0, 0];
  function lf(n) {
    for (let i = logFact.length; i <= n; i++) logFact[i] = logFact[i - 1] + Math.log(i);
    return logFact[n];
  }
  const logComb = (n, k) => lf(n) - lf(k) - lf(n - k);

  // 全 pop 口のうち当たり hits 本。draws 口引いて当たりがちょうど x 本になる確率
  function hyper(pop, hits, draws, x) {
    if (x < Math.max(0, draws - (pop - hits)) || x > Math.min(hits, draws)) return 0;
    return Math.exp(logComb(hits, x) + logComb(pop - hits, draws - x) - logComb(pop, draws));
  }

  // 同じ価格をまとめ、高い順に並べる
  function makeGroups(total, prizes, guarantee) {
    const byValue = new Map();
    let used = 0;
    for (const p of prizes) {
      if (p.count > 0) byValue.set(p.price, (byValue.get(p.price) || 0) + p.count);
      used += p.count;
    }
    if (total > used) byValue.set(guarantee, (byValue.get(guarantee) || 0) + total - used);
    return [...byValue].map(([value, count]) => ({ value, count })).sort((a, b) => b.value - a.value);
  }

  function sumFirst(groups, n) {
    let sum = 0;
    for (const g of groups) {
      const take = Math.min(n, g.count);
      sum += take * g.value;
      n -= take;
    }
    return sum;
  }

  // 全口が最低の価値だった場合からの上乗せ額ごとの確率(sums)。target を超えた分は win にまとめる。
  // target が Infinity なら全結果の分布になる。手数が多すぎれば null
  function exactSums(groups, total, n, target, budget) {
    const base = groups[groups.length - 1].value;
    let win = 0;
    let steps = 0;
    let pop = total;
    let states = new Map([[n, new Map([[0, 1]])]]); // 残りの引く数 -> 上乗せ額 -> 確率
    // 最も安いグループは上乗せ 0 なので数えなくてよい
    for (const g of groups.slice(0, -1)) {
      const extra = g.value - base;
      const next = new Map();
      for (const [left, sums] of states) {
        const lo = Math.max(0, left - (pop - g.count));
        const hi = Math.min(g.count, left);
        for (let x = lo; x <= hi; x++) {
          steps += sums.size + 1;
          if (steps > budget) return null;
          const p = hyper(pop, g.count, left, x);
          if (p < 1e-18) continue;
          let dest = next.get(left - x);
          if (!dest) next.set(left - x, (dest = new Map()));
          for (const [sum, q] of sums) {
            const s = sum + x * extra;
            if (s > target) win += p * q; // 以降は減らないので勝ち確定
            else dest.set(s, (dest.get(s) || 0) + p * q);
          }
        }
      }
      states = next;
      pop -= g.count;
    }
    const merged = new Map();
    for (const sums of states.values()) for (const [s, q] of sums) merged.set(s, (merged.get(s) || 0) + q);
    return { win, sums: merged };
  }

  function simulateSums(groups, total, n) {
    const upper = groups.slice(0, -1);
    const base = groups[groups.length - 1].value;
    const perTrial = upper.reduce((a, g) => a + g.count, 0) || 1;
    const trials = Math.max(2000, Math.min(100000, Math.floor(2e7 / perTrial)));
    let seed = 123456789; // 固定値: 同じ入力なら毎回同じ結果になる
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const sums = new Map();
    for (let t = 0; t < trials; t++) {
      let pop = total;
      let left = n;
      let sum = 0;
      for (const g of upper) {
        const extra = g.value - base;
        for (let i = 0; i < g.count && left > 0; i++) {
          if (rand() * pop < left) {
            sum += extra;
            left--;
          }
          pop--;
        }
      }
      sums.set(sum, (sums.get(sum) || 0) + 1 / trials);
    }
    return sums;
  }

  // 収支の分布 [[収支, 確率], ...](収支の低い順)から、割合 q の位置にある収支を返す
  function quantile(dist, q) {
    let sum = 0;
    for (const [v, p] of dist) {
      sum += p;
      if (sum >= q - 1e-9) return v;
    }
    return dist[dist.length - 1][0];
  }

  // 分布図の行を作る。結果が少なければ金額ごと、多ければ切りのよい幅でまとめる。
  // 0円をまたぐ行は作らず、勝ち・トントン・負けを混ぜない
  function histogram(dist) {
    if (dist.length <= 8) {
      const rows = dist.map(([v, p]) => ({ sign: Math.sign(v), value: v, p }));
      return { step: 0, rows, locate: (v) => rows.find((r) => r.value === v) };
    }
    const low = quantile(dist, 0.005);
    const high = quantile(dist, 0.995);
    const index = (v, step) => Math.sign(v) * Math.ceil(Math.abs(v) / step);
    let step = 1;
    for (let k = 0; ; k++) {
      step = [1, 2, 5][k % 3] * 10 ** Math.floor(k / 3);
      if (index(high, step) - index(low, step) <= 8) break;
    }
    const lo = index(low, step);
    const hi = index(high, step);
    const core = [];
    for (let i = lo; i <= hi; i++) core.push({ sign: Math.sign(i), index: i, p: 0 });
    // まれな勝ち負けが範囲の外にあるときは、専用の行(whole)を足す
    const has = (sign) => dist.some(([v]) => Math.sign(v) === sign);
    const extra = (signs) => signs.filter(has).map((sign) => ({ sign, index: sign, p: 0, whole: sign !== 0 }));
    const rows = [
      ...extra([-1, 0].filter((x) => x < Math.sign(lo))), ...core,
      ...extra([0, 1].filter((x) => x > Math.sign(hi))),
    ];
    // その収支が入る行。範囲の外は、勝ち負けが同じ端の行にまとめる
    const locate = (v) => {
      const i = index(v, step);
      if (i >= lo && i <= hi) return core[i - lo];
      const edge = i < lo ? core[0] : core[core.length - 1];
      return edge.sign === Math.sign(i) ? edge : rows.find((r) => r.sign === Math.sign(i));
    };
    for (const [v, p] of dist) {
      const row = locate(v);
      const i = index(v, step);
      row.p += p;
      if (!row.whole && i < row.index) row.below = true; // これより低い収支も含む
      if (!row.whole && i > row.index) row.above = true; // これより高い収支も含む
    }
    return { step, rows: rows.filter((r) => r.sign !== 0 || r.p > 0), locate };
  }

  // 入力の矛盾を { 項目名: メッセージ } で返す。当たりの行は price0, count0 のような名前
  function validate(input) {
    const e = {};
    const yen = (key, v) => {
      if (!Number.isSafeInteger(v) || v < 0 || v > 1e9) e[key] = '0以上の整数(10億円まで)で入力してください';
    };
    const tickets = (key, v, min) => {
      if (!Number.isSafeInteger(v) || v < min) e[key] = min + '以上の整数で入力してください';
      else if (v > MAX_TICKETS) e[key] = '10万口まで計算できます';
    };
    yen('price', input.price);
    if (!e.price && input.price === 0) e.price = '1円以上で入力してください';
    yen('guarantee', input.guarantee);
    yen('lastOne', input.lastOne);
    tickets('total', input.total, 1);
    tickets('remaining', input.remaining, 1);
    if (!e.total && !e.remaining && input.remaining > input.total) e.remaining = '総口数より多くなっています';
    if (!input.buyAll) {
      tickets('buy', input.buy, 1);
      if (!e.buy && !e.remaining && input.buy > input.remaining) e.buy = '残り口数より多くなっています';
    }
    let sum = 0;
    input.prizes.forEach((p, i) => {
      yen('price' + i, p.price);
      tickets('count' + i, p.count, 0);
      sum += p.count;
    });
    if (!e.total && sum > input.total) e.prizes = '当たりの合計(' + sum + '本)が総口数より多くなっています';
    return e;
  }

  function calculate(input, options) {
    const errors = validate(input);
    if (Object.keys(errors).length) return { errors };
    const { price, total, remaining, prizes, guarantee, lastOne } = input;
    const n = input.buyAll ? remaining : input.buy;
    const bonus = n === remaining ? lastOne : 0;
    const groups = makeGroups(total, prizes, guarantee);
    const cost = price * n;
    const expected = (sumFirst(groups, total) / total) * n + bonus;
    const best = sumFirst(groups, n) + bonus - cost;
    const worst = sumFirst([...groups].reverse(), n) + bonus - cost;

    const budget = options && options.budget !== undefined ? options.budget : EXACT_BUDGET;
    const floor = n * groups[groups.length - 1].value;
    const target = cost - bonus - floor; // 上乗せ額がこれを超えれば勝ち
    const full = exactSums(groups, total, n, Infinity, Math.min(budget, DIST_BUDGET));
    const sums = full ? full.sums : simulateSums(groups, total, n);
    const dist = [...sums].map(([s, p]) => [s - target, p]).sort((a, b) => a[0] - b[0]);
    const fromDist = () => {
      let win = 0;
      for (const [v, p] of dist) if (v > 0) win += p;
      return { win, even: sums.get(target) || 0 };
    };

    let odds;
    let approx = false;
    if (worst > 0) odds = { win: 1, even: 0 };
    else if (best < 0) odds = { win: 0, even: 0 };
    else if (worst === 0 && best === 0) odds = { win: 0, even: 1 };
    else if (full) odds = fromDist();
    else {
      const capped = exactSums(groups, total, n, target, budget);
      approx = !capped;
      odds = capped ? { win: capped.win, even: capped.sums.get(target) || 0 } : fromDist();
    }
    return {
      n, cost, bonus, expected, best, worst, approx,
      dist,
      distApprox: !full,
      unlucky: quantile(dist, 0.1),
      median: quantile(dist, 0.5),
      lucky: quantile(dist, 0.9),
      profit: expected - cost,
      perTicket: expected / n,
      returnRate: expected / cost,
      win: Math.min(1, odds.win),
      even: Math.min(1, odds.even),
      // 残り口の中に、その当たりが1本以上ある確率
      remainOdds: prizes.map((p) => (p.count ? 1 - hyper(total, p.count, remaining, 0) : 0)),
    };
  }

  // 計算結果から一言評価を決める。tone は表示色(good / mid / bad)
  function judge(r) {
    const profit = Math.round(r.profit);
    if (r.best < 0) return { tone: 'bad', label: '絶対に買わない方がいい', reason: '一番うまくいっても負けます。' };
    if (r.best === 0) return { tone: 'bad', label: '買わない方がいい', reason: '一番うまくいってもトントンです。' };
    if (r.worst > 0) return { tone: 'good', label: 'すぐに買い!', reason: '一番悪い結果でも勝てます。' };
    if (r.worst === 0) return { tone: 'good', label: 'すぐに買い!', reason: '一番悪い結果でも負けません。' };
    if (profit > 0 && r.win >= 0.5) {
      return r.returnRate >= 1.2
        ? { tone: 'good', label: 'すぐに買い!', reason: '平均で大きくプラス、勝てる確率も半分以上です。' }
        : { tone: 'good', label: '買ってよし', reason: '平均でプラス、勝てる確率も半分以上です。' };
    }
    if (profit > 0) return { tone: 'mid', label: '一発狙いならあり', reason: '平均ではプラスですが、負ける可能性の方が高めです。' };
    if (r.returnRate >= 0.9) return { tone: 'mid', label: '見送りが無難', reason: profit === 0 ? '平均で損も得もありません。' : '平均では少しマイナスです。' };
    return { tone: 'bad', label: '買わない方がいい', reason: '平均でマイナスが大きめです。' };
  }

  // 結果の計算式を、実際の数字を入れた文にして返す: [{ name, expr, answer }]
  function explain(input, r) {
    const num = (v) => v.toLocaleString('ja-JP');
    const yen = (v) => (Number.isInteger(v) ? '' : '約') + num(Math.round(v)) + '円';
    const signed = (v) => (Math.round(v) > 0 ? '+' : '') + num(Math.round(v)).replace('-', '−') + '円';
    const percent = (p) => (p > 0 && p < 0.001 ? '0.1%未満' : p < 1 && p > 0.999 ? '99.9%超' : (p * 100).toFixed(1).replace(/\.0$/, '') + '%');
    const { total, remaining, prizes, guarantee } = input;
    const groups = makeGroups(total, prizes, guarantee);
    // 先頭から n 口分を「価格 × 口数」の足し算で書く
    const terms = (list, n) => {
      const out = [];
      for (const g of list) {
        const take = Math.min(n, g.count);
        if (take > 0) out.push(num(g.value) + '円 × ' + num(take) + '口');
        n -= take;
      }
      return out.join(' + ');
    };
    const last = r.bonus > 0 ? ' + ラストワン ' + num(r.bonus) + '円' : '';
    const sum = sumFirst(groups, total);
    const rows = [
      { name: '購入額', expr: num(input.price) + '円 × ' + num(r.n) + '口', answer: yen(r.cost) },
      { name: '全' + num(total) + '口の合計額', expr: terms(groups, total), answer: yen(sum) },
      { name: '期待値', expr: num(sum) + '円 ÷ ' + num(total) + '口 × ' + num(r.n) + '口' + last, answer: yen(r.expected) },
      { name: '平均の収支', expr: '期待値 ' + yen(r.expected) + ' − 購入額 ' + yen(r.cost), answer: signed(r.profit) },
      { name: '還元率', expr: '期待値 ' + yen(r.expected) + ' ÷ 購入額 ' + yen(r.cost) + ' × 100', answer: (r.returnRate * 100).toFixed(1).replace(/\.0$/, '') + '%' },
      { name: '最高の場合(高い順に' + num(r.n) + '口)', expr: terms(groups, r.n) + last + ' − 購入額 ' + yen(r.cost), answer: signed(r.best) },
      { name: '最悪の場合(安い順に' + num(r.n) + '口)', expr: terms([...groups].reverse(), r.n) + last + ' − 購入額 ' + yen(r.cost), answer: signed(r.worst) },
    ];
    let how;
    if (r.worst > 0) how = '最悪の場合でもプラスなので、必ず勝ち';
    else if (r.best <= 0) how = '最高の場合でもプラスにならないので、勝ちなし';
    else {
      const got = r.bonus > 0 ? 'ラストワンを含む合計額' : '合計額';
      how = r.approx
        ? num(total) + '口から' + num(r.n) + '口を選ぶ抽選をくり返し試し、' + got + 'が購入額 ' + yen(r.cost) + ' を超えた回数の割合(概算)'
        : num(total) + '口から' + num(r.n) + '口を選ぶ全組み合わせのうち、' + got + 'が購入額 ' + yen(r.cost) + ' を超える組み合わせの割合';
    }
    rows.push({ name: '勝てる確率', expr: how, answer: percent(r.win) });
    prizes.forEach((p, i) => {
      if (!p.count) return;
      rows.push({
        name: num(p.price) + '円の当たりが残っている確率',
        expr: '1 − C(' + num(total - p.count) + ', ' + num(remaining) + ') ÷ C(' + num(total) + ', ' + num(remaining) + ')',
        answer: percent(r.remainOdds[i]),
      });
    });
    return rows;
  }

  const api = { calculate, validate, judge, explain, histogram };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Oripa = api;
})(this);
