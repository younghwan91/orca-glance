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

## Open
- Enable Tailscale Serve for the tailnet (admin console), then `tailscale serve --bg 8765`.
- `sudo loginctl enable-linger young` so the bridge starts at boot.
- Live approval answer from the glasses once a session that asks for permissions exists.
