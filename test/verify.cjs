'use strict';
/* IssueTriage self-check: package fields, module syntax, triage rule engine, gemini
   parse, MCP tool descriptions, CJK 0, banned words 0, JSON-LD parse.
   Run: node test/verify.cjs */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('PASS ' + name); }
  else { fail += 1; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
function walk(d) {
  const out = [];
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.git'].includes(e.name)) continue;
    const fp = path.join(d, e.name);
    if (e.isDirectory()) out.push(...walk(fp));
    else out.push(fp);
  }
  return out;
}
const textExt = ['.js', '.md', '.html', '.json'];
const textFiles = walk(root).filter((f) => textExt.includes(path.extname(f)));

let cjkHits = [];
for (const f of textFiles) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /[\u4e00-\u9fff]/g;
  let m; while ((m = re.exec(s))) cjkHits.push(path.relative(root, f));
}
ok('CJK=0', cjkHits.length === 0, cjkHits.slice(0, 5).join('; '));

{
  const banned = ['photos never leave', 'data never leaves', 'zero upload', 'never leave', 'tax deduction', 'accounting-grade'];
  let hits = [];
  for (const f of textFiles) {
    const s = fs.readFileSync(f, 'utf8').toLowerCase();
    for (const b of banned) if (s.includes(b)) hits.push(path.relative(root, f) + ':' + b);
  }
  ok('banned words = 0', hits.length === 0, hits.join('; '));
}

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  ok('pkg name', pkg.name === 'issuetriage-lx');
  ok('pkg publisher', pkg.publisher === 'LxStudio');
  ok('pkg main', pkg.main === './extension.js');
  ok('pkg engines vscode', /^(\^|~)?1\./.test(pkg.engines.vscode));
  ok('pkg mcp script', pkg.scripts && pkg.scripts.mcp === 'node ./mcp/server.js');
  ok('pkg has triage cmd', pkg.contributes.commands.some((c) => c.command === 'issuetriage.triage'));
  ok('pkg has activatePro cmd', pkg.contributes.commands.some((c) => c.command === 'issuetriage.activatePro'));
  ok('pkg buyoutLink has real priceId', JSON.stringify(pkg).includes('priceId=pri_01m9h8p0zkwwgrbcngdv7j6qap'));
  ok('pkg icon exists', fs.existsSync(path.join(root, pkg.icon || 'icon.png')));
  const apiKeyDesc = pkg.contributes.configuration.properties['issuetriage.apiKey'].description || '';
  ok('apiKey desc says local only', apiKeyDesc.toLowerCase().includes('local') && apiKeyDesc.toLowerCase().includes('never uploaded'));
} catch (e) { ok('pkg fields', false, e.message); }

