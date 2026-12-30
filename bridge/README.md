# orca-glance bridge

Runs on the machine where Orca's host (`orcad`) and your agents run. Reads agent status and answers prompts over orcad's local unix socket, and serves a small bearer-token API on `127.0.0.1:8765`.

```bash
npm ci && npm run build -w bridge
node bridge/dist/main.js            # first run in a terminal prints the token once
node bridge/dist/main.js --help     # usage, config file path and default port
```

Run it as a user service and expose it inside your tailnet only. The unit runs `~/git/orca-glance/bridge/dist/main.js`; if you cloned elsewhere, edit `ExecStart` in the unit file first. It finds `node` on systemd's own PATH: with nvm or similar, put the absolute path of `node` there too. Stop a bridge still running in a terminal, or the port is taken.

```bash
mkdir -p ~/.config/systemd/user
ln -s "$PWD/bridge/deploy/orca-glance-bridge.service" ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now orca-glance-bridge
sudo loginctl enable-linger "$USER"   # start at boot without a login
tailscale serve --bg 8765             # https://<host>.<tailnet>.ts.net → bridge
```

The bridge looks for Orca in `~/.orca` and then in the desktop app's data folder; set `ORCA_USER_DATA_PATH` if yours is elsewhere.

The token is in `~/.config/orca-glance/config.json` (mode 0600). Optional `allowedOrigins` (a list of strings) limits CORS. The bridge reads the file at startup: restart it after a change.

## After an Orca update

The Orca calls used here are internal and may change, so check them after every update:

```bash
node bridge/scripts/smoke.mjs                       # reads /status only
node bridge/scripts/smoke.mjs --answer <sessionId>  # also reads and answers a question
```

`--answer` really sends the **first option** of that session's open question to the agent, so ask for a question in a throwaway chat first. Without it, reading and answering prompts is not checked.
