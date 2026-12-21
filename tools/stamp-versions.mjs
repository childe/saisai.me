// 发布前给每个页面的 JS、CSS 加上内容版本号，浏览器缓存的旧文件就不会再被用。
//
// 用法：node tools/stamp-versions.mjs <站点目录>
// 会直接改写这个目录里的 HTML，只在发布用的副本上跑，不要在仓库里跑。
//
// 做法：
// - <script src>、<link rel="stylesheet" href> 后面加 ?v=<内容哈希>。
// - 模块之间的 import 不经过 HTML，所以在每个页面里写一份 import map，
//   把这个页面会加载到的每个模块地址映射到带 ?v= 的地址。页面里已有的 import map 会合并进去。
// 文件内容不变，版本号就不变，浏览器照常用缓存。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SKIP_DIRS = new Set(['node_modules']);

function listHtml(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listHtml(p));
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
// 只处理站内相对地址：外链、data:、已经带参数的都不碰。
const isLocal = url => !!url && !/^([a-z]+:|\/\/|#)/i.test(url) && !/[?#]/.test(url);
const isModuleFile = p => /\.m?js$/.test(p);

// 模块里写死的 import 地址：静态 import / export from / import('...')。
export function importSpecifiers(src) {
  const out = [];
  const res = [
    /\b(?:import|export)\s[^'";]*?\sfrom\s*['"]([^'"\n]+)['"]/g,
    /\bimport\s*['"]([^'"\n]+)['"]/g,
    /\bimport\(\s*['"]([^'"\n]+)['"]\s*\)/g,
  ];
  for (const re of res) for (const m of src.matchAll(re)) out.push(m[1]);
  return out;
}

const attr = (attrs, name) => attrs.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
const attrValue = (attrs, name) => { const m = attr(attrs, name); return m ? (m[2] ?? m[3]) : null; };

export function stampSite(siteDir) {
  const root = path.resolve(siteDir);
  const hashes = new Map();
  const version = file => {
    if (!hashes.has(file)) hashes.set(file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10));
    return hashes.get(file);
  };
  const stamped = [];
  for (const html of listHtml(root)) {
    const before = fs.readFileSync(html, 'utf8');
    const after = stampPage(before, path.dirname(html), root, version);
    if (after !== before) { fs.writeFileSync(html, after); stamped.push(path.relative(root, html)); }
  }
  return stamped;
}

export function stampPage(html, pageDir, root, version) {
  const toFs = url => (url.startsWith('/') ? path.join(root, url) : path.resolve(pageDir, url));
  const toUrl = file => { const r = path.relative(pageDir, file).split(path.sep).join('/'); return r.startsWith('.') ? r : `./${r}`; };

  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map(m => ({
    whole: m[0], index: m.index, attrs: m[1], body: m[2], type: (attrValue(m[1], 'type') ?? '').toLowerCase(), src: attrValue(m[1], 'src'),
  }));
  const mapScript = scripts.find(s => s.type === 'importmap');
  const existing = mapScript ? JSON.parse(mapScript.body) : {};
  const bare = { ...(existing.imports ?? {}) };

  // 从页面的模块入口出发，找出会加载到的所有模块文件。
  const reached = new Set();
  const visit = file => {
    if (reached.has(file) || !isModuleFile(file) || !isFile(file)) return;
    reached.add(file);
    follow(fs.readFileSync(file, 'utf8'), path.dirname(file));
  };
  const follow = (src, baseDir) => {
    for (const spec of importSpecifiers(src)) {
      if (/^\.{0,2}\//.test(spec)) { if (isLocal(spec)) visit(spec.startsWith('/') ? path.join(root, spec) : path.resolve(baseDir, spec)); }
      else if (typeof bare[spec] === 'string' && isLocal(bare[spec])) visit(toFs(bare[spec]));
    }
  };
  for (const s of scripts) {
    if (s.type !== 'module') continue;
    if (s.src) { if (isLocal(s.src)) visit(toFs(s.src)); } else follow(s.body, pageDir);
  }
  for (const target of Object.values(bare)) if (typeof target === 'string' && isLocal(target)) visit(toFs(target));

  const imports = {};
  for (const [k, v] of Object.entries(bare)) imports[k] = typeof v === 'string' && isLocal(v) && isFile(toFs(v)) ? `${v}?v=${version(toFs(v))}` : v;
  for (const file of [...reached].sort()) imports[toUrl(file)] = `${toUrl(file)}?v=${version(file)}`;
  const mapJson = JSON.stringify({ ...existing, imports }, null, 2);
  const mapTag = `<script type="importmap">\n${mapJson}\n</script>`;

  const withVersion = url => (isLocal(url) && isFile(toFs(url)) ? `${url}?v=${version(toFs(url))}` : url);
  let out = '';
  let last = 0;
  let mapWritten = !Object.keys(imports).length;
  for (const s of scripts) {
    out += html.slice(last, s.index);
    last = s.index + s.whole.length;
    if (s === mapScript) { out += mapTag; mapWritten = true; continue; }
    // import map 必须写在第一个模块脚本前面。
    if (!mapWritten && !mapScript && s.type === 'module') { out += `${mapTag}\n`; mapWritten = true; }
    if (s.src && isLocal(s.src)) {
      const m = attr(s.attrs, 'src');
      out += s.whole.replace(m[0], `src="${withVersion(s.src)}"`);
    } else out += s.whole;
  }
  out += html.slice(last);
  return out.replace(/<link\b[^>]*>/gi, tag => {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const m = attr(tag, 'href');
    const href = m && (m[2] ?? m[3]);
    return href && isLocal(href) ? tag.replace(m[0], `href="${withVersion(href)}"`) : tag;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  if (!dir) { console.error('用法：node tools/stamp-versions.mjs <站点目录>'); process.exit(2); }
  for (const f of stampSite(dir)) console.log(`stamped ${f}`);
}
