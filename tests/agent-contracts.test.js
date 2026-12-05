'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');

function walkJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('worker isolation: worker/src does not import above worker/ and worker/src/shared uses zero Node built-ins', () => {
  const workerSrc = path.join(root, 'worker', 'src');
  for (const file of walkJs(workerSrc)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file);
    for (const m of src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const target = m[1];
      if (target.startsWith('.')) {
        const resolved = path.resolve(path.dirname(file), target);
        assert.ok(resolved.startsWith(path.join(root, 'worker') + path.sep), `${rel}: imports outside worker/: ${target}`);
      }
      if (rel.startsWith(path.join('worker', 'src', 'shared') + path.sep)) {
        assert.ok(!/^(?:node:)?(?:fs|path|os|child_process|http|https|net|tls|crypto)$/.test(target), `${rel}: Node built-in forbidden in shared worker closure: ${target}`);
      }
    }
  }
});

test('tokscale guard: package.json install/hub/lint/test/verify never invoke ensure:tokscale', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const name of ['install', 'postinstall', 'hub', 'lint', 'test', 'verify']) {
    const cmd = pkg.scripts?.[name] || '';
    assert.ok(!cmd.includes('ensure:tokscale'), `package.json script "${name}" must not invoke ensure:tokscale`);
  }
});

test('limits refresh trigger guard: COOLDOWN_BYPASS_REASONS excludes burn-rate', () => {
  const src = fs.readFileSync(path.join(root, 'src/shared/limits/runtime.js'), 'utf8');
  const m = src.match(/COOLDOWN_BYPASS_REASONS\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
  assert.ok(m, 'COOLDOWN_BYPASS_REASONS set not found');
  assert.ok(!m[1].includes('burn-rate'), 'burn-rate must not be in COOLDOWN_BYPASS_REASONS');
});

test('credentials stay in main: every provider account.js leaf is require-free', () => {
  const providersDir = path.join(root, 'src/shared/providers');
  for (const entry of fs.readdirSync(providersDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const acct = path.join(providersDir, entry.name, 'account.js');
    if (!fs.existsSync(acct)) continue;
    const src = fs.readFileSync(acct, 'utf8');
    assert.ok(!/\brequire\s*\(/.test(src), `${path.relative(root, acct)}: account.js must remain require-free`);
  }
});

test('public stats stay public: getStats() does not attach subscriptionVersion directly', () => {
  const src = fs.readFileSync(path.join(root, 'src/hub/server.js'), 'utf8');
  const m = src.match(/function getStats\(\)\s*\{([\s\S]*?)\n\s*\}/);
  assert.ok(m, 'getStats() not found in src/hub/server.js');
  assert.ok(!m[1].includes('subscriptionVersion'), 'getStats() must not attach subscriptionVersion');
});

test('balance quotas: balanceDisplay.js keys off credits metric', () => {
  const src = fs.readFileSync(path.join(root, 'src/shared/limits/balanceDisplay.js'), 'utf8');
  assert.ok(src.includes("'credits'") || src.includes('"credits"'), 'balanceDisplay.js must key off credits metric');
});
