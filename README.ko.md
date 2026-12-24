<div align="center">

# Orca Glance

**Orca 코딩 에이전트가 어떻게 돌고 있는지 Even Realities G2 안경으로 보고 바로 답합니다.**

에이전트가 도는 컴퓨터의 로컬 브리지와 Tailscale tailnet 위의 Even Hub 플러그인으로 동작합니다. 안경 화면 문구는 한국어로 나옵니다.

[![CI](https://github.com/younghwan91/orca-glance/actions/workflows/ci.yml/badge.svg)](https://github.com/younghwan91/orca-glance/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

[시작하기](#시작하기) · [안경 조작](#안경-조작) · [브리지 설정](bridge/README.md) · [문서](#문서) · [English](README.md)

</div>

<p align="center">
  <img src="docs/glasses-question.png" width="49%" alt="선택지가 있는 에이전트 질문이 G2 안경에 뜬 화면">
  <img src="docs/glasses-confirm.png" width="49%" alt="답을 보내기 전 G2 안경의 확인 화면">
</p>
<p align="center"><sub>G2 안경의 질문 화면과 확인 화면(시뮬레이터).</sub></p>

[Orca](https://github.com/stablyai/orca)에 일을 맡겨 두고 자리를 비워도 됩니다. 안경에 **답을 기다리는 것**, **작업 중인 것**, **끝난 것**이 한 화면에 보입니다. Orca 채팅 세션만 나오며, 터미널 에이전트와 하위 에이전트는 나오지 않고 끝난 항목은 24시간 뒤 사라집니다. 질문이나 권한 요청이 온 에이전트를 탭하고 답을 고른 뒤 한 번 더 탭하면 에이전트가 이어서 일합니다.

## 구조

```text
G2 안경 ⇄ Even 앱(폰) ── 내 tailnet 안의 HTTPS ──▶ 브리지 ── 로컬 소켓 ──▶ Orca(orcad)
          Orca Glance 플러그인                    에이전트가 도는 컴퓨터
```

- **`bridge/`** — 에이전트가 도는 컴퓨터에서 실행하는 작은 Node 서비스입니다. `orcad`의 로컬 소켓으로 상태를 읽고 답을 보냅니다. `127.0.0.1:8765`에서 토큰으로 보호된 API를 열고 `tailscale serve`로 내 tailnet 안에서만 접속되게 합니다.
- **`plugin/`** — Even Hub 웹 플러그인입니다. 안경의 보드·질문·전체 보기·확인 화면과 폰의 연결 상태 화면이 들어 있습니다.

## 시작하기

Node 22.13 이상, Linux나 macOS 호스트에서 실행 중인 Orca, 호스트와 폰의 Tailscale, 그리고 Even 앱에서 개발자 모드를 켠 G2 안경이 필요합니다.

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

`plugin/orca-glance.ehpk`를 [Even Hub 포털](https://hub.evenrealities.com/docs/test/private-testing)에 비공개 빌드로 올린 뒤 Even 앱의 **Me → Apps → Private builds**에서 설치합니다. 폰에서 입력할 것 없이 바로 연결됩니다. 이 파일에는 브리지 토큰이 들어 있으므로 업로드하면 토큰이 Even 서버에도 전달됩니다. 토큰만으로는 tailnet 밖에서 브리지에 접속할 수 없습니다.

처음 올리기 전에 `plugin/app.json`의 `package_id`를 본인 것으로 바꾸고, 다시 올릴 때마다 `version`을 올리세요. 앱은 패키지에 넣은 주소가 아니면 모두 막으므로 브리지 주소가 바뀌면 다시 빌드해 올려야 합니다. 토큰만 바꾸거나 개발 서버(`npm run dev -w plugin` + `npx evenhub qr --url http://<host-tailnet-ip>:5174`, 토큰을 넣지 않음)로 띄울 때만 폰 화면의 **연결 설정 바꾸기**를 엽니다. 백그라운드 `systemd` 서비스로 돌리는 방법은 [bridge/README.md](bridge/README.md)를 보세요.

## 안경 조작

| 동작 | 보드 | 질문 · 메시지 | 전체 보기 | 확인 |
|---|---|---|---|---|
| 스와이프 | 이동 | 답 고르기 / 스크롤 | 스크롤 | — |
| 탭 | 항목 열기 | 확인 화면 / `전체 보기` | 질문으로 돌아가기 | **전송** (400 ms 뒤) |
| 더블탭 | 종료 | 보드로 돌아가기 | 질문으로 돌아가기 | 질문으로 돌아가기 |
| 길게 누르기 | 새로고침 | 다시 읽기 | — | — |

- **아이콘**: `▲` 승인 요청, `◆` 질문, `▶` 작업 중, `●` 새로 끝남, `○` 끝남. 첫 줄은 `응답 필요 2 · ▲1 ◆1 ▶3 ●1 ○2`처럼 종류별 개수를 보여 줍니다. `▲`·`◆` 행은 제목과 묻는 내용 두 줄로 맨 위에 오고, `▶`는 걸린 시간, `●`·`○`는 지난 시간을 붙입니다. 선택지는 `①②③`으로 번호를 달고, 안경 글꼴이 못 그리는 이모지는 제목과 메시지에서는 빼고, 질문과 답에서는 `□`로 보여 줍니다.
- **전체 보기와 확인 보호**: 한 화면에 다 안 들어가는 질문은 `전체 보기` 항목으로 스크롤해 끝까지 읽고, 완료·작업 항목에서는 스와이프로 마지막 답변을 읽습니다. 확인 화면은 고른 답을 보여 주며 열린 뒤 400 ms 동안 탭을 무시해 빠른 더블탭으로 잘못 전송하는 일을 막습니다.
- **멈춤·연결 끊김 배너**: 5분 동안 조작이 없으면 폴링을 멈추고 `멈춤 · N분 전 화면` 배너를 띄우며 연결이 끊겨도 직전 화면을 남깁니다(`연결 끊김 · N분 전 화면`). 멈춤·연결 끊김 상태에서는 아무 제스처나 하면 먼저 새로고침합니다(연결이 끊긴 동안에도 더블탭은 종료입니다).
- **화면 크기**: 모든 화면이 576×288 전체를 쓰며 한 줄에 약 58칸, 10줄이 들어갑니다.

## 플러그인이 닫혀 있을 때 알림

Even Hub 플러그인은 닫혀 있을 때 알림을 보낼 수 없습니다. 에이전트가 답을 기다릴 때 안경으로 알림을 받으려면 Even 앱 알림 설정에서 **Orca** Android 앱 알림을 켜 두세요.

## 안전

- **tailnet 안에서만 연결**: 브리지는 사용자 본인과 같은 Orca 권한을 가집니다. `127.0.0.1`에서만 열리고 베어러 토큰이 필요하므로 인터넷에 직접 열지 말고 `tailscale serve`로만 노출하세요.
- **`.ehpk` 파일 비공개**: `npm run pack`으로 만든 `plugin/orca-glance.ehpk`에는 내 브리지 토큰이 들어 있습니다. 본인만 쓰고 남에게 공유하지 마세요. 토큰을 바꿨다면 브리지를 다시 시작하고 다시 빌드하세요. 폰 화면에서 연결을 저장한 적이 있다면 그 값이 내장된 값보다 우선하므로 폰에서도 바꿔야 합니다.
- **한 번짜리 답만 전송**: "항상 허용"이나 "이 세션 동안 허용" 같은 영구 권한은 폰 전용으로 표시되며 브리지에서도 거부합니다. 다중 선택, 여러 질문이 묶인 프롬프트, 선택지가 없는 질문은 안경에서 읽기 전용입니다.
- **질문 버전 대조**: 답을 보낼 때마다 질문의 `itemId`와 최신 `revision`, 실행 펜스를 확인하므로 다른 곳에서 이미 답한 질문에 두 번 답하지 않습니다.
- **Orca 내부 RPC 사용**: 브리지는 버전 보장이 없는 Orca 내부 RPC(`worktree.ps`, `agentSession.history`, `agentSession.respondTo*`)를 씁니다. Orca를 업데이트한 뒤에는 [smoke 테스트](bridge/README.md#after-an-orca-update)로 동작을 확인하세요.

## 문서

| 문서 | 내용 |
|---|---|
| [bridge/README.md](bridge/README.md) | 브리지 설정, `systemd` 사용자 서비스, 라이브 smoke 테스트 |
| [설계 문서](docs/superpowers/specs/2026-12-12-orca-glance-design.md) | 구조, Orca RPC 세부 사항, 설계 선택 |
| [UX v2 노트](docs/superpowers/specs/2026-12-12-orca-glance-ux-v2.md) | 한국어 보드, 멈춤 배너, 토큰 내장 패키징, 확인 보호 |
| [Phase 1 기록](docs/ledger.md) | 진행 현황과 남은 작업 |

Even Realities, Orca와 관계없는 개인 프로젝트입니다.

## 라이선스

MIT — [LICENSE](LICENSE) 참고.
