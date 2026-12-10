'use strict';

/**
 * IssueTriage — local rule engine for GitHub issue triage.
 *
 * Deterministic, AI-free heuristics: label suggestions from keywords, a priority
 * heuristic, repro-step extraction, environment extraction, @mention detection,
 * and duplicate detection against known titles. Pure functions, fully testable.
 */

const LABEL_MAP = [
  { re: /(crash|segfault|panic|unhandled exception|stack overflow|out of memory)/i, label: 'bug' },
  { re: /(security|vulnerab|cve-|auth bypass|unauthorized|token leak|injection|csrf|xss)/i, label: 'security' },
  { re: /(feature request|enhancement|would be nice|please add|proposal)/i, label: 'enhancement' },
  { re: /(regression|no longer works|used to work|broke|breaking change)/i, label: 'regression' },
  { re: /(slow|performance|lag|latency|takes forever)/i, label: 'performance' },
  { re: /(documentation|readme|typo|grammar|spelling)/i, label: 'documentation' },
  { re: /(how do i|question|help please|can someone explain)/i, label: 'question' },
  { re: /(duplicate|dup of|same as #|already reported)/i, label: 'duplicate' },
  { re: /\bios\b|\biphone\b|\bipad\b/, label: 'ios' },
  { re: /\bandroid\b/, label: 'android' },
  { re: /\bwindows\b/, label: 'windows' },
  { re: /\blinux\b/, label: 'linux' },
  { re: /\bmacos\b|\bmac os\b/, label: 'macos' }
];

/** Split pasted issue text into { title, body, comments }. First non-empty line is the title. */
function parseIssue(text) {
  const lines = String(text || '').split(/\r?\n/);
  const title = (lines.find((l) => l.trim()) || '').trim();
  const body = lines.slice(lines.indexOf(lines.find((l) => l.trim())) + 1).join('\n').trim();
  return { title, body, comments: [] };
}

/** Suggest GitHub labels from title + body. Returns up to 4 unique labels. */
function suggestLabels(title, body) {
  const text = String(title || '') + '\n' + String(body || '');
  const out = [];
  for (const m of LABEL_MAP) {
    if (m.re.test(text) && !out.includes(m.label)) out.push(m.label);
    if (out.length >= 4) break;
  }
  return out;
}

/** Priority heuristic P1..P4. Higher score = more urgent. */
function suggestPriority(title, body) {
  const text = String(title || '') + '\n' + String(body || '');
  let score = 0;
  if (/(crash|segfault|panic|stack overflow|out of memory)/i.test(text)) score += 4;
  if (/(security|vulnerab|cve-|unauthorized|token leak|injection)/i.test(text)) score += 3;
  if (/(regression|no longer works|data loss|corrupt|broken)/i.test(text)) score += 2;
  if (/(steps to reproduce|reproduce|repro)/i.test(text)) score += 2;
  if (/(stack trace|at [a-z].*\(|error:|exception:)/i.test(text)) score += 1;
  if (/(documentation|readme|typo|question)/i.test(text)) score -= 1;
  if (score >= 6) return 'P1';
  if (score >= 4) return 'P2';
  if (score >= 2) return 'P3';
  return 'P4';
}

/** Extract numbered/labelled repro steps from the body. */
function extractRepro(body) {
  const text = String(body || '');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let inRepro = false;
  for (const l of lines) {
    if (/^(steps to reproduce|reproduce|how to reproduce|reproduction steps)/i.test(l)) { inRepro = true; continue; }
    if (inRepro && /^(expected|actual|environment|version)/i.test(l)) { inRepro = false; }
    if (inRepro && /^\s*(\d+[.)]|[-*])\s+/.test(l)) out.push(l.replace(/^\s*(\d+[.)]|[-*])\s+/, ''));
  }
  if (!out.length) {
    // fall back to any numbered list near "reproduce"
    const idx = lines.findIndex((l) => /reproduce/i.test(l));
    if (idx >= 0) {
      for (const l of lines.slice(idx + 1)) {
        if (/^\s*\d+[.)]\s+/.test(l)) out.push(l.replace(/^\s*\d+[.)]\s+/, ''));
        if (out.length >= 4) break;
      }
    }
  }
  return out.slice(0, 6);
}

