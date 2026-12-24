# orca-glance

G2 glasses status board for Orca chat agents. `bridge/` (Node, runs on the agent host, talks to orcad over its local unix socket) + `plugin/` (Even Hub web plugin, same stack as coin-glance).

## Commands

| Task | Command |
|---|---|
| All checks (tests, typecheck, secret scan) | `npm run check` |
| Bridge build / run | `npm run build -w bridge` → `node bridge/dist/main.js` |
| Bridge live smoke test | `node bridge/scripts/smoke.mjs [--answer <sessionId>]` |
| Plugin dev server | `npm run dev -w plugin` (port 5174) |
| Plugin package | `npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net` |

## Git flow (public repo)

| Branch | Purpose | Merge |
|---|---|---|
| `main` | releases only | `release/x.y.z` PR, merge commit, tag `vx.y.z` |
| `develop` | integration (default branch) | `feat/` `fix/` `chore/` `docs/` PRs, squash |
| `hotfix/x` | urgent fix from main | PR to main, then merge main back into develop |

Rulesets "main via PR" / "develop via PR" require the `check` job on an up-to-date branch.

## Rules

- Never log or commit the Orca `authToken`, the bridge bearer token, tailnet hostnames or IPs. `scripts/secret-check.mjs` enforces the last three in CI. Placeholder origin: `https://YOUR-HOST.YOUR-TAILNET.ts.net`.
- The bridge binds 127.0.0.1 only and is exposed with `tailscale serve`.
- The glasses never send a permanent grant: approval options whose Orca `intent` is not `allow_once` or `reject_once` are refused by the bridge and shown "on phone only" in the plugin.
- Orca RPCs used here (`worktree.ps`, `agentSession.history`, `agentSession.respondTo*`) are internal and unversioned. After an Orca update run the smoke test with `--answer` on a throwaway chat; without it only `/status` is checked.
- Glasses are greyscale 576×288; dim elements use very dark greys (`#121212`, `#2a2a2a`).
- Commit messages: English Conventional Commits.
