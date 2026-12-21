import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stampSite, importSpecifiers } from '../tools/stamp-versions.mjs';

const repo = path.resolve(new URL('..', import.meta.url).pathname);

function makeSite(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-'));
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
  return dir;
}
const mapOf = html => JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;

test('importSpecifiers finds static, re-export, side-effect and literal dynamic imports', () => {
  const src = `import a from './a.js';\nimport {\n  b,\n  c,\n} from "../b.js";\nexport * from './c.js';\nimport './d.js';\nconst e = await import('./e.js');\nimport x from 'three';`;
  assert.deepEqual(importSpecifiers(src).sort(), ['../b.js', './a.js', './c.js', './d.js', './e.js', 'three']);
});

test('module page: entry, every imported module and the stylesheet get versions', () => {
  const dir = makeSite({
    'app/index.html': '<head><link rel="stylesheet" href="styles.css"><script type="module" src="main.js"></script></head>',
    'app/styles.css': 'body{}',
    'app/main.js': "import { x } from './lib/x.js';\nimport three from 'three';",
    'app/lib/x.js': "export * from '../../shared/y.js';",
    'shared/y.js': 'export const y = 1;',
    'app/unused.js': 'export {}',
  });
  stampSite(dir);
  const html = fs.readFileSync(path.join(dir, 'app/index.html'), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="styles\.css\?v=[0-9a-f]{10}">/);
  assert.match(html, /<script type="module" src="main\.js\?v=[0-9a-f]{10}"><\/script>/);
  // import map 在模块脚本前面
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'));
  const map = mapOf(html);
  assert.deepEqual(Object.keys(map).sort(), ['../shared/y.js', './lib/x.js', './main.js']);
  for (const [k, v] of Object.entries(map)) assert.match(v, new RegExp(`^${k.replace(/\./g, '\\.')}\\?v=[0-9a-f]{10}$`));
  // 入口 src 和 import map 里的版本一致，不会加载出两份 main.js
  assert.equal(html.match(/src="main\.js(\?v=\w+)"/)[1], map['./main.js'].slice('./main.js'.length));
});

test('existing import map is merged and its bare targets are versioned and followed', () => {
  const dir = makeSite({
    'find/index.html': '<script type="importmap">{ "imports": { "three": "../vendor/three.module.js" } }</script>\n<script type="module" src="main.js"></script>',
    'find/main.js': "import * as THREE from 'three';",
    'vendor/three.module.js': "import { a } from './three.core.js';",
    'vendor/three.core.js': 'export const a = 1;',
  });
  stampSite(dir);
  const html = fs.readFileSync(path.join(dir, 'find/index.html'), 'utf8');
  assert.equal(html.match(/type="importmap"/g).length, 1);
  const map = mapOf(html);
  assert.match(map.three, /^\.\.\/vendor\/three\.module\.js\?v=\w{10}$/);
  assert.ok(map['../vendor/three.core.js']);
  assert.ok(map['./main.js']);
});

test('classic scripts get versions; external, inline and already-versioned ones are left alone', () => {
  const page = '<script src="a.js"></script><script src="https://cdn.example/x.js"></script><script>var z;</script><script src="b.js?v=1"></script>';
  const dir = makeSite({ 'p/index.html': page, 'p/a.js': '1', 'p/b.js': '2' });
  stampSite(dir);
  const html = fs.readFileSync(path.join(dir, 'p/index.html'), 'utf8');
  assert.match(html, /<script src="a\.js\?v=\w{10}"><\/script><script src="https:\/\/cdn\.example\/x\.js"><\/script><script>var z;<\/script><script src="b\.js\?v=1"><\/script>/);
  assert.doesNotMatch(html, /importmap/);
});

test('version changes only when the file content changes', () => {
  const files = { 'p/index.html': '<script type="module" src="m.js"></script>', 'p/m.js': "import './n.js';", 'p/n.js': 'one' };
  const v = dir => mapOf(fs.readFileSync(path.join(dir, 'p/index.html'), 'utf8'));
  const a = makeSite(files); stampSite(a);
  const b = makeSite(files); stampSite(b);
  const c = makeSite({ ...files, 'p/n.js': 'two' }); stampSite(c);
  assert.deepEqual(v(a), v(b));
  assert.equal(v(a)['./m.js'], v(c)['./m.js']);
  assert.notEqual(v(a)['./n.js'], v(c)['./n.js']);
});

// 在真实站点的副本上跑：每个模块页面加载到的每个站内模块都要在 import map 里。
test('real site: every module page maps every local module it can reach', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-site-'));
  fs.cpSync(repo, dir, { recursive: true, filter: src => !/(^|\/)(\.git|\.worktrees|node_modules)(\/|$)/.test(path.relative(repo, src)) });
  const stamped = stampSite(dir);
  for (const page of ['circuit/index.html', 'find-it/index.html', 'maze-3d/index.html', 'pinyin/index.html', 'solve-equation/index.html', 'sudoku/index.html', 'english-audio/index.html']) {
    assert.ok(stamped.includes(page), `${page} not stamped`);
  }
  const circuit = fs.readFileSync(path.join(dir, 'circuit/index.html'), 'utf8');
  const map = mapOf(circuit);
  for (const f of ['./app.js', './view.js', './lib/specs.js', './lib/tasks/ch1-parts.js']) assert.ok(map[f], f);
  assert.match(circuit, /href="styles\.css\?v=\w{10}"/);
  // 每个映射目标都存在
  for (const page of stamped.filter(p => /type="importmap"/.test(fs.readFileSync(path.join(dir, p), 'utf8')))) {
    for (const v of Object.values(mapOf(fs.readFileSync(path.join(dir, page), 'utf8')))) {
      assert.ok(fs.existsSync(path.resolve(dir, path.dirname(page), v.replace(/\?.*$/, ''))), `${page}: ${v}`);
    }
  }
  const findIt = mapOf(fs.readFileSync(path.join(dir, 'find-it/index.html'), 'utf8'));
  assert.match(findIt.three, /^\.\.\/maze-3d\/vendor\/three\.module\.js\?v=/);
  assert.ok(findIt['../maze-3d/vendor/three.core.js']);
  fs.rmSync(dir, { recursive: true, force: true });
});
