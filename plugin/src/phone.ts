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
  onSave: (s: Settings) => Promise<void>
  /** Returns a line describing the connection result. */
  onTest: (s: Settings) => Promise<string>
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) => {
  const e = document.createElement(tag)
  if (text) e.textContent = text
  if (cls) e.className = cls
  return e
}

/** Phone companion page: where the bridge lives and its token. */
export function renderPhone(root: HTMLElement, p: PhoneProps): void {
  root.innerHTML = ''
  const form = el('form') as HTMLFormElement
  const origin = el('input') as HTMLInputElement
  origin.placeholder = 'https://your-host.your-tailnet.ts.net'
  origin.value = p.settings.origin
  origin.autocomplete = 'off'
  origin.autocapitalize = 'off'
  const token = el('input') as HTMLInputElement
  token.type = 'password'
  token.placeholder = 'Bridge token'
  token.value = p.settings.token
  token.autocomplete = 'off'
  const save = el('button', 'Save') as HTMLButtonElement
  save.type = 'submit'
  const test = el('button', 'Test connection', 'secondary') as HTMLButtonElement
  test.type = 'button'
  const msg = el('p', '', 'msg')
  const current = (): Settings => ({ origin: origin.value.trim().replace(/\/+$/, ''), token: token.value.trim() })

  form.onsubmit = async e => {
    e.preventDefault()
    await p.onSave(current())
    msg.textContent = 'Saved'
  }
  test.onclick = async () => {
    msg.textContent = 'Testing…'
    msg.textContent = await p.onTest(current())
  }

  form.append(el('label', 'Bridge URL'), origin, el('label', 'Token'), token, save, test)
  root.append(
    el('h1', 'Orca Glance'),
    el('p', 'Glasses: swipe to move, tap to open or pick, tap again to send, double-tap to go back, long press to refresh.', 'hint'),
    form,
    msg,
    el('p', 'Permanent permissions ("always allow") can only be granted on the phone or PC, never from the glasses.', 'legal'),
  )
}
