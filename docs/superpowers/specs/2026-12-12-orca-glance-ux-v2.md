# orca-glance UX v2 — design note

Date: 2026-12-12 · Status: approved by the user ("응" to the expert's top 5 + alerts doc)

Source: a UX expert audit of phase 1 (glanceable wearables + dev tools). Safety rules from the phase 1 spec stay: one-time answers only, confirm before send, stale prompts refused.

## Changes

1. **Board says the conclusion first, in Korean.** Header `• 응답 필요 N   작업 W   완료 D(새 U)`, or `확인할 것 없음 · 작업 W · 완료 D`. Rows are tagged with words (`승인` `질문` `작업` `완료`) instead of symbols; needs-you rows take two lines (title, then what is asked). Working rows show elapsed time (`· 4분째`, from Orca's `stateStartedAt`), done rows show age (`· 12분 전`). `▼ N개 더` when rows are below the window. All glasses copy is Korean; tool names, commands and agent-written option labels stay as they are. The cursor follows the item id across refreshes.
2. **Stale screens say so.** When polling has stopped (idle) or the bridge errors, the list stays and the header becomes `멈춤 · N분 전 화면 — 아무 제스처나 하면 갱신` or `연결 끊김 · N분 전 화면 — <hint>`. Any gesture on a stale board refreshes first. Errors are Korean and say what to check.
3. **Zero typing on the phone.** `pack` builds the bridge origin and the bridge token into the plugin (from `--origin` and `~/.config/orca-glance/config.json`). The phone page shows the connection; fields move under "연결 설정 바꾸기". The token is in the `.ehpk`: build it for yourself, don't share it. The dev server never gets the token.
4. **Full text on the glasses.** When a prompt does not fit, a `전체 보기` entry opens a scrollable page of the whole text. Done/working detail scrolls with swipes. "more on phone" is gone.
5. **Confirm shows what you answer, and ignores taps for 400 ms after it opens** so a quick double tap cannot send or cancel by accident. After sending: `보냄 · <answer>` and the item title.
6. **Alerts doc.** README explains that alerts while the plugin is closed come from the Orca Android app's notifications mirrored to the glasses by the Even app.

Deferred: answer chaining, phone companion view, 6-digit pairing, `npm run setup`.

## Screen budget (measured in the simulator, 2026-12-12)

- A line holds about 58 cells (29 Hangul, ~58 digits) before the font wraps; the 288 px screen shows 10 lines. Every screen uses all 10: board = header + 9 rows, prompt = header + 3 text lines + `(+N줄)` + blank + 4 options, message and full view = header + 9 lines, confirm shows up to 3 lines of the question.
- `textContainerUpgrade` returns `false` above about 1000 UTF-8 bytes (330 Hangul pass, 340 fail; 990 Latin pass, 1000 fail). Line count is not limited. `fitBytes` trims every screen to 990 bytes at a line edge before sending.
- `plugin/test/board.test.ts` "screen budget" checks lines, cells and bytes for each screen.

## Icons (2026-12-12)

The simulator font draws geometric symbols but not colour emoji (✅ 🔴 🤖 ✓ ✔ ⏳ ↻ ◉ ► ♦ ☑ show as boxes or blanks). Rows and headers use only drawable glyphs, listed in `RENDERABLE` (`plugin/src/text.ts`): `▲` approval, `◆` question, `▶` working, `●` done unread, `○` done, `◎` nothing to check, `▼` more, `¶` full view, `※` connection problem, `■` paused, `→` sent, `①…⑨` options. They take about two cells, like Hangul. Header: `응답 필요 N · ▲a ◆q ▶w ●u ○d` (zero kinds omitted). `clean()` drops undrawable emoji from agent-written text. Tests check every glyph on the main screens is in `RENDERABLE`. Real-glasses check pending: firmware font may differ from the simulator.
