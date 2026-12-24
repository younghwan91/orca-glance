<div align="center">

# Orca Glance

**See what your Orca coding agents are doing — and answer them — from Even Realities G2 glasses.**

A local bridge on your agent host plus an Even Hub plugin over your Tailscale tailnet. Glasses UI copy is Korean.

[![CI](https://github.com/younghwan91/orca-glance/actions/workflows/ci.yml/badge.svg)](https://github.com/younghwan91/orca-glance/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

[Quick start](#quick-start) · [On the glasses](#on-the-glasses) · [Bridge setup](bridge/README.md) · [Docs](#docs) · [한국어](README.ko.md)

</div>

<p align="center">
  <img src="docs/glasses-question.png" width="49%" alt="An agent question with selectable answers on the G2 glasses">
  <img src="docs/glasses-confirm.png" width="49%" alt="Confirmation screen before sending an answer from the G2 glasses">
</p>
<p align="center"><sub>Question and confirm screens (simulator).</sub></p>

You hand work to agents in [Orca](https://github.com/stablyai/orca) and walk away. Orca Glance puts a status board on your glasses: which agents need an **approval** or **answer**, which are **working**, and which are **done**. It lists Orca chat sessions only: terminal agents and sub-agents are not shown, and done ones drop off after 24 hours. Tap a prompt, pick an option, tap again to confirm, and the agent carries on.

## How it works

```text
G2 glasses ⇄ Even app (phone) ── HTTPS in your tailnet ──▶ bridge ── local socket ──▶ Orca (orcad)
             Orca Glance plugin                            on the machine running your agents
```

- **`bridge/`** — a Node service on the agent host that reads agent status and sends answers over `orcad`'s local socket, serving a bearer-token API on `127.0.0.1:8765` exposed only inside your tailnet via `tailscale serve`.
- **`plugin/`** — the Even Hub web plugin with the board, prompt, full-text, and confirm screens on the glasses plus a phone status page.

## Quick start

Requires Node 22.13 or newer, Orca running on a Linux or macOS host, Tailscale on the host and phone, and a G2 with Developer Mode enabled in the Even app.

```bash
git clone https://github.com/younghwan91/orca-glance && cd orca-glance
npm ci && npm run build -w bridge

# 1. Start the bridge on the agent host and leave it running (first run creates ~/.config/orca-glance/config.json)
node bridge/dist/main.js

# 2. In another terminal, expose it inside your tailnet
tailscale serve --bg 8765           # -> https://YOUR-HOST.YOUR-TAILNET.ts.net

# 3. Build your personal plugin package with the bridge URL and token baked in
npm run pack -w plugin -- --origin https://YOUR-HOST.YOUR-TAILNET.ts.net
```

Upload `plugin/orca-glance.ehpk` as a private build in the [Even Hub portal](https://hub.evenrealities.com/docs/test/private-testing), then install it in the Even app under **Me → Apps → Private builds**. It connects with no typing on the phone. The file holds your bridge token, so the upload hands the token to Even; it opens the bridge only from inside your tailnet.

Before the first upload, change `package_id` in `plugin/app.json` to one of your own; raise `version` there for each later upload. A new bridge address needs a new package, because the app blocks every address that was not packed in. Open **연결 설정 바꾸기** on the phone page only for a new token or for the dev server (`npm run dev -w plugin` + `npx evenhub qr --url http://<host-tailnet-ip>:5174`, which never embeds the token). For a persistent `systemd` setup, see [bridge/README.md](bridge/README.md).

## On the glasses

| Gesture | Board | Prompt / message | Full view | Confirm |
|---|---|---|---|---|
| Swipe | move | choose option / scroll | scroll | — |
| Tap | open item | confirm / open `전체 보기` | back to prompt | **send** (after 400 ms) |
| Double-tap | exit | back to board | back to prompt | back to prompt |
| Long press | refresh | reload | — | — |

- **Icons**: `▲` approval, `◆` question, `▶` working, `●` newly done, `○` done. The header counts each kind (`응답 필요 2 · ▲1 ◆1 ▶3 ●1 ○2`). `▲`/`◆` rows stay on top with two lines (title and what is asked); `▶` rows show elapsed time, `●`/`○` rows their age. Options are numbered `①②③`; emoji the glasses font cannot draw are dropped from titles and messages, and shown as `□` in prompts and answers.
- **Full text & confirm guard**: prompts that do not fit add a `전체 보기` entry for scrolling the full text; confirm shows your chosen answer and ignores taps for 400 ms so a fast double-tap cannot send by accident.
- **Full screen**: every screen uses the whole 576×288 display — about 58 cells by 10 lines.
- **Stale banner**: polling pauses after 5 minutes without input (`멈춤 · N분 전 화면`) or shows connection errors (`연결 끊김 · N분 전 화면`); any gesture wakes and refreshes the board first (double-tap still exits while disconnected).

## Alerts while closed

Even Hub plugins cannot push notifications when closed. Enable notifications for the **Orca** Android app inside the **Even** app's notification settings so Even mirrors "needs you" alerts to your glasses.

## Safety

- **Tailnet-only bridge**: the bridge holds the same Orca access you do, binds to `127.0.0.1` only, and requires a bearer token. Expose it via `tailscale serve`, never to the public internet.
- **Keep `.ehpk` private**: `npm run pack` embeds your bridge token into `plugin/orca-glance.ehpk`. Build it only for yourself, and never share the file. After rotating the token, restart the bridge and rebuild; if you ever saved a connection on the phone page, update it there too, because it wins over the built-in one.
- **One-time answers only**: permanent grants ("always allow", "allow for this session") are shown as phone-only and refused by the bridge; multi-select prompts, multi-question prompts and questions without options are read-only on the glasses.
- **Revision-checked sends**: every answer checks the prompt's `itemId`, `revision`, and runtime fence so prompts answered elsewhere are never answered twice.
- **Internal Orca RPC**: the bridge calls unversioned Orca internals (`worktree.ps`, `agentSession.history`, `agentSession.respondTo*`). After updating Orca, run the [smoke test](bridge/README.md#after-an-orca-update).

## Docs

| Doc | What's inside |
|---|---|
| [bridge/README.md](bridge/README.md) | Bridge setup, `systemd` user service, and live smoke test |
| [Design spec](docs/superpowers/specs/2026-12-12-orca-glance-design.md) | Architecture, Orca RPC details, and trade-offs |
| [UX v2 notes](docs/superpowers/specs/2026-12-12-orca-glance-ux-v2.md) | Korean board layout, stale banners, baked-in pack, and confirm guard |
| [Phase 1 ledger](docs/ledger.md) | Status log and open items |

Not affiliated with Even Realities or Orca.

## License

MIT — see [LICENSE](LICENSE).