/** Extract environment hints (OS / runtime versions). */
function extractEnvironment(body) {
  const text = String(body || '');
  const out = [];
  const pats = [
    { re: /(windows\s*(1[0-9]|server|7|8)?|windows 11|windows 10)/i, v: (m) => 'Windows ' + (m[1] || '') },
    { re: /(macos\s*(1[0-9]|[0-9])?|mac os x)/i, v: (m) => 'macOS ' + (m[1] || '') },
    { re: /(ubuntu\s*[0-9.]+|debian\s*[0-9]+|fedora\s*[0-9]+|centos)/i, v: (m) => m[0] },
    { re: /node(\.?js)?\s*v?([0-9]+(?:\.[0-9]+)*)/i, v: (m) => 'Node ' + (m[2] || '') },
    { re: /python\s*([0-9]+\.[0-9]+)/i, v: (m) => 'Python ' + m[1] },
    { re: /chrome\s*([0-9]+)/i, v: (m) => 'Chrome ' + m[1] },
    { re: /vscode\s*([0-9]+\.[0-9]+)/i, v: (m) => 'VS Code ' + m[1] }
  ];
  for (const p of pats) {
    const m = text.match(p.re);
    if (m && !out.includes(p.v(m))) out.push(p.v(m));
  }
  return out.slice(0, 4);
}

/** Extract @mentions from the body (useful assignee suggestions). */
function extractMentions(body) {
  const text = String(body || '');
  const out = [];
  const re = /@([a-zA-Z0-9_-]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const h = m[1].toLowerCase();
    if (!['todo', 'deprecated', 'mention'].includes(h) && !out.includes('@' + h)) out.push('@' + h);
    if (out.length >= 4) break;
  }
  return out;
}

/** Duplicate detection: token overlap against known issue titles. */
function normalizeTitle(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
}
function detectDuplicate(title, knownTitles) {
  const words = normalizeTitle(title);
  if (!words.length) return { isDuplicate: false };
  let best = null;
  for (const t of knownTitles || []) {
    const tw = normalizeTitle(t);
    if (!tw.length) continue;
    const overlap = words.filter((w) => tw.includes(w)).length;
    const score = overlap / Math.max(1, Math.min(words.length, tw.length));
    if (score >= 0.6 && (!best || score > best.score)) best = { title: t, score };
  }
  return best ? { isDuplicate: true, with: best.title, score: Math.round(best.score * 100) / 100 } : { isDuplicate: false };
}

/** Render a triage report as Markdown. triage = { title, labels, priority, assignee, reproSteps, environment, mentions, reply, duplicate }. */
function buildMarkdown(triage) {
  const t = triage || {};
  const lines = ['# Triage report', '', '**Issue:** ' + (t.title || '(untitled)'), ''];
  lines.push('## Suggested labels', '', (t.labels && t.labels.length ? t.labels.map((l) => '- `' + l + '`').join('\n') : '- _(none)_'), '');
  lines.push('## Priority', '', t.priority || 'P3', '');
  if (t.assignee) lines.push('## Suggested assignee', '', '- ' + t.assignee, '');
  if (t.reproSteps && t.reproSteps.length) lines.push('## Repro steps', '', t.reproSteps.map((s, i) => (i + 1) + '. ' + s).join('\n'), '');
  if (t.environment && t.environment.length) lines.push('## Environment', '', t.environment.map((e) => '- ' + e).join('\n'), '');
  if (t.mentions && t.mentions.length) lines.push('## @mentions', '', t.mentions.map((m) => '- ' + m).join('\n'), '');
  if (t.duplicate && t.duplicate.isDuplicate) lines.push('## Duplicate?', '', '- Likely duplicate of **' + t.duplicate.with + '**', '');
  if (t.reply) lines.push('## Reply draft', '', '> ' + String(t.reply).replace(/\n/g, '\n> '), '');
  return lines.join('\n') + '\n';
}

module.exports = { parseIssue, suggestLabels, suggestPriority, extractRepro, extractEnvironment, extractMentions, detectDuplicate, normalizeTitle, buildMarkdown, LABEL_MAP };
