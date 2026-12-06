import test from 'node:test';
import assert from 'node:assert/strict';
import { chipName, cleanName, CHIP_NAME_MAX } from '../lib/chip-shape.js';
import { packCircuit, encodeCircuit, decodeCircuit } from '../lib/share.js';
import { emptyLibrary, addDefs, renameInLibrary, libraryDefs } from '../lib/library.js';
import { makeDef, makeCircuit } from './chip-helpers.js';

test('chipName falls back to the number', () => {
  assert.equal(chipName({ n: 3 }), '芯片 3');
  assert.equal(chipName({ n: 3, name: '闪灯' }), '闪灯');
  assert.equal(chipName({ n: 3, name: '' }), '芯片 3');
});

test('cleanName trims, drops control characters and cuts to the limit', () => {
  assert.equal(CHIP_NAME_MAX, 8);
  assert.equal(cleanName('  红绿灯  '), '红绿灯');
  assert.equal(cleanName('a\u0000b\nc'), 'abc');
  assert.equal(cleanName('一二三四五六七八九十'), '一二三四五六七八');
  assert.equal(cleanName('🌈🌈🌈🌈🌈🌈🌈🌈🌈'), '🌈🌈🌈🌈🌈🌈🌈🌈');
  assert.equal(cleanName(42), '');
});

const def = name => ({ ...makeDef({ id: 'kA', n: 1, pins: [['p1', 'a', 'l'], ['p1', 'b', 'r']], parts: [['p1', 'resistor', 0, 0]] }), ...(name ? { name } : {}) });
const withChip = d => makeCircuit({ parts: [['p1', 'chip', 20, 10, 0, { ref: 'kA' }]], wires: [], chips: { kA: d } });

test('share keeps the chip name, and links without names still open', async () => {
  const named = withChip(def('红绿灯'));
  const row = packCircuit(named).k[0];
  assert.equal(row.length, 9);
  const back = await decodeCircuit(await encodeCircuit(named));
  assert.equal(back.chips.kA.name, '红绿灯');
  const plain = withChip(def());
  assert.equal(packCircuit(plain).k[0].length, 8);
  const back2 = await decodeCircuit(await encodeCircuit(plain));
  assert.equal(back2.chips.kA.name, undefined);
});

test('library rename changes only that chip', () => {
  const lib = addDefs(emptyLibrary(), { kA: def() }, 'kA');
  const out = renameInLibrary(lib, 'kA', '  小闪灯 ');
  assert.equal(libraryDefs(out).kA.name, '小闪灯');
  assert.equal(libraryDefs(lib).kA.name, undefined);
  assert.equal(renameInLibrary(lib, 'kZ', 'x'), lib);
  // 清空名字回到编号
  assert.equal(libraryDefs(renameInLibrary(out, 'kA', '   ')).kA.name, undefined);
});
