// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import { CREDENTIAL_ACTION } from '../../main/mexerica/skyberga/credential-page.ts'

type Control = {
  value: string
  type: string
  disabled: boolean
  readOnly: boolean
  textContent: string | null
  dataset: Record<string, string | undefined>
  focus: () => void
  setAttribute: (name: string, value: string) => void
  removeAttribute: (name: string) => void
  addEventListener: (type: string, fn: (e: Event) => void) => void
}
type Event = { preventDefault: () => void; isTrusted: boolean; key?: string }
type Main = { getBoundingClientRect: () => { height: number } }
const page = globalThis as unknown as {
  addEventListener: Control['addEventListener']
  document: {
    getElementById: (id: string) => Control | null
    querySelector: (name: string) => Main | null
  }
  ResizeObserver: new (callback: () => void) => { observe: (target: Main) => void }
}

type Tone = 'testing' | 'working' | 'invalid' | 'failed' | 'reuseFailed' | 'storageUnavailable'

page.addEventListener('DOMContentLoaded', () => {
  const { document } = page
  const main = document.querySelector('main')
  const form = document.getElementById('credential')
  const key = document.getElementById('key')
  const show = document.getElementById('show')
  const paste = document.getElementById('paste')
  const save = document.getElementById('save')
  const test = document.getElementById('test')
  const keys = document.getElementById('keys')
  const cancel = document.getElementById('cancel')
  const remove = document.getElementById('remove')
  const reuse = document.getElementById('reuse')
  const status = document.getElementById('status')
  const ending = document.getElementById('ending')

  if (!main || !form || !key || !show || !paste || !save || !test || !keys || !cancel || !status)
    return
  let lastHeight = 0
  const measure = () => {
    const height = Math.ceil(main.getBoundingClientRect().height)

    if (height === lastHeight) return
    lastHeight = height
    void ipcRenderer.invoke(CREDENTIAL_ACTION, 'size', height).catch(() => {})
  }

  new page.ResizeObserver(measure).observe(main)
  if (ending)
    void ipcRenderer
      .invoke(CREDENTIAL_ACTION, 'ending')
      .then((value: unknown) => {
        if (typeof value === 'string' && /^••••(?: [!-~]{4})?$/.test(value))
          ending.textContent = value
      })
      .catch(() => {})
  const hide = () => {
    key.type = 'password'
    show.setAttribute('aria-pressed', 'false')
    show.setAttribute('aria-label', show.dataset.show ?? '')
  }
  const clear = () => {
    key.value = ''
    hide()
  }
  const close = () => {
    clear()
    void ipcRenderer.invoke(CREDENTIAL_ACTION, 'cancel').catch(() => {})
  }
  const say = (tone: Tone | null) => {
    status.textContent = tone ? (status.dataset[tone] ?? '') : ''
    if (tone === 'working') status.setAttribute('data-tone', 'success')
    else if (tone && tone !== 'testing') status.setAttribute('data-tone', 'danger')
    else status.removeAttribute('data-tone')
    if (tone === 'invalid') key.setAttribute('aria-invalid', 'true')
    else key.removeAttribute('aria-invalid')
  }
  let busy = false
  let removing = false
  let storageUnavailable = false
  const refresh = () => {
    const blocked = busy || storageUnavailable

    save.disabled = blocked || !key.value.trim()
    test.disabled = save.disabled
    show.disabled = blocked
    paste.disabled = blocked
    key.readOnly = blocked
    if (remove) remove.disabled = blocked
    if (reuse) reuse.disabled = blocked
  }
  const invoke = (...args: unknown[]) =>
    ipcRenderer.invoke(CREDENTIAL_ACTION, ...args).catch(() => 'failed') as Promise<unknown>

  async function run(work: () => Promise<Tone | null>) {
    if (busy || storageUnavailable) return
    busy = true
    refresh()
    const tone = await work()

    busy = false
    say(tone)
    refresh()
  }
  const checkKey = async () => {
    say('testing')

    return (await invoke('test', key.value)) === 'tested'
  }

  // Save checks the key with the provider first; main still refuses a key it has not tested.
  const saveKey = () =>
    run(async () => {
      if (!(await checkKey())) return 'invalid'
      const saved = await invoke('save', key.value)

      if (saved === 'saved') {
        clear()

        return null
      }
      if (saved === 'storageUnavailable') {
        storageUnavailable = true
        clear()
        cancel.focus()

        return 'storageUnavailable'
      }

      return 'failed'
    })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (event.isTrusted && !save.disabled) void saveKey()
  })
  for (const event of ['copy', 'cut', 'dragstart', 'drop', 'contextmenu'])
    key.addEventListener(event, (e) => e.preventDefault())
  key.addEventListener('input', () => {
    if (storageUnavailable) return
    removing = false
    if (remove) remove.textContent = remove.dataset.remove ?? ''
    say(null)
    refresh()
  })
  show.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    if (key.type === 'password') {
      key.type = 'text'
      show.setAttribute('aria-pressed', 'true')
      show.setAttribute('aria-label', show.dataset.hide ?? '')
    } else hide()
    key.focus()
  })
  paste.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    key.focus()
    void ipcRenderer.invoke(CREDENTIAL_ACTION, 'paste').catch(() => {})
  })
  keys.addEventListener('click', (event) => {
    if (event.isTrusted && !busy) void invoke('keys')
  })
  test.addEventListener('click', (event) => {
    if (event.isTrusted && !test.disabled)
      void run(async () => ((await checkKey()) ? 'working' : 'invalid'))
  })
  save.addEventListener('click', (event) => {
    event.preventDefault()
    if (event.isTrusted && !save.disabled) void saveKey()
  })
  reuse?.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    void run(async () => {
      say('testing')

      return (await invoke('reuse')) === 'saved' ? null : 'reuseFailed'
    })
  })
  remove?.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    if (removing) void run(async () => ((await invoke('remove')) === 'saved' ? null : 'failed'))
    else {
      removing = true
      status.textContent = remove.dataset.confirm ?? ''
      remove.textContent = remove.dataset.confirm ?? ''
    }
  })
  cancel.addEventListener('click', (event) => {
    if (event.isTrusted) close()
  })
  page.addEventListener('keydown', (event) => {
    if (event.isTrusted && event.key === 'Escape') close()
  })
  page.addEventListener('blur', hide)
  page.addEventListener('pagehide', clear)
  refresh()
  key.focus()
  measure()
})
