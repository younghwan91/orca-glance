# orca-glance bridge

Runs on the machine where Orca's host (`orcad`) and your agents run. Reads agent status and answers prompts over orcad's local unix socket, and serves a small bearer-token API on `127.0.0.1:8765`.

```bash
npm ci && npm run build -w bridge
node bridge/dist/main.js            # first run in a terminal prints the token once
```

Run it as a user service and expose it inside your tailnet only:

```bash
ln -s "$PWD/bridge/deploy/orca-glance-bridge.service" ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now orca-glance-bridge
sudo loginctl enable-linger "$USER"   # start at boot without a login
tailscale serve --bg 8765             # https://<host>.<tailnet>.ts.net → bridge
```

The token is in `~/.config/orca-glance/config.json` (mode 0600). Optional `allowedOrigins` limits CORS.

After every Orca update, run `node bridge/scripts/smoke.mjs` (and `--answer <sessionId>` on a chat that asks a question): the Orca calls used here are internal and may change.
