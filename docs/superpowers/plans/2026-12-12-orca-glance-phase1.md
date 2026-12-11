# orca-glance Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** G2 glasses status board for Orca chat agents on simnode, with one-time approvals and single-choice question answers sent from the glasses.

**Architecture:** `bridge/` is a Node HTTP service on the agent host that talks to orcad over its local unix socket (NDJSON + owner `authToken`) and exposes a bearer-token JSON API behind `tailscale serve`. `plugin/` is an Even Hub web plugin (coin-glance stack) that polls the bridge and renders board / prompt / confirm pages.

**Tech Stack:** Node 22, TypeScript 5.9, vitest 2, Vite 5, `@evenrealities/even_hub_sdk` ^0.0.16, `@evenrealities/evenhub-cli` ^0.3.1, `@evenrealities/evenhub-simulator` ^0.9.5. No runtime deps in `bridge/`.

**Spec:** `docs/superpowers/specs/2026-12-12-orca-glance-design.md`

## Global Constraints

- Bridge binds `127.0.0.1` only; default port `8765`; config at `~/.config/orca-glance/config.json`, mode 0600, `{ "token": "<64 hex>", "port": 8765, "allowedOrigins": [] }`.
- Never log Orca `authToken`, bearer token, or prompt bodies.
- Re-read `~/.orca/orca-runtime.json` (override `ORCA_USER_DATA_PATH`) on every orcad connect.
- Glasses may send only non-permanent options: an approval option whose id ends in `_always` is refused by the bridge (`403 permanent_option`) and shown as "on phone only" by the plugin.
- Board: main chat agents only, `done` older than 24 h dropped, max 20 rows; order blocked → waiting → working → done(unread) → done(read), newest first within a group.
- Glasses screen 576×288, greyscale; dim greys `#121212`/`#2a2a2a` (coin-glance notes).
- No tailnet hostnames, IPs or tokens committed; placeholder origin is `https://YOUR-HOST.YOUR-TAILNET.ts.net`.
- Commit messages English Conventional Commits with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Public repo git flow: work PRs → `develop` (squash), release → `main`.

## Review Focus

1. orcad restarted (token/socket changed) while the bridge runs → next request reconnects with the new token, no bridge restart. (Task 2 test `reconnects after runtime file changes`.)
2. Prompt answered on the PC between the glasses opening it and tapping confirm → bridge returns `409 stale`, plugin shows "already answered" and returns to the board. (Task 4 test `answer with old revision → 409 stale`; Task 6 test `stale answer returns to board`.)
3. orcad not running / socket missing → `/status` returns `503 orca_unavailable`, plugin shows "Orca offline" instead of an empty board. (Task 4 test; Task 6 test.)
4. Multi-question or multi-select prompt → shown read-only with "answer on phone", never sent partially. (Task 3 test `multi-question is readOnly`.)
5. Long Korean/emoji text in summaries → truncated by code points, no broken surrogate pairs on the glasses. (Task 6 test `truncate keeps surrogate pairs`.)

---

### Task 1: Repo scaffold, public GitHub repo, CI, secret check

**Files:**
- Create: `package.json` (npm workspaces `bridge`, `plugin`; scripts `check` = run both), `.gitignore` (`node_modules`, `dist`, `*.ehpk`, `.env*`), `LICENSE` (MIT, younghwan91), `tsconfig.base.json`, `.github/workflows/ci.yml` (job `check`: node 22, `npm ci`, `npm run check`), `scripts/secret-check.mjs`, `CLAUDE.md` (commands + git flow + rules from Global Constraints)
- Test: `scripts/secret-check.test.mjs` (run by `npm run check`)

- [ ] Step 1: test — `secret-check` flags a file containing `<host>.tail<hex>.ts.net` and a 64-hex string; passes the placeholder `YOUR-HOST.YOUR-TAILNET.ts.net`.
- [ ] Step 2: implement `scripts/secret-check.mjs`: scan `git ls-files`, regex `/[a-z0-9-]+\.tail[0-9a-f]+\.ts\.net/` and `/\b[0-9a-f]{64}\b/` (exclude `package-lock.json`); exit 1 with file:line.
- [ ] Step 3: `npm run check` passes; commit `chore: scaffold monorepo with CI and secret check`.
- [ ] Step 4: `gh repo create younghwan91/orca-glance --public --source . --push`; create `develop` from `main`; add rulesets "main via PR" and "develop via PR" (copy from `younghwan91/coin-glance`, `strict_required_status_checks_policy: true`, required check `check`). Set default branch `develop`. Work continues on `feat/*` branches with PRs into `develop`.

