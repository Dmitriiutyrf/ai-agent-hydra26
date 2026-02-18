import fs from 'fs';
import path from 'path';
import { ESLint } from 'eslint';
import prettier from 'prettier';

const ANSI_RESET = "\x1b[0m";
const ANSI_RED = "\x1b[31m";
const ANSI_GREEN = "\x1b[32m";
const ANSI_YELLOW = "\x1b[33m";

const SESSION_SECRET = Math.random().toString(36).substring(7).toUpperCase();

function parseArgs(argv) {
  const o = { mode: 'strict', out: path.join(process.cwd(), 'artifacts', 'inquisitor-report.json'), sections: { headers: true, shaders: true, eslint: true, syntax: true, dead: true, innovation: true } };
  for (const a of argv) {
    if (a.startsWith('--out=')) o.out = a.substring(6);
    else if (a.startsWith('--mode=')) o.mode = a.substring(7);
    else if (a === '--zero') o.mode = 'zero';
    else if (a === '--no-headers') o.sections.headers = false;
    else if (a === '--no-shaders') o.sections.shaders = false;
    else if (a === '--no-eslint') o.sections.eslint = false;
    else if (a === '--no-syntax') o.sections.syntax = false;
    else if (a === '--no-dead') o.sections.dead = false;
    else if (a === '--no-innovation') o.sections.innovation = false;
  }
  return o;
}

function listFiles(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const d = stack.pop();
    const entries = fs.readdirSync(d);
    for (const e of entries) {
      const p = path.join(d, e);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        if (e === 'node_modules' || e === '.git') continue;
        stack.push(p);
      } else {
        out.push(p);
      }
    }
  }
  return out;
}

function shaderDensity(content) {
  const shaderRegex = /`[\s\S]*?void\s+main\s*\([\s\S]*?\)[\s\S]*?`/g;
  const ops = ['sin','cos','tan','asin','acos','atan','pow','exp','log','exp2','log2','sqrt','inversesqrt','abs','sign','floor','ceil','fract','mod','min','max','clamp','mix','step','smoothstep','length','distance','dot','cross','normalize','faceforward','reflect','refract','matrixCompMult','outerProduct','transpose','determinant','inverse'];
  const results = [];
  let m;
  while ((m = shaderRegex.exec(content)) !== null) {
    const code = m[0];
    let d = 0;
    for (const op of ops) {
      const r = new RegExp(`\\b${op}\\b`, 'g');
      const matches = code.match(r);
      if (matches) d += matches.length;
    }
    results.push({ length: code.length, density: d });
  }
  return results;
}

function checkHeadersAndShaders(files, opts) {
  const violations = [];
  const approvals = [];
  for (const f of files) {
    if (!f.endsWith('.js') && !f.endsWith('.ts')) continue;
    const c = fs.readFileSync(f, 'utf8');
    if (opts.headers) {
      const hasHeader = c.includes('ENGLISH_IDENTIFIER') && c.includes('WHEN_TO_CALL');
      if (!hasHeader) violations.push({ type: 'header', file: f });
    }
    if (f.includes('scripts\\') || f.includes('scripts/')) continue;
    if (opts.shaders) {
      const densities = shaderDensity(c);
      for (const s of densities) {
        const threshold = opts.threshold;
        if (s.length > 200 && s.density < threshold) violations.push({ type: 'shader_density', file: f, density: s.density });
        else if (s.length > 200) approvals.push({ file: f, density: s.density });
      }
    }
  }
  return { violations, approvals };
}

async function runESLintFix() {
  const eslint = new ESLint({ fix: true });
  const results = await eslint.lintFiles(['**/*.js']);
  await ESLint.outputFixes(results);
  let errors = 0;
  let warnings = 0;
  let fixedFiles = 0;
  const perRule = {};
  for (const r of results) {
    if (r.output) fixedFiles++;
    for (const m of r.messages) {
      if (m.severity === 2) errors++;
      else if (m.severity === 1) warnings++;
      const key = m.ruleId || 'unknown';
      perRule[key] = (perRule[key] || 0) + 1;
    }
  }
  const unused = perRule['no-unused-vars'] || 0;
  return { errors, warnings, fixedFiles, perRule, unused };
}

