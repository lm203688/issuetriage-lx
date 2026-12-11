'use strict';

/**
 * IssueTriage — GitHub issue triage for VS Code (BYOK + MCP, read-only v1).
 *
 * Features (v1, free):
 *   - Pre-triage with a local rule engine: suggested labels, priority, repro
 *     steps, environment hints and @mentions — no key required
 *   - AI triage with your own API key (bring-your-own-key): label/priority/
 *     assignee/repro steps plus a reply draft. Sent directly from your machine
 *     to the provider you configure; there is no proxy and no relay
 *   - MCP server (pre_triage_issue, triage_issue) for Copilot and other MCP clients
 *   - Read-only by design: v1 never edits an issue. Suggestions open as a local
 *     Markdown document that you review and apply yourself
 *
 * Pro ($9 one-time): unlimited AI triage, three reply tones and duplicate
 * detection across your known issue titles. The license system is in place
 * (activatePro verifies a key); the buyout link is configured at release.
 */

const vscode = require('vscode');
const { parseIssue, suggestLabels, suggestPriority, extractRepro, extractEnvironment, extractMentions, detectDuplicate, buildMarkdown } = require('./lib/triage');
const { triageWithAI } = require('./lib/gemini');
const { verifyLicense, readVerifyEndpoint, readBuyoutLink, isPro, savePro } = require('./lib/license');

const AI_SOFT_LIMIT = 5;
const USAGE_KEY = 'issuetriage_ai_usage';

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('issuetriage.triage', async () => {
      const text = await readIssueText();
      if (text === null) return;
      const issue = parseIssue(text);
      if (!issue.title) {
        vscode.window.showInformationMessage('IssueTriage: nothing to triage. Paste an issue title on the first line.');
        return;
      }
      const triage = localTriage(issue);
      const cfg = readConfig();
      const merged = triage;
      if (cfg.apiKey && canUseAI(context)) {
        const ai = await triageWithAI(cfg.apiKey, cfg.model, text, cfg.tone);
        if (ai.ok) {
          if (ai.data.labels.length) merged.labels = ai.data.labels;
          merged.priority = ai.data.priority;
          if (ai.data.assignee) merged.assignee = ai.data.assignee;
          if (ai.data.reproSteps.length) merged.reproSteps = ai.data.reproSteps;
          if (ai.data.reply) merged.reply = ai.data.reply;
          recordAI(context);
          vscode.window.showInformationMessage('IssueTriage: AI triage done with your key (direct call, no proxy).');
        } else {
          vscode.window.showWarningMessage('IssueTriage: ' + ai.error);
        }
      } else if (cfg.apiKey) {
        vscode.window.showWarningMessage('IssueTriage: AI soft limit reached this month. Pro removes it.');
      }
      await openTriage(merged);
    }),
    vscode.commands.registerCommand('issuetriage.batchTriage', async () => {
      if (!isPro(context)) {
        vscode.window.showInformationMessage('IssueTriage: batch triage is a Pro feature. Run "IssueTriage: Upgrade to Pro" to unlock it.');
        return;
      }
      const text = await readIssueText(true);
      if (text === null) return;
      const parts = text.split(/\n---+\s*\n/).filter((p) => p.trim().length > 20);
      if (parts.length < 2) {
        vscode.window.showInformationMessage('IssueTriage: paste several issues separated by a line of "---".');
        return;
      }
      const cfg = readConfig();
      const out = [];
      for (const p of parts) {
        const issue = parseIssue(p);
        const t = localTriage(issue);
        if (cfg.apiKey && canUseAI(context)) {
          const ai = await triageWithAI(cfg.apiKey, cfg.model, p, cfg.tone);
          if (ai.ok) {
            if (ai.data.labels.length) t.labels = ai.data.labels;
            t.priority = ai.data.priority;
            if (ai.data.assignee) t.assignee = ai.data.assignee;
            if (ai.data.reply) t.reply = ai.data.reply;
            recordAI(context);
          }
        }
        out.push(buildMarkdown(t));
      }
      const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: out.join('\n\n---\n\n') });
      await vscode.window.showTextDocument(doc, { preview: false });
      vscode.window.showInformationMessage('IssueTriage: batch triaged ' + parts.length + ' issues.');
    }),
    vscode.commands.registerCommand('issuetriage.upgradeToPro', async () => {
      const link = readBuyoutLink((k, d) => vscode.workspace.getConfiguration('issuetriage').get(k, d));
      vscode.env.openExternal(vscode.Uri.parse(link));
      vscode.window.showInformationMessage('IssueTriage Pro is a one-time purchase. After checkout, run "IssueTriage: Activate Pro" and paste your license key.');
    }),
    vscode.commands.registerCommand('issuetriage.activatePro', async () => {
      if (isPro(context)) {
        vscode.window.showInformationMessage('IssueTriage Pro is already active.');
        return;
      }
      const key = await vscode.window.showInputBox({
        prompt: 'Paste your IssueTriage Pro license key',
        ignoreFocusOut: true
      });
      if (!key) return;
      const endpoint = readVerifyEndpoint((k, d) => vscode.workspace.getConfiguration('issuetriage').get(k, d));
      const res = await verifyLicense(endpoint, key);
      if (res.ok) {
        await savePro(context, key);
        vscode.window.showInformationMessage('IssueTriage Pro activated. Unlimited AI triage, three reply tones and duplicate detection unlocked.');
      } else {
        vscode.window.showErrorMessage('IssueTriage: ' + res.error);
      }
    })
  );
}

