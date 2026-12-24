export const SETTINGS_KEY = 'orca-glance.settings'
export type Settings = { origin: string; token: string }

export function parseSettings(raw: unknown): Settings {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw
    return { origin: typeof o?.origin === 'string' ? o.origin : '', token: typeof o?.token === 'string' ? o.token : '' }
  } catch {
    return { origin: '', token: '' }
  }
}

export type PhoneProps = {
  settings: Settings
  /** True when `pack` built the connection in: the fields are tucked away. */
  built: boolean
  /** Resolves to false when the phone could not store the settings. */
  onSave: (s: Settings) => Promise<boolean>
  /** Returns a line describing the connection result. */
  onTest: (s: Settings) => Promise<string>
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) => {
  const e = document.createElement(tag)
  if (text) e.textContent = text
  if (cls) e.className = cls
  return e
}

/** Phone companion page: connection status first, connection settings tucked away. */
export function renderPhone(root: HTMLElement, p: PhoneProps): void {
  root.innerHTML = ''
  const statusLine = el('p', '연결 확인 중…', 'status')
  const form = el('form') as HTMLFormElement
  const origin = el('input') as HTMLInputElement
  origin.placeholder = 'https://your-host.your-tailnet.ts.net'
  origin.value = p.settings.origin
  origin.autocomplete = 'off'
  origin.autocapitalize = 'off'
  const token = el('input') as HTMLInputElement
  token.type = 'password'
  token.placeholder = '브리지 토큰'
  token.value = p.settings.token
  token.autocomplete = 'off'
  const save = el('button', '저장') as HTMLButtonElement
  save.type = 'submit'
  const msg = el('p', '', 'msg')
  const current = (): Settings => ({ origin: origin.value.trim().replace(/\/+$/, ''), token: token.value.trim() })
  const test = async (s: Settings) => {
    statusLine.textContent = s.origin && s.token ? await p.onTest(s) : '아직 연결 정보가 없어요 — 아래에서 입력하세요'
  }

  form.onsubmit = async e => {
    e.preventDefault()
    msg.textContent = (await p.onSave(current())) ? '저장했어요' : '저장하지 못했어요 — 앱을 다시 열면 사라져요'
    await test(current())
  }
  form.append(el('label', '브리지 주소'), origin, el('label', '토큰'), token, save, msg)

  const settings = el('details')
  settings.open = !p.built && !(p.settings.origin && p.settings.token)
  settings.append(el('summary', '연결 설정 바꾸기'), form)

  root.append(
    el('h1', 'Orca Glance'),
    statusLine,
    el('p', '안경: 스와이프로 이동, 탭으로 열기·고르기, 한 번 더 탭하면 보내기. 더블탭은 뒤로, 길게 누르면 새로고침.', 'hint'),
    el('p', '플러그인이 닫혀 있을 때 알림은 Orca 앱 알림을 Even 앱이 안경으로 보내 줘야 받을 수 있어요. Even 앱 알림 설정에서 Orca를 켜 두세요.', 'hint'),
    settings,
    el('p', '"항상 허용", "이 세션 동안 허용" 같은 권한은 안경에서 보낼 수 없어요. Orca 앱이나 PC에서 주세요.', 'legal'),
  )
  void test(p.settings)
}
