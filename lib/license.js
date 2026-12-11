'use strict';

/**
 * IssueTriage — Pro licensing (same pattern as the other LxStudio extensions).
 *
 * A license key is verified against the shared license Worker over POST /verify;
 * on success the key is stored in VS Code global state. No telemetry, no other
 * network call. The buyout link points to the shared Paddle checkout page with
 * the IssueTriage one-time priceId.
 *
 * The MCP server reads Pro access from the ISSUETRIAGE_LICENSE env var, or from
 * the license file the extension writes on activation (~/.issuetriage/license),
 * so a licensed user can use the AI triage tool from Copilot too.
 */

const os = require('os');
const fs = require('fs');
const path = require('path');

const DEFAULT_VERIFY_ENDPOINT = 'https://snapmark-license.463102527.workers.dev/verify';
const DEFAULT_BUYOUT_LINK = 'https://snapmark-t3-checkout.pages.dev/?priceId=pri_01m9h8p0zkwwgrbcngdv7j6qap';
const LICENSE_FILE = path.join(os.homedir(), '.issuetriage', 'license');

async function verifyLicense(endpoint, license) {
  const url = (endpoint || DEFAULT_VERIFY_ENDPOINT).trim();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ license })
    });
    if (!res.ok) return { ok: false, error: 'License service returned ' + res.status };
    const data = await res.json().catch(() => ({}));
    if (data.valid) return { ok: true, plan: data.plan, billing: data.billing };
    return { ok: false, error: data.error || 'Invalid license key.' };
  } catch (e) {
    return { ok: false, error: 'Could not reach license service: ' + String(e.message || e) };
  }
}

function readVerifyEndpoint(get) {
  const v = get ? get('verifyEndpoint', DEFAULT_VERIFY_ENDPOINT) : DEFAULT_VERIFY_ENDPOINT;
  return (v === undefined || v === null || v === '') ? DEFAULT_VERIFY_ENDPOINT : String(v).trim();
}

function readBuyoutLink(get) {
  const v = get ? get('buyoutLink', DEFAULT_BUYOUT_LINK) : DEFAULT_BUYOUT_LINK;
  return (v === undefined || v === null || v === '') ? DEFAULT_BUYOUT_LINK : String(v).trim();
}

function isPro(context) {
  return Boolean(context.globalState.get('issuetriage_pro', false));
}

function savePro(context, license) {
  const key = String(license || '').trim();
  try {
    fs.mkdirSync(path.dirname(LICENSE_FILE), { recursive: true });
    fs.writeFileSync(LICENSE_FILE, key, 'utf8');
  } catch (e) { /* non-fatal: MCP env var still works */ }
  return Promise.all([
    context.globalState.update('issuetriage_pro', true),
    context.globalState.update('issuetriage_license', key)
  ]);
}

/** Pro access check for the MCP server (env var, or the license file). */
function mcpHasLicense() {
  if (process.env.ISSUETRIAGE_LICENSE) return true;
  try { return fs.existsSync(LICENSE_FILE) && fs.readFileSync(LICENSE_FILE, 'utf8').trim().length > 0; } catch (e) { return false; }
}

module.exports = { verifyLicense, readVerifyEndpoint, readBuyoutLink, isPro, savePro, mcpHasLicense, DEFAULT_VERIFY_ENDPOINT, DEFAULT_BUYOUT_LINK, LICENSE_FILE };
