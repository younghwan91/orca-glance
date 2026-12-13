# Ledger

## Goal
G2 glasses status board for Orca chat agents on simnode, answering one-time approvals and single-choice questions from the glasses.

## Done (phase 1)
On real G2: a permission prompt and a single-choice question from an Orca chat on simnode appear on the board within ~5 s, are answered from the glasses via confirm, and the agent continues; a wrong token is refused; `npm run check` passes.

Spec: docs/superpowers/specs/2026-12-12-orca-glance-design.md
Plan: docs/superpowers/plans/2026-12-12-orca-glance-phase1.md

## Log
- 2026-12-12: spec approved, plan written.
- 2026-12-12: bridge running on simnode as a user systemd service (127.0.0.1:8765). Live check: an Orca chat's AskUserQuestion appeared via the bridge and was answered through it; the agent continued ("Alpha"). Approval path only unit-tested: this Orca auto-approves tools, so no live approval prompt.

- 2026-12-12: plugin merged (#2). Even Hub simulator against the live bridge: a real Orca question opened, answered and confirmed from the glasses UI; the agent continued. Whole-branch review fixes merged (approval options by intent, UTF-8 stream, stale mapping, display-width text, stray-event guard, wider secret scan).
- 2026-12-12: UX v2 merged (#4): Korean board (conclusion-first header, word tags, question text on the board, elapsed/age times, stale banner, full-text page, 400 ms confirm guard), token baked into the private .ehpk. Simulator measurement: ~58 cells × 10 lines per screen; textContainerUpgrade rejects >~1000 UTF-8 bytes, guarded by fitBytes and a per-screen budget test.
- 2026-12-12: glyph icons (#6): compact symbols the glasses font can draw.
- 2026-12-13: deferred review minors fixed: one status poll in flight at a time; `actionablePromptIds` decides when Orca sends it; a respondTo timeout is 504 `answer_unknown` ("전달됐는지 몰라요"), not "Orca down"; malformed path → 400 `bad_path`; CORS stays open by default (bearer token is the guard) and logs each new origin once so `allowedOrigins` can be set.
- 2026-12-13: Tailscale Serve enabled; `tailscale serve --bg 8765` live, HTTPS /status answers 200 with token, 401 without.

## Open
- Repack the plugin with the Serve origin (`npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net`) before the real-glasses run.
- `sudo loginctl enable-linger young` so the bridge starts at boot.
- Live approval answer from the glasses once a session that asks for permissions exists.
- Real G2: check the 58×10 layout, 1000-byte limit and icon glyphs (▲◆▶●○①) hold on real hardware, a double-tap does not also deliver a click first (confirm screen), and that `•`, `—`, `…` render.
- After the real-glasses run: copy the origin the bridge logged (`journalctl --user -u orca-glance-bridge | grep cors:`) into `allowedOrigins`.
- Release 0.1.0 (`release/0.1.0` → main, tag) after the real-glasses check.