### Task 2: Orca local RPC client

**Files:** Create `bridge/src/orca-rpc.ts`; Test `bridge/test/orca-rpc.test.ts`

**Interfaces — Produces:**
- `readRuntime(dir?: string): { socketPath: string; authToken: string }` — picks the `transports[]` entry with `kind === 'unix'`.
- `class OrcaRpc { constructor(opts?: { dir?: string; timeoutMs?: number }); call<T>(method: string, params?: unknown): Promise<T> }` — throws `OrcaError` with `code: 'unavailable' | 'timeout' | 'rpc'` (and Orca's `error.code`/`message` for `rpc`).
- `payloadFingerprint(method: string, sessionId: string, fields: Record<string, unknown>): string` — sha256 hex of `canonicalize({method, sessionId, fields})`, canonicalize = Orca's (sorted keys, drop `undefined`, `null`→`null`).
- `makeEnvelope(method: string, sessionId: string, fence: unknown, fields: Record<string, unknown>): { sessionId; clientOperationId; expectedRuntimeFence; payloadFingerprint }` — `clientOperationId = `${Date.now()}`.padStart(13,'0') + '-' + randomBytes(16).hex`.

- [ ] Step 1: tests with a fake NDJSON unix server in a temp dir: `call` sends `{id, authToken, method, params}\n` and resolves the matching `id`; skips `{"_keepalive":true}` lines; `ok:false` → `OrcaError('rpc')`; missing socket → `unavailable`; no reply in `timeoutMs` → `timeout`; `reconnects after runtime file changes` (rewrite runtime file with new socket + token, next call uses them).
- [ ] Step 2: test `payloadFingerprint` against fixture: `payloadFingerprint('agentSession.respondTo:approval','s1',{itemId:'i1',expectedRevision:3,optionId:'allow_once',feedback:undefined})` equals sha256 hex of the string `{"fields":{"expectedRevision":3,"itemId":"i1","optionId":"allow_once"},"method":"agentSession.respondTo:approval","sessionId":"s1"}`.
- [ ] Step 3: implement (one connection per call; `node:net`, `node:crypto`). Run tests, commit `feat(bridge): local orcad RPC client`.

### Task 3: Status and prompt model (pure)

**Files:** Create `bridge/src/model.ts`; Test `bridge/test/model.test.ts`, fixtures `bridge/test/fixtures/{ps.json,history-approval.json,history-question.json,history-multi.json}` (hand-written from the spec's shapes; no real user content)

**Interfaces — Produces:**
- `type AgentState = 'blocked' | 'waiting' | 'working' | 'done'`
- `type StatusItem = { id: string; state: AgentState; title: string; workspace: string; summary: string; unread: boolean; updatedAt: number }`
- `toStatus(ps: unknown, now: number): { counts: Record<AgentState, number>; items: StatusItem[] }` — `id` = sessionId parsed from `paneKey` (`structured-agent-session-<id>:<hash>`; skip other pane kinds and agents with a `parentPaneKey`); `title` = `conversationName ?? basename(path)`; `summary` = `toolName ? `${toolName}: ${preview(toolInput)}` : lastAssistantMessage`, whitespace-collapsed, max 200 chars; rules from Global Constraints.
- `type PendingPrompt = { kind: 'approval' | 'question'; itemId: string; revision: number; text: string; options: { id: string; label: string; phoneOnly: boolean }[]; readOnly: boolean }`
- `pendingPrompt(history: { items: unknown[] }): PendingPrompt | null` — newest item with `kind` approval/question and `resolution.state === 'pending'`; approval `text` = `title + '\n' + detail`; `phoneOnly` = option id ends `_always`; question with `questions.length > 1` or any `multiSelect` → `readOnly: true`; unknown kinds ignored.
- `lastMessage(history): string`

- [ ] Step 1: tests — ordering + 24 h cutoff + 20-row cap + sub-agent hidden (ps fixture); approval parse incl. `phoneOnly`; single question parse; `multi-question is readOnly`; resolved prompt → null.
- [ ] Step 2: implement; tests pass; commit `feat(bridge): status and prompt model`.

### Task 4: HTTP API with auth

**Files:** Create `bridge/src/config.ts`, `bridge/src/server.ts`, `bridge/src/main.ts`; Test `bridge/test/server.test.ts`

**Interfaces:**
- Consumes: `OrcaRpc.call`, `makeEnvelope`, `toStatus`, `pendingPrompt`, `lastMessage`.
- Produces: `loadConfig(path?): Config` (creates 0600 file with random token on first run and prints `orca-glance token: <token>` once to stdout); `createServer(deps: { rpc: Pick<OrcaRpc,'call'>; config: Config; now?: () => number }): http.Server`.
- Routes: `GET /status` (`worktree.ps` → `toStatus`, 1 s cache); `GET /items/:id` (`agentSession.history {sessionId:id, direction:'tail', limit:50}` → `{ state, prompt: PendingPrompt|null, message }`); `POST /items/:id/answer {itemId, revision, optionId}` → re-reads history, `409 stale` if item not pending or revision differs, `403 permanent_option` if `optionId` ends `_always` or the prompt is `readOnly`, else `agentSession.respondToApproval {envelope, itemId, expectedRevision: revision, optionId}` / `agentSession.respondToQuestion {envelope, itemId, expectedRevision: revision, optionId}` with `makeEnvelope('agentSession.respondTo:approval'|'agentSession.respondTo:question', id, history.fence, fieldsWithoutEnvelope)`. `OPTIONS` for CORS. Errors: `401 unauthorized`, `404`, `503 orca_unavailable`, `502 orca_error` as `{error: code}`.
- Auth: `Authorization: Bearer` compared with `timingSafeEqual`; CORS `Access-Control-Allow-Origin` echoes the request origin only if in `allowedOrigins` (empty list = allow any origin; token is the gate).

- [ ] Step 1: tests with a stub `rpc`: missing/wrong token → 401; `/status` shape; `/items/:id` blocked returns prompt; `answer with old revision → 409 stale`; `_always` → 403; happy path calls `agentSession.respondToApproval` with envelope whose `payloadFingerprint` matches `payloadFingerprint(...)` of the fields; rpc `unavailable` → 503.
- [ ] Step 2: implement; `main.ts` = `loadConfig` + `createServer(...).listen(port,'127.0.0.1')`; build with `tsc` to `bridge/dist`. Tests pass; commit `feat(bridge): authenticated HTTP API`.

### Task 5: Deploy on simnode + live smoke test

**Files:** Create `bridge/deploy/orca-glance-bridge.service` (user unit, `ExecStart=/usr/bin/env node %h/git/orca-glance/bridge/dist/main.js`, `Restart=always`), `bridge/scripts/smoke.mjs`, docs section in `bridge/README.md`

- [ ] Step 1: `bridge/scripts/smoke.mjs`: with config token, `GET /status` must be 200 with `counts`; with `--answer <sessionId>` it fetches the item and, if a single-question prompt is pending, answers its first option and polls `/status` until that id leaves `waiting` (timeout 60 s). Exit code = pass/fail.
- [ ] Step 2: install: `systemctl --user enable --now orca-glance-bridge`; `loginctl enable-linger` status check (if not enabled, ask the user to run `! sudo loginctl enable-linger young`). `tailscale serve --bg 8765` (if it needs operator rights, ask the user for `! sudo tailscale set --operator=young`). Verify `curl -H "Authorization: Bearer …" https://<self>.ts.net/status` → 200 from simnode.
- [ ] Step 3: live contract check: launch a throwaway chat via `orca agent launch` asking Claude to call AskUserQuestion with two options; run `smoke.mjs --answer <id>`; it passes. Then do the same with a permission prompt answered `allow_once` via `curl`. Record result in `docs/ledger.md`. Commit `feat(bridge): systemd unit and live smoke test`.

### Task 6: Plugin logic (pure)

**Files:** Create `plugin/src/api.ts`, `plugin/src/board.ts`, `plugin/src/nav.ts`, `plugin/src/text.ts`; Test `plugin/test/*.test.ts`

**Interfaces — Produces:**
- `api.ts`: `class BridgeApi { constructor(origin: string, token: string, fetchFn?); status(); item(id); answer(id, {itemId, revision, optionId}) }` returning `{ ok: true, data } | { ok: false, error: 'unauthorized'|'stale'|'permanent_option'|'orca_unavailable'|'network'|string }`.
- `text.ts`: `truncate(s: string, maxCodePoints: number): string` (adds `…`), `wrap(s, cols): string[]`.
- `board.ts`: `boardText(status, cursor): string` — line 1 `🔒{blocked} ?{waiting} ▶{working} ✓{done}`, then one line per item `{icon} {title} — {summary}` truncated to 40 code points, cursor marked `▸`, unread done marked `•`; empty → `Nothing running`. Icons: blocked `🔒`, waiting `?`, working `▶`, done `✓` (verify glyphs render in the simulator; fall back to ASCII `!`, `?`, `>`, `v` if not).
- `nav.ts`: `type Screen = {kind:'board'; cursor:number} | {kind:'item'; id:string; cursor:number} | {kind:'confirm'; id:string; optionIndex:number} | {kind:'notice'; text:string}`; `reduce(screen, event: 'up'|'down'|'click'|'double'|'long', ctx): { screen: Screen; effect?: 'refresh'|'exit'|{answer:{id; itemId; revision; optionId}} }`. Board: up/down move, click open, double exit, long refresh. Item: up/down over options (skip `phoneOnly`, none selectable when `readOnly`), click → confirm, double → board. Confirm: click → answer effect, double → item.

- [ ] Step 1: tests — `truncate keeps surrogate pairs` (Korean + emoji), board ordering text, nav transitions incl. `phoneOnly` skipped, readOnly has no confirm, `stale answer returns to board` (notice "Already answered" then board), `orca_unavailable` → board text `Orca offline`.
- [ ] Step 2: implement; tests pass; commit `feat(plugin): board, navigation and API client`.

### Task 7: Plugin glasses + phone pages, packaging

**Files:** Create `plugin/index.html`, `plugin/src/main.ts`, `plugin/src/phone.ts`, `plugin/app.json` (`package_id` `com.younghwan91.orcaglance`, name "Orca Glance", whitelist `["https://YOUR-HOST.YOUR-TAILNET.ts.net"]`), `plugin/scripts/pack.mjs`, `plugin/vite.config.ts`; Test `plugin/test/manifest.test.ts`

- [ ] Step 1: test — `app.json` and `package.json` versions match; `pack.mjs --origin https://<host>.<tailnet>.ts.net` writes a temp manifest with that whitelist and leaves the committed `app.json` unchanged.
- [ ] Step 2: `main.ts`: one full-screen text container (`isEventCapture: 1`), `textContainerUpgrade` for redraws, event mapping as in coin-glance (`SCROLL_TOP/BOTTOM`, `CLICK`, `DOUBLE_CLICK`, `LONG_PRESS`, `FOREGROUND_ENTER` → refresh); poll `/status` every 3 s while foreground and input within the last 5 min; settings from `bridge.getLocalStorage('orca-glance.settings')` (`{origin, token}`).
- [ ] Step 3: `phone.ts`: origin + token fields, Save, "Test connection" (calls `/status`, shows counts or error), gesture hint. Token input `type=password`.
- [ ] Step 4: run in simulator against the live bridge (`npm run dev` + simulator automation `POST /api/input`), screenshot board and a prompt page to `docs/glasses-*.png` (greyscale, no real conversation content — use the throwaway chat from Task 5). Commit `feat(plugin): glasses and phone pages with packaging`.

### Task 8: README, release, real-glasses check

**Files:** Create `README.md` (English), `README.ko.md`; Modify `docs/ledger.md`

- [ ] Step 1: README per user rules: one-line pitch, glasses screenshot, how it works (diagram line), Quick start (bridge install, tailscale serve, build plugin with your origin, QR install), safety notes (owner access; internal Orca RPC; no permanent grants from glasses), MIT.
- [ ] Step 2: user tests on real G2 (QR via `npx evenhub qr --url http://<simnode tailnet ip>:5173`): permission + question answered from glasses. Record in ledger.
- [ ] Step 3: `release/0.1.0` → `main`, tag `v0.1.0`; release notes only, no `.ehpk` asset (each user builds with their own bridge origin).
