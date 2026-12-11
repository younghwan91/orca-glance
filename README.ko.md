<div align="center">

# Orca Glance

**Orca 코딩 에이전트가 어떻게 돌고 있는지 Even Realities G2 안경으로 보고, 안경에서 바로 답합니다.**

[English](README.md) · MIT

<img src="docs/glasses-question.png" width="420" alt="안경에 뜬 에이전트 질문"> <img src="docs/glasses-confirm.png" width="420" alt="답 확인 화면">

</div>

[Orca](https://github.com/stablyai/orca)에 일을 맡겨 두고 자리를 비워도 됩니다. 안경에 **답을 기다리는 것**, **작업 중인 것**, **끝난 것**이 한 화면에 보입니다. 질문이나 권한 요청이 온 에이전트를 탭하고 답을 고른 뒤 한 번 더 탭하면 에이전트가 이어서 일합니다.

## 구조

```
G2 안경 ⇄ Even 앱(폰) ── 내 tailnet 안의 HTTPS ──▶ 브리지 ── 로컬 소켓 ──▶ Orca(orcad)
          Orca Glance 플러그인                    에이전트가 도는 컴퓨터
```

- **bridge/**: 에이전트가 도는 컴퓨터에서 실행하는 작은 Node 서비스입니다. orcad의 로컬 소켓으로 상태를 읽고 답을 보냅니다. `127.0.0.1`에서 토큰으로 보호된 API를 열고, `tailscale serve`로 내 tailnet에서만 접속되게 합니다.
- **plugin/**: Even Hub 플러그인입니다. 안경의 현황판·답변 화면과 폰의 설정 화면이 들어 있습니다.

## 시작하기

설치 명령은 [English README의 Quick start](README.md#quick-start)와 같습니다. 브리지를 띄우고 `tailscale serve --bg 8765`로 연 다음, 내 주소로 플러그인을 빌드해(`npm run pack -w plugin -- --origin https://<host>.<tailnet>.ts.net`) 개발자 모드로 설치합니다. 폰 화면에 브리지 주소와 토큰을 넣고 **Test connection**을 누릅니다.

## 안경 조작

| 동작 | 현황판 | 질문·승인 | 확인 |
|---|---|---|---|
| 스와이프 | 이동 | 답 고르기 | — |
| 탭 | 열기 | 확인 화면으로 | **전송** |
| 더블탭 | 종료 | 현황판으로 | 뒤로 |
| 길게 누르기 | 새로고침 | 다시 읽기 | — |

아이콘: `!` 승인·답 필요, `?` 질문, `*` 작업 중, `v` 완료(`•` 안 읽음).

## 안전

- 브리지는 Orca에 대해 사용자 본인과 같은 권한을 가집니다. `127.0.0.1`에서만 열리고 토큰이 있어야 합니다. 인터넷에 직접 열지 말고 `tailscale serve`로만 엽니다.
- 안경에서는 한 번짜리 답만 보낼 수 있습니다. "항상 허용" 같은 영구 권한은 폰이나 PC에서만 줄 수 있습니다.
- 답을 보낼 때 질문의 최신 버전과 대조하므로, 다른 곳에서 이미 답한 질문에 두 번 답하지 않습니다.
- 브리지는 Orca 내부 RPC를 씁니다. Orca를 업데이트하면 `node bridge/scripts/smoke.mjs`로 확인합니다.

Even Realities, Orca와 관계없는 개인 프로젝트입니다. MIT 라이선스.