function validateSyntax(files) {
  const jsonErrors = [];
  const yamlErrors = [];
  const mdErrors = [];
  for (const f of files) {
    if (f.endsWith('.json')) {
      try { prettier.format(fs.readFileSync(f, 'utf8'), { parser: 'json' }); } catch (e) { jsonErrors.push({ file: f, error: e.message }); }
    }
    if (f.endsWith('.yml') || f.endsWith('.yaml')) {
      try { prettier.format(fs.readFileSync(f, 'utf8'), { parser: 'yaml' }); } catch (e) { yamlErrors.push({ file: f, error: e.message }); }
    }
    if (f.endsWith('.md')) {
      try { prettier.format(fs.readFileSync(f, 'utf8'), { parser: 'markdown' }); } catch (e) { mdErrors.push({ file: f, error: e.message }); }
    }
  }
  return { jsonErrors, yamlErrors, mdErrors };
}

function compareMajor(v, minMajor) {
  try {
    const m = v.match(/(\d+)\./);
    if (!m) return false;
    const major = parseInt(m[1], 10);
    return major < minMajor;
  } catch { return false; }
}

function checkModernJS(files) {
  const violations = [];
  const modernOps = ['const', 'let', 'async', 'await', 'import', '?.', '??'];
  const forbiddenPatterns = [
    /\bvar\b/,
    /\brequire\(/,
    /\brequest\b/,
    /function\s*\(\s*err\b/,
    /function\s+\w*\s*\(\s*err\b/
  ];
  for (const f of files) {
    if (!f.endsWith('.js') && !f.endsWith('.ts')) continue;
    const content = fs.readFileSync(f, 'utf8');
    const hasModern = modernOps.some(op => content.includes(op));
    if (!hasModern) {
      violations.push({ file: f, type: 'modern', message: 'No modern JS constructs (const/let/async/await/import) found.' });
    }
    for (const pat of forbiddenPatterns) {
      if (pat.test(content)) {
        violations.push({ file: f, type: 'forbidden', message: `Forbidden pattern detected: ${pat}` });
      }
    }
  }
  try {
    const pkgPath = path.join(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    if (deps['node-fetch'] && compareMajor(deps['node-fetch'], 3)) violations.push({ file: pkgPath, type: 'deprecated', message: 'node-fetch < 3 detected in package.json' });
    if (deps['fs-extra'] && compareMajor(deps['fs-extra'], 11)) violations.push({ file: pkgPath, type: 'deprecated', message: 'fs-extra outdated version detected in package.json' });
    if (deps['lodash'] && compareMajor(deps['lodash'], 4)) violations.push({ file: pkgPath, type: 'deprecated', message: 'lodash < 4 detected in package.json' });
  } catch {}
  return violations;
}

function checkLegacyAPI(files) {
  const violations = [];
  const legacyPatterns = [
    { re: /http\.request\(/, msg: 'http.request used (prefer fetch)' },
    { re: /https\.request\(/, msg: 'https.request used (prefer fetch)' },
    { re: /fs\.readFileSync\(/, msg: 'Synchronous fs.readFileSync used' },
    { re: /fs\.writeFileSync\(/, msg: 'Synchronous fs.writeFileSync used' },
    { re: /child_process\.execSync\(/, msg: 'Synchronous execSync used' },
    { re: /module\.exports\s*=/, msg: 'CommonJS export used (prefer ES modules)' }
  ];
  for (const f of files) {
    if (!f.endsWith('.js') && !f.endsWith('.ts')) continue;
    const content = fs.readFileSync(f, 'utf8');
    for (const p of legacyPatterns) {
      if (p.re.test(content)) violations.push({ file: f, type: 'legacy', message: p.msg });
    }
  }
  return violations;
}

async function fetchJson(url) {
  try {
    const { fetch } = globalThis;
    if (typeof fetch !== 'function') return null;
    const res = await fetch(url, { headers: { 'User-Agent': 'CPU-Maining-Inquisitor' } });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

async function getLatestLibraries() {
  const data = await fetchJson('https://api.npms.io/v2/search?q=keywords:javascript&size=5');
  if (!data || !data.results) return [];
  return data.results.map(r => ({ name: r.package?.name, desc: r.package?.description })).filter(x => x.name);
}

async function getUILibraryTrends() {
  const queries = [
    'react',
    'svelte',
    'vue',
    'd3',
    'chart.js',
    'recharts',
    'three.js',
    'tailwindcss'
  ];
  const seen = new Set();
  const out = [];
  for (const q of queries) {
    const data = await fetchJson(`https://api.npms.io/v2/search?q=${encodeURIComponent(q)}&size=3`);
    const results = (data && data.results) ? data.results : [];
    for (const r of results) {
      const name = r.package?.name;
      const desc = r.package?.description || '';
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push({ name, desc });
      }
    }
  }
  return out.slice(0, 10);
}

function buildInnovationSuggestions(modernViolations, legacyViolations) {
  const recs = new Set();
  if (modernViolations.some(v => v.type === 'modern')) recs.add('Use const/let, async/await, import/export, ?., ??');
  if (modernViolations.some(v => v.type === 'forbidden' && /\bvar\b/.test(String(v.message)))) recs.add('Replace var with let/const');
  if (modernViolations.some(v => v.type === 'forbidden' && /\brequire\(/.test(String(v.message)))) recs.add('Migrate to ES modules (import/export)');
  if (modernViolations.some(v => v.type === 'forbidden' && /\brequest\b/.test(String(v.message)))) recs.add('Replace request with fetch');
  if (legacyViolations.some(v => /http\.request|https\.request/.test(v.message))) recs.add('Prefer fetch for HTTP calls');
  if (legacyViolations.some(v => /Synchronous fs\./.test(v.message))) recs.add('Use fs.promises.* (async I/O)');
  if (legacyViolations.some(v => /CommonJS export/.test(v.message))) recs.add('Use ES modules export syntax');
  recs.add('Consider Zod/Joi for validation');
  recs.add('Consider RxJS for streams where applicable');
  return Array.from(recs);
}
 
async function getGithubTrending() {
  try {
    const token = process.env.GITHUB_TOKEN || '';
    const headers = { 'User-Agent': 'CPU-Maining-Inquisitor' };
    if (token) headers['Authorization'] = 'Bearer ' + token;
    const url = 'https://api.github.com/search/repositories?q=language:JavaScript&sort=updated&order=desc&per_page=5';
    const { fetch } = globalThis;
    const res = await fetch(url, { headers });
    if (!res.ok) return [];
    const data = await res.json();
    if (!data || !data.items) return [];
    return data.items.map(i => ({ name: i.full_name, url: i.html_url, desc: i.description || '' }));
  } catch { return []; }
}

async function getChangelogSummaries(ghRepos) {
  const out = [];
  for (const repo of ghRepos) {
    try {
      const m = String(repo.url || '').match(/github\.com\/([^/]+)\/([^/]+)/);
      if (!m) continue;
      const owner = m[1];
      const name = m[2];
      const token = process.env.GITHUB_TOKEN || '';
      const headers = { 'User-Agent': 'CPU-Maining-Inquisitor' };
      if (token) headers['Authorization'] = 'Bearer ' + token;
      const relUrl = `https://api.github.com/repos/${owner}/${name}/releases?per_page=3`;
      const { fetch } = globalThis;
      const relRes = await fetch(relUrl, { headers });
      let releases = [];
      if (relRes.ok) {
        const relData = await relRes.json();
        if (Array.isArray(relData)) {
          releases = relData.map(r => ({ name: r.name || r.tag_name, tag: r.tag_name, date: r.published_at || r.created_at || '' }));
        }
      }
      const candidates = ['CHANGELOG.md', 'Changelog.md', 'RELEASES.md'];
      let changelog = '';
      for (const file of candidates) {
        const clUrl = `https://api.github.com/repos/${owner}/${name}/contents/${file}`;
        const clRes = await fetch(clUrl, { headers });
        if (clRes.ok) {
          const clData = await clRes.json();
          const content = clData && clData.content ? Buffer.from(clData.content, 'base64').toString('utf8') : '';
          if (content) {
            const lines = content.split(/\r?\n/).slice(0, 12);
            changelog = lines.join('\n');
            break;
          }
        }
      }
      out.push({ repo: `${owner}/${name}`, releases, changelog });
    } catch {}
  }
  return out;
}

async function getUIReleaseNotes() {
  const repos = [
    { owner: 'facebook', name: 'react' },
    { owner: 'vuejs', name: 'core' },
    { owner: 'sveltejs', name: 'svelte' },
    { owner: 'd3', name: 'd3' },
    { owner: 'mrdoob', name: 'three.js' },
    { owner: 'tailwindlabs', name: 'tailwindcss' }
  ];
  const out = [];
  const token = process.env.GITHUB_TOKEN || '';
  const headers = { 'User-Agent': 'CPU-Maining-Inquisitor' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  for (const r of repos) {
    try {
      const relUrl = `https://api.github.com/repos/${r.owner}/${r.name}/releases?per_page=2`;
      const { fetch } = globalThis;
      const relRes = await fetch(relUrl, { headers });
      let notes = [];
      if (relRes.ok) {
        const relData = await relRes.json();
        if (Array.isArray(relData)) {
          notes = relData.map(x => ({
            name: x.name || x.tag_name,
            tag: x.tag_name,
            date: x.published_at || x.created_at || '',
            body: (x.body || '').split(/\r?\n/).slice(0, 8).join('\n')
          }));
        }
      }
      out.push({ repo: `${r.owner}/${r.name}`, notes });
    } catch {}
  }
  return out;
}

async function webSearchGoogle() {
  try {
    const key = process.env.GOOGLE_API_KEY || '';
    const cx = process.env.GOOGLE_CSE_ID || '';
    if (!key || !cx) return [];
    const q = encodeURIComponent('JavaScript TypeScript trends new features');
    const url = `https://www.googleapis.com/customsearch/v1?key=${key}&cx=${cx}&q=${q}`;
    const { fetch } = globalThis;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    return items.slice(0, 5).map(i => ({ title: i.title, url: i.link }));
  } catch { return []; }
}

async function webSearchBing() {
  try {
    const key = process.env.BING_SEARCH_KEY || '';
    if (!key) return [];
    const q = encodeURIComponent('JavaScript TypeScript trends new features');
    const url = `https://api.bing.microsoft.com/v7.0/search?q=${q}`;
    const { fetch } = globalThis;
    const res = await fetch(url, { headers: { 'Ocp-Apim-Subscription-Key': key } });
    if (!res.ok) return [];
    const data = await res.json();
    const web = (data.webPages && Array.isArray(data.webPages.value)) ? data.webPages.value : [];
    return web.slice(0, 5).map(i => ({ title: i.name, url: i.url }));
  } catch { return []; }
}

async function fetchRssHeadlines() {
  const feeds = [
    'https://hnrss.org/newest',
    'https://dev.to/feed',
    'https://www.smashingmagazine.com/feed/',
    'https://devblogs.microsoft.com/typescript/feed/',
    'https://eslint.org/feed.xml',
    'https://deno.com/blog/feed.xml',
    'https://nodejs.org/en/feed/blog.xml',
    'https://vitejs.dev/blog/index.xml'
  ];
  const parseItems = xml => {
    try {
      const items = [];
      const re = /<item[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?(?:<pubDate>([\s\S]*?)<\/pubDate>)?[\s\S]*?<\/item>/gi;
      let m;
      while ((m = re.exec(xml)) !== null) items.push({ title: m[1].trim(), url: m[2].trim(), date: (m[3] || '').trim() });
      return items;
    } catch { return []; }
  };
  const out = [];
  for (const f of feeds) {
    try {
      const { fetch } = globalThis;
      const res = await fetch(f, { headers: { 'User-Agent': 'CPU-Maining-Inquisitor' } });
      if (!res.ok) continue;
      const xml = await res.text();
      const items = parseItems(xml).slice(0, 3);
      for (const it of items) out.push({ feed: f, title: it.title, url: it.url, date: it.date });
    } catch {}
  }
  return out.slice(0, 10);
}
function packageEntryFiles(pkgPath) {
  const out = new Set();
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.bin) {
      for (const k of Object.keys(pkg.bin)) {
        out.add(path.resolve(path.dirname(pkgPath), pkg.bin[k]));
      }
    }
    if (pkg.scripts) {
      for (const k of Object.keys(pkg.scripts)) {
        const s = pkg.scripts[k];
        const m = s.match(/node\s+([^\s]+\.js)/i);
        if (m) out.add(path.resolve(path.dirname(pkgPath), m[1]));
      }
    }
  } catch {}
  return out;
}

function parseDeps(content, fromFile) {
  const deps = [];
  const reqRe = /require\(['"]([^'"]+)['"]\)/g;
  const impRe = /import\s+[^'"]*?from\s+['"]([^'"]+)['"]/g;
  const dynRe = /import\(['"]([^'"]+)['"]\)/g;
  const forkRe = /fork\([^,]*['"]([^'"]+\.js)['"]/g;
  const spawnRe = /spawn\([^,]*['"]([^'"]+\.js)['"]/g;
  const joinRe = /path\.join\(\s*__dirname\s*,\s*['"]([^'"]+\.js)['"]\s*\)/g;
  let m;
  const push = s => {
    if (!s.startsWith('.')) return;
    const base = path.dirname(fromFile);
    const abs = path.resolve(base, s);
    const candidates = [abs, abs + '.js', abs + '.ts', path.join(abs, 'index.js'), path.join(abs, 'index.ts')];
    for (const c of candidates) {
      if (fs.existsSync(c)) { deps.push(c); break; }
    }
  };
  while ((m = reqRe.exec(content)) !== null) push(m[1]);
  while ((m = impRe.exec(content)) !== null) push(m[1]);
  while ((m = dynRe.exec(content)) !== null) push(m[1]);
  const pushDirect = s => {
    const base = path.dirname(fromFile);
    const abs = path.resolve(base, s);
    if (fs.existsSync(abs)) deps.push(abs);
  };
  while ((m = forkRe.exec(content)) !== null) pushDirect(m[1]);
  while ((m = spawnRe.exec(content)) !== null) pushDirect(m[1]);
  while ((m = joinRe.exec(content)) !== null) {
    const base = path.dirname(fromFile);
    const abs = path.resolve(base, m[1]);
    if (fs.existsSync(abs)) deps.push(abs);
  }
  return deps;
}

function deadFiles(files, entries) {
  const jsFiles = files.filter(f => f.endsWith('.js') || f.endsWith('.ts'));
  const inbound = new Map();
  const setInbound = t => inbound.set(t, (inbound.get(t) || 0) + 1);
  for (const f of jsFiles) inbound.set(f, 0);
  for (const f of jsFiles) {
    const c = fs.readFileSync(f, 'utf8');
    const deps = parseDeps(c, f);
    for (const d of deps) if (inbound.has(d)) setInbound(d);
  }
  const entrySet = new Set([...entries]);
  const candidates = [];
  for (const f of jsFiles) {
    const isEntry = entrySet.has(path.resolve(f));
    const isTest = f.includes('tests\\') || f.includes('tests/');
    const isScript = f.includes('scripts\\') || f.includes('scripts/');
    const isConfig = f.includes('config\\') || f.includes('config/') || /\.config\.(js|ts|mjs|json)$/i.test(f);
    const isPublic = f.includes('public\\') || f.includes('public/');
    const isArtifact = f.includes('artifacts\\') || f.includes('artifacts/');
    const isDbIndex = f.endsWith(path.join('services', 'db', 'index.js'));
    if (!isEntry && !isTest && !isScript && !isConfig && !isPublic && !isArtifact && !isDbIndex && (inbound.get(f) || 0) === 0) candidates.push(f);
  }
  return candidates;
}

function generateCodemodSuggestions(files) {
  const suggestions = [];
  const inScope = f => (f.includes('server\\') || f.includes('server/')) || (f.includes('services\\') || f.includes('services/')) || (f.includes('agent\\') || f.includes('agent/')) || (f.includes('scripts\\') || f.includes('scripts/'));
  for (const f of files) {
    if (!inScope(f)) continue;
    if (!f.endsWith('.js') && !f.endsWith('.ts')) continue;
    const c = fs.readFileSync(f, 'utf8');
    const s = [];
    if (/fs\.readFileSync\(/.test(c)) s.push('Replace fs.readFileSync with await fs.promises.readFile');
    if (/fs\.writeFileSync\(/.test(c)) s.push('Replace fs.writeFileSync with await fs.promises.writeFile');
    if (/http\.request\(/.test(c) || /https\.request\(/.test(c)) s.push('Replace http/https.request with fetch');
    if (/module\.exports\s*=/.test(c)) s.push('Replace module.exports with ES module export');
    if (/require\(/.test(c)) s.push('Replace require(...) with import');
    if (s.length) suggestions.push({ file: f, actions: s });
  }
  return suggestions;
}

async function main() {
  console.log(`[INQUISITOR] Session: ${SESSION_SECRET}`);
  console.log(`[INQUISITOR] Running extended diagnostics`);
  const args = parseArgs(process.argv.slice(2));
  const threshold = args.mode === 'soft' ? 20 : (args.mode === 'zero' ? 40 : 30);
  const root = process.cwd();
  const files = listFiles(root);
  const hh = checkHeadersAndShaders(files, { headers: args.sections.headers, shaders: args.sections.shaders, threshold });
  const legacyViolations = checkLegacyAPI(files);
  const modernViolations = checkModernJS(files);
  const codemods = generateCodemodSuggestions(files);
  const es = args.sections.eslint ? await runESLintFix() : { errors: 0, warnings: 0, fixedFiles: 0, perRule: {}, unused: 0 };
  const syn = args.sections.syntax ? validateSyntax(files) : { jsonErrors: [], yamlErrors: [], mdErrors: [] };
  const entries = packageEntryFiles(path.join(root, 'package.json'));
  entries.add(path.join(root, 'server.js'));
  entries.add(path.join(root, 'agent', 'main.js'));
  const dead = args.sections.dead ? deadFiles(files, entries) : [];
  const summaryViolations = hh.violations.length + (args.sections.syntax ? (syn.jsonErrors.length + syn.yamlErrors.length + syn.mdErrors.length) : 0) + (args.sections.eslint ? ((es.errors || 0)) : 0);
  for (const v of hh.violations) {
    if (v.type === 'header') console.log(`${ANSI_RED}[VIOLATION] Missing Header: ${v.file}${ANSI_RESET}`);
    else console.log(`${ANSI_RED}[VIOLATION] Shader Density < ${threshold}: ${v.density} in ${v.file}${ANSI_RESET}`);
  }
  for (const a of hh.approvals) {
    console.log(`${ANSI_GREEN}[MATH_PROVE] Shader Density: ${a.density} ${ANSI_RESET}`);
  }
  for (const v of modernViolations) {
    console.log(`${ANSI_RED}[MODERN_CHECK] ${v.message}: ${v.file}${ANSI_RESET}`);
  }
  for (const v of legacyViolations) {
    console.log(`${ANSI_RED}[LEGACY_CHECK] ${v.message}: ${v.file}${ANSI_RESET}`);
  }
  for (const s of codemods) {
    console.log(`${ANSI_YELLOW}[CODEMOD] ${s.file}: ${s.actions.join(' ; ')}`);
  }
  if (es.fixedFiles > 0) console.log(`${ANSI_YELLOW}[ESLINT] Auto-fixed files: ${es.fixedFiles}${ANSI_RESET}`);
  console.log(`${ANSI_YELLOW}[ESLINT] Errors: ${es.errors}, Warnings: ${es.warnings}, no-unused-vars: ${es.unused}${ANSI_RESET}`);
  if (syn.jsonErrors.length) console.log(`${ANSI_RED}[SYNTAX] JSON errors: ${syn.jsonErrors.length}${ANSI_RESET}`);
  if (syn.yamlErrors.length) console.log(`${ANSI_RED}[SYNTAX] YAML errors: ${syn.yamlErrors.length}${ANSI_RESET}`);
  if (syn.mdErrors.length) console.log(`${ANSI_RED}[SYNTAX] MD errors: ${syn.mdErrors.length}${ANSI_RESET}`);
  if (dead.length) console.log(`${ANSI_YELLOW}[DEAD] Unreferenced files: ${dead.length}${ANSI_RESET}`);
  let trending = [];
  let innovationRecs = [];
  let gh = [];
  let rss = [];
  let google = [];
  let bing = [];
  let ui = [];
  let changelog = [];
  let uiReleases = [];
  if (args.sections.innovation) {
    trending = await getLatestLibraries();
    innovationRecs = buildInnovationSuggestions(modernViolations, legacyViolations);
    if (trending.length) {
      console.log(`${ANSI_GREEN}[INNOVATION] Top JS libs: ${trending.map(t => t.name).join(', ')}${ANSI_RESET}`);
    }
    if (innovationRecs.length) {
      console.log(`${ANSI_YELLOW}[INNOVATION] Recommendations: ${innovationRecs.join('; ')}${ANSI_RESET}`);
    }
    gh = await getGithubTrending();
    rss = await fetchRssHeadlines();
    google = await webSearchGoogle();
    bing = await webSearchBing();
    ui = await getUILibraryTrends();
    uiReleases = await getUIReleaseNotes();
    changelog = await getChangelogSummaries(gh);
    if (gh.length) console.log(`${ANSI_GREEN}[INNOVATION] GitHub trending: ${gh.map(x => x.name).join(', ')}${ANSI_RESET}`);
    if (rss.length) console.log(`${ANSI_GREEN}[INNOVATION] RSS headlines: ${rss.slice(0,3).map(x => x.title).join(' | ')}${ANSI_RESET}`);
    if (google.length) console.log(`${ANSI_GREEN}[INNOVATION] Google CSE: ${google.slice(0,3).map(x => x.title).join(' | ')}${ANSI_RESET}`);
    if (bing.length) console.log(`${ANSI_GREEN}[INNOVATION] Bing: ${bing.slice(0,3).map(x => x.title).join(' | ')}${ANSI_RESET}`);
    if (ui.length) console.log(`${ANSI_GREEN}[INNOVATION] UI libs: ${ui.map(x => x.name).join(', ')}${ANSI_RESET}`);
    if (changelog.length) console.log(`${ANSI_GREEN}[INNOVATION] Changelogs fetched: ${changelog.length}${ANSI_RESET}`);
  }
  const report = {
    session: SESSION_SECRET,
    mode: args.mode,
    threshold,
    sections: args.sections,
    headers: { violations: hh.violations.filter(v => v.type === 'header').length },
    shaders: { weak: hh.violations.filter(v => v.type === 'shader_density').length, approvals: hh.approvals.length },
    eslint: { errors: es.errors, warnings: es.warnings, fixedFiles: es.fixedFiles, perRule: es.perRule },
    modernJS: modernViolations.filter(v => v.type !== 'deprecated' && v.type !== 'forbidden'),
    legacyAPI: legacyViolations,
    forbiddenPackages: modernViolations.filter(v => v.type === 'deprecated'),
    innovation: { trendingLibraries: trending, recommendations: innovationRecs, sources: { github: gh, rss, google, bing, ui, uiReleases, changelog } },
    syntax: { jsonErrors: syn.jsonErrors, yamlErrors: syn.yamlErrors, mdErrors: syn.mdErrors },
    deadFiles: dead,
    codemods: { suggestions: codemods }
  };
  console.log(JSON.stringify(report, null, 2));
  try {
    const dir = path.dirname(args.out);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(args.out, JSON.stringify(report, null, 2));
    console.log(`${ANSI_GREEN}[REPORT] Saved to ${args.out}${ANSI_RESET}`);
  } catch (e) {
    console.log(`${ANSI_RED}[REPORT] Save failed: ${e.message}${ANSI_RESET}`);
  }
  let fail = summaryViolations > 0;
  if (args.mode === 'zero') {
    const headerFail = hh.violations.some(v => v.type === 'header');
    const shaderFail = hh.violations.some(v => v.type === 'shader_density');
    const eslintFail = args.sections.eslint && ((es.errors > 0) || (es.warnings > 0));
    const deadFail = args.sections.dead && (dead.length > 0);
    const modernFail = modernViolations.length > 0;
    const legacyFail = legacyViolations.length > 0;
    const forbiddenFail = report.forbiddenPackages.length > 0;
    fail = headerFail || shaderFail || eslintFail || deadFail || modernFail || legacyFail || forbiddenFail;
  } else if (args.mode === 'soft') {
    const syntaxFail = (syn.jsonErrors.length + syn.yamlErrors.length + syn.mdErrors.length) > 0;
    const eslintFail = es.errors > 0;
    fail = syntaxFail || eslintFail;
  }
  if (fail) {
    console.log(`${ANSI_RED}[INQUISITOR] FAILED${ANSI_RESET}`);
    process.exit(1);
  } else {
    console.log(`${ANSI_GREEN}[INQUISITOR] SUCCESS${ANSI_RESET}`);
    process.exit(0);
  }
}

main().catch(e => {
  console.error(`[INQUISITOR] Fatal Error: ${e.message}`);
  process.exit(1);
});
