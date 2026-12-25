// オリパの計算だけを行う純粋関数。画面(index.html)とテスト(calc.test.js)の両方から使う。
(function (root) {
  'use strict';

  const MAX_TICKETS = 100000;
  const EXACT_BUDGET = 3000000; // 厳密計算で許す手数。超えたらシミュレーションに切り替える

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

  // 獲得額が need を超える確率(win)と、ちょうど need の確率(even)。手数が多すぎれば null
  function exactOdds(groups, total, n, need, budget) {
    const base = groups[groups.length - 1].value;
    const target = need - n * base; // 最低の価値からの上乗せ分だけで考える
    if (target < 0) return { win: 1, even: 0 };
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
    let even = 0;
    for (const sums of states.values()) even += sums.get(target) || 0;
    return { win, even };
  }

  function simulateOdds(groups, total, n, need) {
    const upper = groups.slice(0, -1);
    const base = groups[groups.length - 1].value;
    const target = need - n * base;
    const perTrial = upper.reduce((a, g) => a + g.count, 0) || 1;
    const trials = Math.max(2000, Math.min(100000, Math.floor(2e7 / perTrial)));
    let seed = 123456789; // 固定値: 同じ入力なら毎回同じ結果になる
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let win = 0;
    let even = 0;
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
      if (sum > target) win++;
      else if (sum === target) even++;
    }
    return { win: win / trials, even: even / trials };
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

    let odds;
    let approx = false;
    if (worst > 0) odds = { win: 1, even: 0 };
    else if (best < 0) odds = { win: 0, even: 0 };
    else if (worst === 0 && best === 0) odds = { win: 0, even: 1 };
    else {
      const budget = options && options.budget !== undefined ? options.budget : EXACT_BUDGET;
      odds = exactOdds(groups, total, n, cost - bonus, budget);
      if (!odds) {
        approx = true;
        odds = simulateOdds(groups, total, n, cost - bonus);
      }
    }
    return {
      n, cost, bonus, expected, best, worst, approx,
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

  const api = { calculate, validate, judge, explain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Oripa = api;
})(this);
