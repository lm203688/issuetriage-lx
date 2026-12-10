#!/usr/bin/env node
/**
 * IssueTriage — MCP server `issue-triage`.
 *
 * A dependency-free JSON-RPC 2.0 server over stdio that exposes GitHub issue
 * triage to platform AI clients (Copilot, Claude Code, any MCP client). v1 is
 * read-only: the server only produces a triage report; it never edits an issue.
 *
 * Tools:
 *   - pre_triage_issue : local, AI-free rule engine (labels, priority, repro
 *                        steps, environment, mentions). No API key required.
 *   - triage_issue     : BYOK AI triage (labels, priority, assignee, repro
 *                        steps, reply draft). Requires your own API key.
 *
 * Example MCP config:
 *   { "mcpServers": { "issue-triage": {
 *       "command": "node", "args": ["C:/path/to/issuetriage/mcp/server.js"] } } }
 */

'use strict';

const { parseIssue, suggestLabels, suggestPriority, extractRepro, extractEnvironment, extractMentions, detectDuplicate, buildMarkdown } = require('../lib/triage');
const { triageWithAI, DEFAULT_MODEL } = require('../lib/gemini');
const { mcpHasLicense } = require('../lib/license');

const SERVER_INFO = { name: 'issue-triage', version: '1.0.0' };
const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'pre_triage_issue',
    description: 'Local, AI-free GitHub issue pre-triage: suggested labels, priority, repro steps, environment hints and @mentions. No API key required. Read-only: it never changes the issue.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Issue title on the first line, then body and comments.' },
        knownTitles: { type: 'array', items: { type: 'string' }, description: 'Optional list of existing issue titles, for duplicate detection.' }
      },
      required: ['text']
    }
  },
  {
    name: 'triage_issue',
    description: 'AI GitHub issue triage: labels, priority, suggested assignee, repro steps and a reply draft. Requires your own API key (set GEMINI_API_KEY or ISSUETRIAGE_API_KEY). The key is used only for the direct call to the provider you configure; there is no proxy or relay. Requires IssueTriage Pro.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Issue title on the first line, then body and comments.' },
        tone: { type: 'string', enum: ['neutral', 'empathetic', 'concise'], description: 'Reply-draft tone. Defaults to neutral.' },
        model: { type: 'string', description: 'Gemini model id. Defaults to ' + DEFAULT_MODEL + '.' }
      },
      required: ['text']
    }
  }
];

function readStream(stream, onLine) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onLine(line);
    }
  });
}

function errText(msg) {
  return { content: [{ type: 'text', text: msg }], isError: true };
}

function localTriage(text, knownTitles) {
  const issue = parseIssue(text);
  return {
    title: issue.title,
    labels: suggestLabels(issue.title, issue.body),
    priority: suggestPriority(issue.title, issue.body),
    assignee: '',
    reproSteps: extractRepro(issue.body),
    environment: extractEnvironment(issue.body),
    mentions: extractMentions(issue.body),
    duplicate: detectDuplicate(issue.title, knownTitles),
    reply: ''
  };
}

async function callTool(name, args) {
  args = args || {};
  if (name === 'pre_triage_issue') {
    const text = String(args.text || '').trim();
    if (!text) return errText('Error: text is required (issue title on the first line, then body and comments).');
    return { content: [{ type: 'text', text: buildMarkdown(localTriage(text, args.knownTitles)) }] };
  }
  if (name === 'triage_issue') {
    if (!mcpHasLicense()) {
      return errText('Error: requires IssueTriage Pro. Activate Pro in the extension, or set the ISSUETRIAGE_LICENSE env var for MCP clients.');
    }
    const apiKey = process.env.ISSUETRIAGE_API_KEY || process.env.GEMINI_API_KEY || '';
    if (!apiKey) return errText('Error: requires your own API key. Set the GEMINI_API_KEY (or ISSUETRIAGE_API_KEY) env var for this MCP server.');
    const text = String(args.text || '').trim();
    if (!text) return errText('Error: text is required (issue title on the first line, then body and comments).');
    const ai = await triageWithAI(apiKey, args.model, text, args.tone || 'neutral');
    if (!ai.ok) return errText('Error: ' + ai.error);
    const issue = parseIssue(text);
    const merged = {
      title: issue.title,
      labels: ai.data.labels.length ? ai.data.labels : suggestLabels(issue.title, issue.body),
      priority: ai.data.priority,
      assignee: ai.data.assignee,
      reproSteps: ai.data.reproSteps.length ? ai.data.reproSteps : extractRepro(issue.body),
      environment: extractEnvironment(issue.body),
      mentions: extractMentions(issue.body),
      duplicate: detectDuplicate(issue.title, []),
      reply: ai.data.reply
    };
    return { content: [{ type: 'text', text: buildMarkdown(merged) }] };
  }
  return errText('Unknown tool: ' + name);
}

function handleRequest(msg) {
  const { id, method, params } = msg || {};
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO } };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }
  if (method === 'tools/call') {
    const name = params && params.name;
    const args = params && params.arguments;
    return callTool(name, args).then((res) => ({ jsonrpc: '2.0', id, result: res }))
      .catch((e) => ({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } }));
  }
  if (method === 'notifications/initialized') return null;
  if (method) return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } };
  return null;
}

/** Testable handler: returns a response object or a Promise. */
function createHandler(msg) {
  return handleRequest(msg);
}

module.exports = { createHandler, TOOLS, SERVER_INFO };

if (require.main === module) {
  readStream(process.stdin, (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch (e) { return; }
    const res = handleRequest(msg);
    if (res && typeof res.then === 'function') {
      res.then((r) => { if (r) process.stdout.write(JSON.stringify(r) + '\n'); });
    } else if (res) {
      process.stdout.write(JSON.stringify(res) + '\n');
    }
  });
  process.stdin.on('end', () => process.exit(0));
}
