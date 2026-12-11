# orca-glance — design

Date: 2026-12-12 · Status: draft for approval

## Intent

The user runs most coding agents (Claude, via Orca chat sessions) on an always-on Linux host ("simnode") and watches them from a Windows Orca desktop and the Orca Android app. They want to wear Even Realities G2 glasses and, at a glance:

1. see how the work they handed out is going — **working / done / waiting for me**;
2. see, summarised, **what needs their decision**;
3. **answer from the glasses** — approve/deny a tool permission, pick an option of a question.

Success: an agent asks something, the user sees it on the glasses, taps an answer, and the agent continues — without touching the phone or PC.

## Goals

- G2 plugin: status board of all agents on the host, "needs you" items first.
- Answer approvals (`blocked`) and option questions (`waiting`) with glasses gestures.
- Bridge service on the agent host that reads Orca state and forwards answers.
- Public, MIT repo that another Orca + G2 user can run with their own host.

## Non-goals (phase 1)

- Voice / free-text answers (phase 2: G2 mic → transcription → `agentSession.send`, with a confirm step).
- Starting, stopping or creating agents/worktrees from the glasses.
- Raw terminal sessions (only Orca chat sessions; terminals may be shown read-only later).
- Notifications while the plugin is closed: the G2 SDK has no background notifications. The Orca Android app's push notifications, mirrored to the glasses by the Even app's notification feature, cover "something needs you" alerts.
- Even Hub store listing (per-user bridge URL in the whitelist makes it a self-built, developer-mode install, as coin-glance is used today).
- LLM summarisation (phase 1 shows the agent's own question/approval text, trimmed).

## Anti-goals

- A wrong answer reaching an agent. Every answer is shown with its target and confirmed; stale prompts are refused (revision check).
- Anyone but the owner reaching the bridge: it holds Orca owner-scope access to every agent.
- Secrets or personal hosts in the public repo (tokens, tailnet names, IPs).

## Constraints and facts found

- **Orca topology here:** Orca's host daemon `orcad` runs on simnode (`127.0.0.1:6768` + a unix socket). The Windows desktop app reaches it over SSH; phones are "delegated" through the desktop. The bridge must run on the agent host, which is simnode — always on, and the only machine Claude can deploy to.
- **Local RPC:** `~/.orca/orca-runtime.json` (0600) lists `transports` (a unix socket and a ws endpoint) and an `authToken`. A local client writes one JSON line `{id, authToken, method, params}\n` to the unix socket and reads newline-delimited JSON replies (`{id, ok, result|error}`; skip keepalive frames). No e2ee on the local socket. The token changes when orcad restarts — re-read the file on every connect. (Orca source: `src/shared/remote-runtime/bootstrap/runtime-bootstrap.ts`, `src/cli/runtime/connection/transport.ts`.)
- **Status:** `worktree.ps` (what `orca worktree ps --json` calls) returns per worktree `agents[]` with `paneKey, state, agentType, prompt, conversationName, lastAssistantMessage, toolName, toolInput, interrupted, mainAgent`. `state ∈ working | blocked | waiting | done`: `blocked` = an open approval, `waiting` = an open question, `done` = turn finished. Session id = text between `structured-agent-session-` and the last `:` of `paneKey`.
- **Open prompt details:** `agentSession.history {sessionId, direction:'tail', limit}` → `{items, fence}`. Approval items: `{kind:'approval', title, toolName?, detail, options:[{id,label,intent?}], resolution:{state:'pending'|…}}`. Question items: `{kind:'question', question, options, questions?:[{id, question, multiSelect, options}]}`. Each item has `itemId, revision`.
- **Answers:** `agentSession.respondToApproval {envelope, itemId, expectedRevision, optionId}` and `agentSession.respondToQuestion {envelope, itemId, expectedRevision, optionId | answers}`. `envelope = {sessionId, clientOperationId: "<13-digit ms>-<32 hex>", expectedRuntimeFence: <fence from history>, payloadFingerprint}`, where the fingerprint is sha256 hex of key-sorted JSON `{method, sessionId, fields}` (fields = params without envelope, undefined dropped), with method `'agentSession.respondTo:approval'` / `'agentSession.respondTo:question'`. (Orca source: `src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation.ts`, `src/main/runtime/orchestration/workers/approvals/chat-worker-approval-prompt.ts`.)
- These RPCs are **internal and unversioned**. Verified against Orca source of 2026-12-11 and the installed orcad 0.1.0+288ccfe2aeba (app 1.4.258).
- **G2 plugin:** a web page (TypeScript + Vite) inside the Even app's WebView, `@evenrealities/even_hub_sdk`; text/list/greyscale image containers; gestures up, down, click, double-click, long-press. Network only to origins in `app.json` `permissions[].whitelist`. coin-glance (`~/git/coin-glance`) is the reference implementation, including simulator automation.
- **Network:** simnode, the Windows PC and the phone share a Tailscale tailnet. Tailscale Serve gives the bridge an `https://<host>.<tailnet>.ts.net` origin with a real certificate, reachable only inside the tailnet.

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | Bridge shells out to the `orca` CLI | Simple, stable; but the CLI has no command to answer a chat session | Rejected: can't answer |
| B | Bridge pairs as an Orca device, speaks the e2ee v2 protocol over ws | Real-time, official-ish path; several hundred lines of crypto, pairing changes Orca state | Rejected: no benefit on the same host |
| C | G2 plugin speaks Orca's protocol directly | No bridge; but plain `ws://` from an https WebView (mixed content), e2ee in the plugin, protocol drift | Rejected |
| **D** | **Bridge on simnode talks to orcad over the local unix socket** | ~150 lines, no pairing or crypto, same calls the Orca apps use; internal API may change | **Chosen** |

The user picked the direction (bridge on simnode, answer from glasses, taps first, voice later); D was the only path left after A–C were ruled out.

## Design

```
G2 glasses ⇄ Even app (phone) ── HTTPS over Tailscale ──▶ bridge (simnode) ── unix socket ──▶ orcad
            orca-glance plugin                         tailscale serve → 127.0.0.1:<port>
```

### Bridge (`bridge/`, Node + TypeScript, no framework)

- Listens on `127.0.0.1` only; exposed with `tailscale serve`.
- Auth: `Authorization: Bearer <token>` on every request; token generated on first run into a 0600 config file outside the repo (e.g. `~/.config/orca-glance/config.json`), printed once for the user to paste into the plugin's phone page. Constant-time compare. CORS allows only the plugin's origin(s).
- Never logs the Orca `authToken`, the bearer token, or full prompt bodies.
- Orca client: connect per request (or keep one connection and reconnect on error), re-read `orca-runtime.json` each connect, NDJSON, request timeout.
- API (JSON):
  - `GET /status` → `{ counts:{blocked,waiting,working,done}, items:[{id, state, title, workspace, summary, updatedAt}] }`, sorted blocked → waiting → working → done, then newest first. `id` = sessionId. `title` = conversationName or workspace name. `summary` = trimmed last assistant message / tool preview.
  - `GET /items/:id` → for blocked/waiting: the pending prompt `{kind, itemId, revision, text, options:[{id,label}]}`; else the last assistant message.
  - `POST /items/:id/answer {itemId, revision, optionId}` → calls `respondToApproval` or `respondToQuestion`; returns ok or a typed error (`stale`, `not_pending`, `orca_unavailable`).
- Poll orcad's `worktree.ps` on request (cache ~1 s); no push channel in phase 1.
- Runs as a user systemd service (simnode convention: deploy files in repo), restarts on failure and on boot.

### Plugin (`plugin/`, same stack as coin-glance)

- **Board** (start page): header line with counts `🔒2 ?1 ▶3 ✓4`; list of items, needs-you first, one line each (`icon workspace — summary`). Up/down moves, tap opens. Refresh every ~3 s while open; pause when idle like coin-glance.
- **Prompt page** (blocked/waiting): question or approval text (wrapped, scrollable), then the options as a list. Tap an option → **confirm page** ("aljal: Allow once? tap = send, double-tap = back") → send → result line, back to board. Multi-question / multi-select questions: phase 1 shows them read-only with "answer on phone".
- **Done/working page**: last assistant message, read-only.
- Double-tap = back / exit, long-press = refresh.
- **Phone page**: bridge URL + token fields (stored with `bridge.setLocalStorage`), connection test, last error.
- Glasses text is greyscale; respect coin-glance's display notes.

### What the board shows (builder-check calls, made by Claude)

- **Which agents:** Orca chat sessions' main agents only (`mainAgent` true / no `parentPaneKey`). Sub-agents, orchestration workers and terminal-pane agents are hidden in phase 1. `done` items older than 24 h drop off; the board shows at most ~20 rows, needs-you rows always first.
- **Done is its own state, not "needs you".** The user named three states (done / working / waiting). Unread `done` items (Orca's `unread`) sort above read ones and show a dot, so a finished task that may want a next instruction is still easy to spot.
- **Permanent grants stay on the phone.** The glasses offer only one-time options (`allow_once`, `reject_once` and question options). "Allow always" / "reject always" style options are listed as "on phone only" and cannot be sent from the glasses — a stray tap on a gesture-only device must not become a standing permission. The bridge enforces this too (it refuses `*_always` option ids), not only the plugin.

### Build-time configuration

- `BRIDGE_ORIGIN` (e.g. `https://YOUR-HOST.YOUR-TAILNET.ts.net`) is injected into `app.json`'s network whitelist at pack time; the repo ships a placeholder. README explains building your own `.ehpk` and installing via developer mode / QR.

## Testing and checks

- Bridge unit tests: fingerprint function against fixtures derived from Orca's source; history-item parser (approval, question, multi-question, unknown kinds tolerated); status sorting; auth (missing/wrong token → 401).
- Bridge contract smoke test, run by hand after every Orca update and in a local check script: start a throwaway Orca chat that asks a question, answer it through the bridge, assert the agent's state leaves `waiting`. This is the guard against Orca changing its internal API.
- Plugin: logic tests (vitest) for board ordering, text wrapping, gesture state machine; simulator screenshots via the evenhub-simulator automation port, as in coin-glance.
- Real-glasses check before calling phase 1 done.

## Done criteria (phase 1)

On the real G2: an Orca chat on simnode asks a permission and a single-choice question; both appear on the board within ~5 s; each is answered from the glasses via confirm; the agent continues; a wrong/missing token is refused; `npm run check` passes in both packages.

## Repo and process

- `~/git/orca-glance`, public on `younghwan91`, MIT. English README (general developer audience; Korean `README.ko.md` optional).
- Git flow per the user's public-repo rules: `develop` + `main`, rulesets "main via PR" / "develop via PR" with strict status checks; work PRs into `develop`.
- No secrets, hostnames or tailnet names committed; a check (test or CI grep) fails on `ts.net` hostnames other than the placeholder and on token-like strings.
- README states that the bridge uses Orca's internal, unversioned RPC and holds owner access to the Orca host.

## Left to the builder

- Exact HTTP server code, file layout inside `bridge/` and `plugin/`, monorepo tooling (npm workspaces is fine).
- Text truncation lengths and list paging on the glasses.
- Whether the bridge keeps one socket open or connects per request.
- Whether `app.json` whitelist accepts a wildcard like `https://*.ts.net` (if so, the build-time injection can be dropped — verify with the Even Hub CLI/docs).