function readConfig() {
  const c = vscode.workspace.getConfiguration('issuetriage');
  return {
    verifyEndpoint: c.get('verifyEndpoint', ''),
    apiKey: c.get('apiKey', ''),
    model: c.get('model', 'gemini-2.5-flash'),
    tone: c.get('tone', 'neutral')
  };
}

/** Prompt for issue text; falls back to the active editor content. */
async function readIssueText(batch) {
  const active = vscode.window.activeTextEditor;
  if (active && /markdown|plaintext|text/.test(active.document.languageId)) {
    const text = active.document.getText();
    if (String(text || '').trim().length > 20) return text;
  }
  return vscode.window.showInputBox({
    prompt: batch
      ? 'Paste one or more issues (separate them with a line of "---")'
      : 'Paste the issue title and body',
    placeHolder: 'Title on the first line, then the body and any comments…',
    value: '',
    ignoreFocusOut: true
  });
}

/** Local (AI-free) pre-triage: labels, priority, repro, environment, mentions. */
function localTriage(issue) {
  return {
    title: issue.title,
    labels: suggestLabels(issue.title, issue.body),
    priority: suggestPriority(issue.title, issue.body),
    assignee: '',
    reproSteps: extractRepro(issue.body),
    environment: extractEnvironment(issue.body),
    mentions: extractMentions(issue.body),
    duplicate: detectDuplicate(issue.title, []),
    reply: ''
  };
}

function canUseAI(context) {
  if (isPro(context)) return true;
  return usage(context) < AI_SOFT_LIMIT;
}

function usage(context) {
  const u = context.globalState.get(USAGE_KEY, { month: '', n: 0 });
  const now = new Date();
  const m = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  return u && u.month === m ? u.n : 0;
}

function recordAI(context) {
  const now = new Date();
  const m = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const u = context.globalState.get(USAGE_KEY, { month: '', n: 0 });
  const n = (u && u.month === m ? u.n : 0) + 1;
  return context.globalState.update(USAGE_KEY, { month: m, n });
}

async function openTriage(merged) {
  const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: buildMarkdown(merged) });
  await vscode.window.showTextDocument(doc, { preview: false });
  vscode.window.showInformationMessage(
    'IssueTriage: ' + (merged.labels.length ? merged.labels.join(', ') : 'no labels') + ' / ' + merged.priority +
    '. Read-only — nothing was changed on GitHub.'
  );
}

function deactivate() {}

module.exports = { activate, deactivate, AI_SOFT_LIMIT };
