// 稀疏对称正定方程组：动态最小度顺序的 LDLᵀ 消元。不修改入参。
//
// rows[i] 是第 i 行的非零元素（含对角），调用方保证对称。每一步消去当前非零最少的节点：
// 电源轨这种连着很多端点的节点会留到最后，不会把整张表填满。

// 二叉小顶堆，按「度 × n + 节点」排序的整数键；度变了就再压一份，弹出时丢掉过期的。
function createHeap(cap) {
  return { keys: new Float64Array(cap), size: 0 };
}

function heapPush(h, key) {
  if (h.size === h.keys.length) {
    const k = new Float64Array(h.keys.length * 2);
    k.set(h.keys);
    h.keys = k;
  }
  const ks = h.keys;
  let i = h.size++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (ks[p] <= key) break;
    ks[i] = ks[p];
    i = p;
  }
  ks[i] = key;
}

function heapPop(h) {
  const ks = h.keys;
  const top = ks[0];
  const last = ks[--h.size];
  const n = h.size;
  let i = 0;
  for (;;) {
    const l = 2 * i + 1;
    if (l >= n) break;
    const c = l + 1 < n && ks[l + 1] < ks[l] ? l + 1 : l;
    if (ks[c] >= last) break;
    ks[i] = ks[c];
    i = c;
  }
  ks[i] = last;
  return top;
}

// stats 传入时写回 fill：消元新增的非零位置个数（对称的一对只算一次）。主元不够大返回 null。
export function solveSparseSpd(n, rows, b, stats) {
  if (stats) stats.fill = 0;
  if (n === 0) return [];
  const A = rows.map(r => new Map(r));
  const y = b.slice();
  const done = new Uint8Array(n);
  const deg = new Int32Array(n); // 入堆时的度
  const heap = createHeap(n * 2);
  for (let i = 0; i < n; i++) { deg[i] = A[i].size; heapPush(heap, deg[i] * n + i); }
  const steps = []; // [k, d, 邻居, 系数]，按消元顺序
  let fill = 0;
  while (heap.size) {
    const key = heapPop(heap);
    const k = key % n;
    if (done[k] || (key - k) / n !== deg[k]) continue;
    done[k] = 1;
    const rk = A[k];
    const d = rk.get(k);
    if (!(d > 1e-18) || !Number.isFinite(d)) return null;
    const m = rk.size - 1;
    const ni = new Int32Array(m), nv = new Float64Array(m);
    let c = 0;
    for (const [i, v] of rk) if (i !== k) { ni[c] = i; nv[c++] = v; }
    for (let p = 0; p < m; p++) {
      const i = ni[p], ri = A[i];
      ri.delete(k);
      const f = nv[p] / d;
      for (let q = 0; q < m; q++) {
        const j = ni[q];
        const old = ri.get(j);
        if (old === undefined) {
          if (j > i) fill++;
          ri.set(j, -f * nv[q]);
        } else {
          ri.set(j, old - f * nv[q]);
        }
      }
      if (ri.size !== deg[i]) { deg[i] = ri.size; heapPush(heap, deg[i] * n + i); }
    }
    steps.push(k, d, ni, nv);
  }
  for (let s = 0; s < steps.length; s += 4) {
    const k = steps[s], ni = steps[s + 2], nv = steps[s + 3];
    const yk = y[k] / steps[s + 1];
    for (let p = 0; p < ni.length; p++) y[ni[p]] -= nv[p] * yk;
  }
  const x = new Array(n);
  for (let s = steps.length - 4; s >= 0; s -= 4) {
    const k = steps[s], ni = steps[s + 2], nv = steps[s + 3];
    let v = y[k];
    for (let p = 0; p < ni.length; p++) v -= nv[p] * x[ni[p]];
    x[k] = v / steps[s + 1];
    if (!Number.isFinite(x[k])) return null;
  }
  if (stats) stats.fill = fill;
  return x;
}