(async () => {
  // Rule engine + gemini logic
  try {
    const t = require('../lib/triage');
    const issue = t.parseIssue('App crashes on login\n\nSteps to reproduce:\n1. Open app\n2. Sign in with Google\n\nError: unhandled exception in auth.ts\n@alice');
    ok('parseIssue title', issue.title === 'App crashes on login');
    ok('parseIssue body', issue.body.includes('Steps to reproduce'));
    const labels = t.suggestLabels(issue.title, issue.body);
    ok('suggestLabels crash+auth -> bug', labels.includes('bug'));
    const pri = t.suggestPriority(issue.title, issue.body);
    ok('suggestPriority high for crash', pri === 'P1' || pri === 'P2', pri);
    const repro = t.extractRepro(issue.body);
    ok('extractRepro steps', repro.length >= 1 && repro[0].toLowerCase().includes('open app'), JSON.stringify(repro));
    const env = t.extractEnvironment('Node v20.1 on Windows 11');
    ok('extractEnvironment', env.some((e) => e.startsWith('Node')) && env.some((e) => e.startsWith('Windows')));
    const mentions = t.extractMentions('@alice please look');
    ok('extractMentions', mentions.includes('@alice'));
    const dup = t.detectDuplicate('App crashes on login', ['Fix login crash', 'App crashes on login screen']);
    ok('detectDuplicate finds', dup.isDuplicate === true);
    const md = t.buildMarkdown({ title: 'App crashes on login', labels: ['bug'], priority: 'P1', reproSteps: ['Open app'] });
    ok('buildMarkdown report', md.includes('# Triage report') && md.includes('App crashes on login') && md.includes('P1') && md.includes('1. Open app'));
    const noDup = t.detectDuplicate('Totally different feature', ['Fix login crash']);
    ok('detectDuplicate none', noDup.isDuplicate === false);

    const g = require('../lib/gemini');
    const prompt = g.buildPrompt('T', 'concise');
    ok('buildPrompt tone', prompt.includes('Be very brief'));
    const parsed = g.parseJson('```json\n{"labels":["bug"],"priority":"P1","reply":"Hi"}\n```');
    ok('parseJson strips fences', parsed && parsed.labels[0] === 'bug' && parsed.priority === 'P1');
    const bare = g.parseJson('{"labels":["security"]}');
    ok('parseJson bare object', bare && bare.labels[0] === 'security');
    const bad = g.parseJson('not json at all');
    ok('parseJson null on garbage', bad === null);
    const ai = await g.triageWithAI('', 'gemini-2.5-flash', 'T', 'neutral');
    ok('triageWithAI no key -> error', ai.ok === false && /No API key/.test(ai.error));

    const l = require('../lib/license');
    ok('license default endpoint', l.DEFAULT_VERIFY_ENDPOINT.includes('snapmark-license'));
    ok('license readVerifyEndpoint default', l.readVerifyEndpoint(() => '') === l.DEFAULT_VERIFY_ENDPOINT);
    delete process.env.ISSUETRIAGE_LICENSE;
    ok('license mcpHasLicense false', l.mcpHasLicense() === false);
    process.env.ISSUETRIAGE_LICENSE = 'lic-123';
    ok('license mcpHasLicense true (env)', l.mcpHasLicense() === true);
    delete process.env.ISSUETRIAGE_LICENSE;
  } catch (e) { ok('triage/gemini/license logic', false, e.message); }

  // MCP tools describe the key requirement
  try {
    const src = fs.readFileSync(path.join(root, 'mcp/server.js'), 'utf8');
    ok('mcp triage tool says requires key', /Requires your own API key/.test(src));
    ok('mcp has pre_triage + triage tools', src.includes('pre_triage_issue') && src.includes('triage_issue'));
    ok('mcp read-only note', /never changes the issue/.test(src));
  } catch (e) { ok('mcp tools', false, e.message); }

  for (const f of ['extension.js', 'lib/triage.js', 'lib/gemini.js', 'lib/license.js', 'mcp/server.js']) {
    try {
      const src = fs.readFileSync(path.join(root, f), 'utf8').replace(/^#!.*\n/, '');
      new Function(src); // syntax parse only (extension/mcp need vscode + stdin at runtime)
      ok('parse ' + f, true);
    }
    catch (e) { ok('parse ' + f, false, e.message); }
  }

  // README JSON-LD
  try {
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    const blocks = readme.match(/```json\n([\s\S]*?)```/g) || [];
    let ld = null;
    for (const b of blocks) {
      try {
        const cand = JSON.parse(b.replace(/^```json\n/, '').replace(/```$/, ''));
        if (cand && cand['@type']) { ld = cand; break; }
      } catch (e) { /* not the JSON-LD block */ }
    }
    ok('README has JSON-LD block', !!ld, 'blocks=' + blocks.length);
    if (ld) {
      ok('JSON-LD valid', ld['@type'] === 'SoftwareApplication' && ld.name === 'IssueTriage', ld.name);
      ok('JSON-LD offer $9', ld.offers && ld.offers.price === '9');
    }
    ok('README double-layer wording', readme.includes('bring-your-own-key') && readme.includes('no proxy'));
  } catch (e) { ok('README JSON-LD', false, e.message); }

  // Required files
  for (const f of ['README.md', 'CHANGELOG.md', 'LICENSE.md', 'privacy-policy.html', 'terms.html', 'refund.html', '.vscodeignore', 'mcp/server.js']) {
    ok('file ' + f, fs.existsSync(path.join(root, f)));
  }

  console.log('\nRESULT: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
