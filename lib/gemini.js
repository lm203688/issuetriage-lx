'use strict';

/**
 * IssueTriage — BYOK Gemini triage (direct call, no proxy).
 *
 * The extension sends only the issue text you paste to the Gemini provider you
 * configure with your own API key. We are not in the middle: there is no proxy,
 * no relay, and no server between your machine and Google. Your key is read from
 * settings and sent only in the Authorization/key header of this request.
 */

const DEFAULT_MODEL = 'gemini-2.5-flash';

/** Build the triage prompt for a given tone. */
function buildPrompt(issueText, tone) {
  const toneLine = tone === 'empathetic'
    ? 'Be warm and thank the reporter for the detail; keep it short.'
    : tone === 'concise'
      ? 'Be very brief; one or two sentences, no filler.'
      : 'Be neutral, factual and specific.';
  return [
    'You are a GitHub issue triage assistant for an open-source maintainer.',
    'Given an issue (title and body, with comments if present), return a triage suggestion as JSON only:',
    '{"labels":["bug"],"priority":"P3","assignee":"","reproSteps":["..."],"reply":"..."}',
    'Rules: labels must be from bug/security/enhancement/regression/performance/documentation/question/duplicate/ios/android/windows/linux/macos.',
    'priority must be one of P1/P2/P3/P4. assignee is "@user" if the body mentions one, else "".',
    'reproSteps is the numbered steps to reproduce, or [] if unclear. reply is a short reply draft. ' + toneLine,
    'JSON only, no markdown fences.',
    '',
    '--- ISSUE ---',
    String(issueText || '')
  ].join('\n');
}

/** Call Gemini generateContent directly from the machine. Returns { ok, text } or { ok:false, error }. */
async function callGemini(apiKey, model, prompt) {
  if (!apiKey) return { ok: false, error: 'No API key configured. Set the "issuetriage.apiKey" setting (or GEMINI_API_KEY env for MCP).' };
  const mdl = String(model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(mdl) + ':generateContent';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: 'Gemini returned ' + res.status + (body ? ': ' + body.slice(0, 160) : '') };
    }
    const data = await res.json().catch(() => ({}));
    const text = ((data.candidates || [])[0] || {}).content && data.candidates[0].content.parts && data.candidates[0].content.parts[0].text;
    if (!text) return { ok: false, error: 'Gemini returned no text.' };
    return { ok: true, text: String(text) };
  } catch (e) {
    return { ok: false, error: 'Could not reach Gemini: ' + String(e.message || e) };
  }
}

/** Extract the first JSON object from a model reply. */
function parseJson(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch (e) {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch (e) {}
  }
  return null;
}

/** AI triage: returns { ok, data } with normalized labels/priority/assignee/reproSteps/reply. */
async function triageWithAI(apiKey, model, issueText, tone) {
  const prompt = buildPrompt(issueText, tone);
  const r = await callGemini(apiKey, model, prompt);
  if (!r.ok) return r;
  const data = parseJson(r.text);
  if (!data) return { ok: false, error: 'Could not parse the AI triage result.' };
  const labels = Array.isArray(data.labels) ? data.labels.map((l) => String(l).toLowerCase()).filter(Boolean).slice(0, 6) : [];
  const reproSteps = Array.isArray(data.reproSteps) ? data.reproSteps.map((s) => String(s)).filter(Boolean).slice(0, 6) : [];
  const priority = ['P1', 'P2', 'P3', 'P4'].includes(String(data.priority).toUpperCase()) ? String(data.priority).toUpperCase() : 'P3';
  return {
    ok: true,
    data: {
      labels,
      priority,
      assignee: String(data.assignee || '').trim(),
      reproSteps,
      reply: String(data.reply || '').trim(),
      tone: String(tone || 'neutral').trim()
    }
  };
}

module.exports = { DEFAULT_MODEL, buildPrompt, callGemini, parseJson, triageWithAI };
