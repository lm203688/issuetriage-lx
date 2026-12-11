'use strict';
/* IssueTriage — vsce-equivalent package validation.
   Mirrors the checks @vscode/vsce performs for a publishable package, without
   needing the network (vsce is not installable in this sandbox).
   Run: node test/validate-package.cjs */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('PASS ' + name); }
  else { fail += 1; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// required / recommended fields
for (const f of ['name', 'displayName', 'publisher', 'version', 'engines', 'main', 'contributes', 'license', 'repository']) {
  ok('field ' + f, pkg[f] !== undefined);
}
ok('name valid (lowercase, hyphens)', /^[a-z0-9][a-z0-9-]*$/.test(pkg.name), pkg.name);
ok('version semver', /^\d+\.\d+\.\d+$/.test(pkg.version), pkg.version);
ok('engines.vscode valid', /\^?1\.\d+\.\d+$/.test(pkg.engines.vscode), pkg.engines.vscode);
ok('publisher set', !!pkg.publisher && pkg.publisher === 'LxStudio', pkg.publisher);
ok('main file exists', fs.existsSync(path.join(root, pkg.main)), pkg.main);

// icon
try {
  const iconPath = path.join(root, pkg.icon || 'icon.png');
  ok('icon exists', fs.existsSync(iconPath));
  const buf = fs.readFileSync(iconPath);
  ok('icon is PNG', buf.slice(1, 4).toString('latin1') === 'PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  ok('icon >= 128x128', w >= 128 && h >= 128, w + 'x' + h);
} catch (e) { ok('icon checks', false, e.message); }

// activationEvents cover every contributed command
{
  const cmds = (pkg.contributes.commands || []).map((c) => c.command);
  const events = pkg.activationEvents || [];
  const missing = cmds.filter((c) => !events.includes('onCommand:' + c));
  ok('activationEvents cover all commands', missing.length === 0, missing.join(', '));
  ok('commands non-empty', cmds.length > 0);
  ok('command categories consistent', cmds.every((c) => (pkg.contributes.commands.find((x) => x.command === c).title.includes('IssueTriage'))));
}

// no network dependency / no placeholder priceId
const raw = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
ok('buyoutLink has real priceId', raw.includes('priceId=pri_01m9h8p0zkwwgrbcngdv7j6qap'));
ok('dependencies empty (self-contained)', Object.keys(pkg.dependencies || {}).length === 0);

// license + legal docs
for (const f of ['LICENSE.md', 'privacy-policy.html', 'terms.html', 'refund.html']) {
  ok('doc ' + f, fs.existsSync(path.join(root, f)));
}
ok('README exists', fs.existsSync(path.join(root, 'README.md')));
ok('CHANGELOG exists', fs.existsSync(path.join(root, 'CHANGELOG.md')));
ok('CHANGELOG has 1.0.0 entry', fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').includes('1.0.0'));

// package contents (what would go into the .vsix after .vscodeignore)
{
  const ign = fs.readFileSync(path.join(root, '.vscodeignore'), 'utf8').split(/\r?\n/).filter(Boolean);
  function walk(d, out) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['.git', 'node_modules'].includes(e.name)) continue;
      const fp = path.join(d, e.name);
      if (e.isDirectory()) walk(fp, out);
      else out.push(path.relative(root, fp).replace(/\\/g, '/'));
    }
    return out;
  }
  const all = walk(root, []);
  const kept = all.filter((f) => !ign.some((pat) => pat.includes('/*') ? f.endsWith(pat.slice(-1)) : f.startsWith(pat.replace(/\/$/, '')) && pat.length > 0));
  ok('package contents non-empty', kept.length > 0, kept.join(', '));
  ok('no test/ in package', kept.every((f) => !f.startsWith('test/')));
  ok('no screenshot mockups in package', kept.every((f) => !f.startsWith('assets/screenshots/')));
  console.log('\nwould package ' + kept.length + ' files: ' + kept.join(', '));
}

console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
