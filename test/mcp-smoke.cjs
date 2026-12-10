'use strict';
/* IssueTriage MCP smoke: drive createHandler() in-process (no child spawn).
   Covers initialize / tools/list / tools/call (pre_triage_issue, triage_issue). */
const path = require('path');
const root = path.resolve(__dirname, '..');
const { createHandler, TOOLS } = require(path.join(root, 'mcp/server.js'));
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (x ? ' :: ' + x : '')); } }

const issue = 'App crashes on login\n\nSteps to reproduce:\n1. Open app\n2. Sign in with Google\n\nError: unhandled exception in auth.ts\n\nNode v20.1 on Windows 11\n\nPlease look @alice';

(async () => {
  const init = createHandler({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  ok('initialize ok', init && init.result && init.result.serverInfo && init.result.serverInfo.name === 'issue-triage', JSON.stringify(init).slice(0, 120));
  ok('initialize capabilities tools', init.result.capabilities && init.result.capabilities.tools);

  ok('tools/list 2 tools', TOOLS.length === 2, 'n=' + TOOLS.length);
  const names = TOOLS.map((t) => t.name);
  ok('tool names', names.includes('pre_triage_issue') && names.includes('triage_issue'), names.join(','));
  const triageTool = TOOLS.find((t) => t.name === 'triage_issue');
  ok('triage_issue says requires key', /Requires your own API key/.test(triageTool.description));
  ok('pre_triage_issue says no key required', /No API key required/.test(TOOLS.find((t) => t.name === 'pre_triage_issue').description));
  ok('triage_issue has schema', triageTool.inputSchema && triageTool.inputSchema.required.includes('text'));

  delete process.env.ISSUETRIAGE_LICENSE;
  const pre = await createHandler({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pre_triage_issue', arguments: { text: issue, knownTitles: ['Fix login crash', 'App crashes on login screen'] } } });
  const preText = pre && pre.result && pre.result.content && pre.result.content[0].text;
  ok('pre_triage returns report', !!preText && preText.includes('# Triage report') && preText.includes('App crashes on login'), preText ? preText.slice(0, 80) : 'no text');
  ok('pre_triage labels', preText.includes('## Suggested labels') && preText.includes('`bug`'), preText);
  ok('pre_triage priority P1/P2', /P1|P2/.test(preText));
  ok('pre_triage repro steps', preText.includes('1. Open app'));
  ok('pre_triage environment', preText.includes('Node 20.1') && preText.includes('Windows 11'), preText);
  ok('pre_triage mentions', preText.includes('@alice'));
  ok('pre_triage duplicate', preText.includes('Likely duplicate of'));
  ok('pre_triage not error', pre && pre.result && pre.result.isError !== true);

  const aiNoKey = await createHandler({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'triage_issue', arguments: { text: issue } } });
  const aiText = aiNoKey && aiNoKey.result && aiNoKey.result.content && aiNoKey.result.content[0].text;
  ok('triage_issue without pro -> error', aiNoKey && aiNoKey.result.isError === true && /IssueTriage Pro/.test(aiText), aiText);

  const unknown = await createHandler({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  ok('unknown tool -> error', unknown && unknown.result.isError === true);

  const empty = await createHandler({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'pre_triage_issue', arguments: { text: '' } } });
  ok('empty text -> error', empty && empty.result.isError === true);

  const noMethod = createHandler({ jsonrpc: '2.0', id: 7, method: 'bogus' });
  ok('unknown method -> error', noMethod && noMethod.error && noMethod.error.code === -32601);

  console.log('\nMCP SMOKE: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
