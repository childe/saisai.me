// 稀疏对称正定方程组：动态最小度顺序的 LDLᵀ 消元。不修改入参。
//
// rows[i] 是第 i 行的非零元素（含对角），调用方保证对称。每一步消去当前非零最少的节点：
// 电源轨这种连着很多端点的节点会留到最后，不会把整张表填满。

// 二叉小顶堆，元素 [度, 节点]；度变了就再压一份，弹出时丢掉过期的。
function heapPush(h, item) {
  h.push(item);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= h[i][0]) break;
    [h[p], h[i]] = [h[i], h[p]];
    i = p;
  }
}

function heapPop(h) {
  const top = h[0];
  const last = h.pop();
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]];
      i = m;
    }
  }
  return top;
}

// stats 传入时写回 fill：消元新增的非零位置个数（对称的一对只算一次）。主元不够大返回 null。
export function solveSparseSpd(n, rows, b, stats) {
  if (stats) stats.fill = 0;
  if (n === 0) return [];
  const A = rows.map(r => new Map(r));
  const y = b.slice();
  const done = new Uint8Array(n);
  const heap = [];
  for (let i = 0; i < n; i++) heapPush(heap, [A[i].size, i]);
  const steps = []; // [k, d, [[i, a_ik], ...]]，按消元顺序
  let fill = 0;
  while (heap.length) {
    const [deg, k] = heapPop(heap);
    if (done[k] || deg !== A[k].size) continue;
    done[k] = 1;
    const rk = A[k];
    const d = rk.get(k);
    if (!(d > 1e-18) || !Number.isFinite(d)) return null;
    const nb = [];
    for (const [i, v] of rk) if (i !== k) nb.push([i, v]);
    for (const [i, ai] of nb) {
      const ri = A[i];
      ri.delete(k);
      const f = ai / d;
      for (const [j, aj] of nb) {
        const old = ri.get(j);
        if (old === undefined) {
          if (j > i) fill++;
          ri.set(j, -f * aj);
        } else {
          ri.set(j, old - f * aj);
        }
      }
    }
    for (const [i] of nb) heapPush(heap, [A[i].size, i]);
    steps.push([k, d, nb]);
  }
  for (const [k, d, nb] of steps) {
    const yk = y[k] / d;
    for (const [i, ai] of nb) y[i] -= ai * yk;
  }
  const x = new Array(n);
  for (let s = steps.length - 1; s >= 0; s--) {
    const [k, d, nb] = steps[s];
    let v = y[k];
    for (const [i, ai] of nb) v -= ai * x[i];
    x[k] = v / d;
    if (!Number.isFinite(x[k])) return null;
  }
  if (stats) stats.fill = fill;
  return x;
}
