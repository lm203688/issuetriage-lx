# IssueTriage — GitHub Issue Triage

Triage GitHub issues without leaving VS Code: a local rule engine suggests labels, priority, repro steps, environment hints and @mentions, and an optional AI pass with your own API key adds a priority, assignee and reply draft. Read-only by design — it opens a Markdown report you review and apply yourself; it never edits an issue.

---

## Features

### Free
- **Local pre-triage** — paste the issue (or use the active editor) and get suggested labels, a P1–P4 priority, repro steps, environment hints and @mentions; no key required
- **AI triage (soft limit)** — with your own Gemini key, add a priority, assignee and reply draft; direct call to the provider you configure (no proxy). Free includes up to ~5 AI triages per month (soft limit)
- **MCP server** — `pre_triage_issue` (no key) and `triage_issue` (BYOK, *requires your own API key*) callable from Copilot / any MCP client
- **Read-only** — nothing is ever changed on GitHub; suggestions open as a local Markdown document

### Pro ($9 one-time) [Phase 2 - Upcoming]
> Phase 1 (current release) is free. The license system is in place; Pro features below ship in a future update.

- Unlimited AI triage [Phase 2 - Upcoming]
- Three reply-draft tones (neutral / empathetic / concise) [Phase 2 - Upcoming]
- Batch triage of many issues at once [Phase 2 - Upcoming]
- Duplicate detection against your known issue titles [Phase 2 - Upcoming]

---

## Getting Started

1. Copy an issue (title, body, comments) into a Markdown or text file, or paste it
2. `Ctrl+Shift+P` → **IssueTriage: Triage Issue** (or right-click in the editor)
3. A Markdown report opens with labels, priority, repro steps and (if you set a key) a reply draft — review and apply it to GitHub yourself

---

## Bring your own key

AI triage uses a **bring-your-own-key** model. Set `issuetriage.apiKey` (your Gemini API key) in settings, or `GEMINI_API_KEY` for the MCP server. The extension sends only the issue text you paste, directly from your machine to the provider you configure. There is **no proxy and no relay** — we are not in the middle, we do not store your key, and your key is held only for the request.

---

## MCP server (Copilot / AI clients)

Add to your MCP configuration (VS Code: `.vscode/mcp.json` or user settings):

```json
{
  "mcpServers": {
    "issue-triage": {
      "command": "node",
      "args": ["C:/path/to/issuetriage/mcp/server.js"]
    }
  }
}
```

Two tools:

- **`pre_triage_issue`** — local rule engine (labels, priority, repro, environment, mentions). No API key required. `text` on the first line is the title; optional `knownTitles` enables duplicate detection.
- **`triage_issue`** — AI triage. **Requires your own API key** (`GEMINI_API_KEY` or `ISSUETRIAGE_API_KEY` env var) and IssueTriage Pro (`ISSUETRIAGE_LICENSE` env var, or the license file the extension writes when you activate Pro). Read-only: it only returns a report.

---

## Activation

Pro is a Phase 2 feature — this release is free. The license system is in place: use **IssueTriage: Activate Pro License** to verify a key against our license Worker when Pro ships. The only network call in the whole extension is that license `/verify` request, plus your own BYOK AI calls to the provider you configure.

---

## Configuration

| Setting | Default | Description |
|---|---|---|
| `issuetriage.verifyEndpoint` | `https://snapmark-license.463102527.workers.dev/verify` | License service URL |
| `issuetriage.apiKey` | *(empty)* | Your Gemini API key — stored only in local settings, sent only to the provider you configure |
| `issuetriage.model` | `gemini-2.5-flash` | Gemini model id for AI triage |
| `issuetriage.tone` | `neutral` | Reply-draft tone (Pro unlocks all three) |

---

## Privacy

- The local rule engine runs entirely on your machine — no network
- AI triage sends only the issue text you paste, directly to the provider you configure with your own key (no proxy, no relay)
- **Zero telemetry, no analytics** — and your code stays on your machine; only the issue text you paste goes to the provider you configure
- Only other network call: HTTPS POST to the license Worker when activating Pro (body = `{license: "..."}`)
- The extension never writes to GitHub — v1 is read-only

---

## Structured data

```json
{
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "name": "IssueTriage",
  "description": "Triage GitHub issues locally with your own API key: suggested labels, priority, repro steps and a reply draft. Read-only, MCP-callable, no proxy.",
  "applicationCategory": "DeveloperTools",
  "operatingSystem": "Windows, macOS, Linux",
  "offers": { "@type": "Offer", "price": "9", "priceCurrency": "USD", "availability": "https://schema.org/InStock" },
  "featureList": ["Local issue pre-triage", "BYOK AI triage", "Reply draft", "MCP server for Copilot", "Read-only, local-first"]
}
```

## Verified facts

- **Storage**: local rule engine on your machine; AI key in local settings (never uploaded)
- **Format**: Markdown triage report you review and apply yourself
- **Price**: $9 one-time (Pro); Free tier is unlimited for local pre-triage
- **AI integration**: bring-your-own-key (direct to the provider you configure) + MCP server for Copilot and other MCP clients
- **Privacy**: No servers, no accounts, no telemetry — the only network calls are your own BYOK AI and the Pro license verify

## Comparison

| IssueTriage | Alternatives |
|---|---|
| $9 once | Copilot subscription / manual label click |
| BYOK + local rule engine | Cloud-only AI |
| MCP-callable, read-only | Often write-first |

## FAQ

**Q: Does it change anything on GitHub?**
A: No. v1 is read-only: it opens a Markdown triage report that you review and apply yourself.

**Q: Where does my issue text go?**
A: Only to the provider you configure, when you enable AI triage with your own key. The local rule engine stays on your machine. We are not in the middle.

**Q: Is there a free version?**
A: Yes — local pre-triage is free and unlimited; AI triage is soft-limited (~5/month). Pro (unlimited AI, three tones, batch, duplicate detection) is a Phase 2 feature.

**Q: What does Pro cost?**
A: $9 one-time, no subscription.

## Differentiator

One-time price + read-only local issue triage + your own AI key (no proxy) + MCP-callable for Copilot.

---

## License

MIT.
