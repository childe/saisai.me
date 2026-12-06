import test from 'node:test';
import assert from 'node:assert/strict';
import { solveSparseSpd } from '../lib/sparse.js';
import { solveLinear } from '../lib/linalg.js';

const toRows = A => A.map(r => new Map(r.flatMap((v, j) => (v ? [[j, v]] : []))));
const close = (x, y, tol = 1e-9) => x.every((v, i) => Math.abs(v - y[i]) <= tol * (1 + Math.abs(y[i])));

test('solves a small SPD system', () => {
  const A = [[4, -1, 0], [-1, 4, -1], [0, -1, 4]];
  assert.ok(close(solveSparseSpd(3, toRows(A), [1, 2, 3]), solveLinear(A, [1, 2, 3])));
});

test('empty system', () => assert.deepEqual(solveSparseSpd(0, [], []), []));

test('singular returns null', () => {
  assert.equal(solveSparseSpd(2, toRows([[1, -1], [-1, 1]]), [1, 0]), null);
  assert.equal(solveSparseSpd(2, [new Map([[0, 1]]), new Map()], [1, 0]), null); // 空行
});

test('does not mutate inputs', () => {
  const rows = toRows([[2, -1], [-1, 2]]), b = [1, 1];
  const snap = JSON.stringify([rows.map(r => [...r]), b]);
  solveSparseSpd(2, rows, b);
  assert.equal(JSON.stringify([rows.map(r => [...r]), b]), snap);
});

test('random sparse conductance matrices match dense', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 30; t++) {
    const n = 5 + Math.floor(rnd() * 60);
    const A = Array.from({ length: n }, () => new Array(n).fill(0));
    const conn = (i, j) => {
      const g = [1e3, 1e-1, 1e-3, 1e-7][Math.floor(rnd() * 4)];
      A[i][i] += g; A[j][j] += g; A[i][j] -= g; A[j][i] -= g;
    };
    for (let i = 0; i < n; i++) A[i][i] += 1e-9; // GMIN
    // 求解只解连通分量：先随机连成一棵树，再加随机边。只靠 GMIN 接地的孤岛电压到 1e8 量级，新旧算法舍入不同，不代表真实电路。
    for (let i = 1; i < n; i++) conn(i, Math.floor(rnd() * i));
    for (let e = 0; e < n; e++) {
      const i = Math.floor(rnd() * n), j = Math.floor(rnd() * n);
      if (i !== j) conn(i, j);
    }
    A[0][0] += 10; // 接地
    const b = Array.from({ length: n }, () => rnd() - 0.5);
    const want = solveLinear(A, b);
    const got = solveSparseSpd(n, toRows(A), b);
    assert.ok(want && got && close(got, want, 1e-6), `case ${t}`);
  }
});

test('star graph has no fill', () => { // 电源轨：中心连着 3000 个端点
  const n = 3001, rows = Array.from({ length: n }, () => new Map());
  for (let i = 1; i < n; i++) { rows[i].set(i, 2); rows[i].set(0, -1); rows[0].set(i, -1); }
  rows[0].set(0, n);
  const stats = {};
  const x = solveSparseSpd(n, rows, new Array(n).fill(1), stats);
  assert.ok(x);
  assert.equal(stats.fill, 0);
});
