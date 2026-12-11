<div align="center">

# Orca Glance

**See what your Orca coding agents are doing — and answer them — from Even Realities G2 glasses.**

[한국어](README.ko.md) · MIT

<img src="docs/glasses-question.png" width="420" alt="A question from an agent on the glasses"> <img src="docs/glasses-confirm.png" width="420" alt="Confirming the answer">

</div>

You hand work to agents in [Orca](https://github.com/stablyai/orca) and walk away. Orca Glance puts a board on your glasses: which agents are **waiting for you**, which are **working**, which are **done**. Tap one that asks a question or needs a permission, pick an answer, tap again to send, and the agent carries on.

## How it works

```
G2 glasses ⇄ Even app (phone) ── HTTPS in your tailnet ──▶ bridge ── local socket ──▶ Orca (orcad)
             Orca Glance plugin                            on the machine running your agents
```

- **bridge/** — a small Node service on the machine where Orca's host and your agents run. It reads agent status and sends your answers through orcad's local socket, and serves a token-protected API on `127.0.0.1`. `tailscale serve` makes it reachable from your phone, and only from your tailnet.
- **plugin/** — the Even Hub plugin: the board and answer screens on the glasses, and a settings page on the phone.

## Quick start

Requires Node 22, Orca running on the host, Tailscale on the host and phone, and a G2 with Developer Mode on in the Even Realities app.

```bash
git clone https://github.com/younghwan91/orca-glance && cd orca-glance
npm ci && npm run build -w bridge

# 1. Bridge (on the agent host)
node bridge/dist/main.js                 # first run prints your token once; Ctrl+C after
ln -s "$PWD/bridge/deploy/orca-glance-bridge.service" ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now orca-glance-bridge
sudo loginctl enable-linger "$USER"     # keep it running without a login
tailscale serve --bg 8765               # → https://<host>.<tailnet>.ts.net

# 2. Plugin, built for your bridge
npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net
npx evenhub qr --url http://<host-tailnet-ip>:5174   # or install plugin/orca-glance.ehpk
```

On the phone page enter the bridge URL and token, then **Test connection**.

## On the glasses

| Gesture | Board | Question / approval | Confirm |
|---|---|---|---|
| Swipe | move | choose an answer | — |
| Tap | open | go to confirm | **send** |
| Double-tap | exit | back to board | back |
| Long press | refresh | reload | — |

Board icons: `!` needs approval or an answer, `?` question, `*` working, `v` done (`•` = unread).

## Safety

- The bridge has the same access to Orca as you do. It listens on `127.0.0.1` only and needs a bearer token; expose it with `tailscale serve`, never to the internet.
- The glasses send only one-time answers. "Always allow" style permissions are shown but can only be granted on the phone or PC.
- Every answer is checked against the prompt's current revision, so a prompt you already answered elsewhere is never answered twice.
- The bridge uses Orca's internal RPC (`worktree.ps`, `agentSession.history`, `agentSession.respondTo*`), which may change between Orca releases. After updating Orca run `node bridge/scripts/smoke.mjs`.

## Docs

| | |
|---|---|
| [bridge/README.md](bridge/README.md) | Bridge setup and smoke test |
| [Design](docs/superpowers/specs/2026-12-12-orca-glance-design.md) | Why it is built this way |

Not affiliated with Even Realities or Orca. MIT License.
