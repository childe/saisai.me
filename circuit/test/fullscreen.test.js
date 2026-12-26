import test from 'node:test';
import assert from 'node:assert/strict';
import { createFullscreen } from '../lib/fullscreen.js';

// 假的 document：api 为 false 表示没有 Fullscreen API，deny 表示请求被拒绝。
function fakeDoc({ api = true, deny = false } = {}) {
  const doc = new EventTarget();
  doc.fullscreenEnabled = api;
  doc.fullscreenElement = null;
  doc.documentElement = {};
  const change = el => { doc.fullscreenElement = el; doc.dispatchEvent(new Event('fullscreenchange')); };
  if (api) {
    doc.documentElement.requestFullscreen = async () => {
      if (deny) throw new TypeError('denied');
      change(doc.documentElement);
    };
    doc.exitFullscreen = async () => change(null);
  }
  doc.leave = () => change(null);
  return doc;
}
const settle = () => new Promise(r => setTimeout(r));

test('toggle enters and leaves real fullscreen', async () => {
  const doc = fakeDoc(), seen = [];
  const fs = createFullscreen(doc, on => seen.push(on));
  assert.equal(fs.active, false);
  fs.toggle();
  await settle();
  assert.equal(fs.active, true);
  assert.equal(doc.fullscreenElement, doc.documentElement);
  assert.equal(seen.at(-1), true);
  fs.toggle();
  await settle();
  assert.equal(fs.active, false);
  assert.equal(doc.fullscreenElement, null);
  assert.equal(seen.at(-1), false);
});

for (const [name, opts] of [['no Fullscreen API', { api: false }], ['request denied', { deny: true }]]) {
  test(`${name}: still fills the page and can leave`, async () => {
    const doc = fakeDoc(opts), seen = [];
    const fs = createFullscreen(doc, on => seen.push(on));
    fs.toggle();
    await settle();
    assert.equal(fs.active, true);
    fs.exit();
    await settle();
    assert.equal(fs.active, false);
    assert.deepEqual(seen, [true, false]);
  });
}

test('leaving through the browser turns it off', async () => {
  const doc = fakeDoc(), seen = [];
  const fs = createFullscreen(doc, on => seen.push(on));
  fs.toggle();
  await settle();
  doc.leave();
  assert.equal(fs.active, false);
  assert.equal(seen.at(-1), false);
});
