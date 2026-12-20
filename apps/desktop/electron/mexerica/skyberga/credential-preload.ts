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
const page = globalThis as unknown as {
  addEventListener: Control['addEventListener']
  document: { getElementById: (id: string) => Control | null }
}

type Tone = 'testing' | 'invalid' | 'failed' | 'reuseFailed'

page.addEventListener('DOMContentLoaded', () => {
  const { document } = page
  const form = document.getElementById('credential')
  const key = document.getElementById('key')
  const show = document.getElementById('show')
  const paste = document.getElementById('paste')
  const save = document.getElementById('save')
  const cancel = document.getElementById('cancel')
  const remove = document.getElementById('remove')
  const reuse = document.getElementById('reuse')
  const status = document.getElementById('status')
  const ending = document.getElementById('ending')

  if (!form || !key || !show || !paste || !save || !cancel || !status) return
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
    if (tone && tone !== 'testing') status.setAttribute('data-tone', 'danger')
    else status.removeAttribute('data-tone')
  }
  let busy = false
  let removing = false
  const refresh = () => {
    save.disabled = busy || !key.value.trim()
    show.disabled = busy
    paste.disabled = busy
    key.readOnly = busy
    if (remove) remove.disabled = busy
    if (reuse) reuse.disabled = busy
  }
  const invoke = (...args: unknown[]) =>
    ipcRenderer.invoke(CREDENTIAL_ACTION, ...args).catch(() => 'failed') as Promise<unknown>

  async function run(work: () => Promise<Tone | null>) {
    if (busy) return
    busy = true
    refresh()
    const tone = await work()

    busy = false
    say(tone)
    refresh()
  }
  // Save checks the key with the provider first; main still refuses a key it has not tested.
  const saveKey = () =>
    run(async () => {
      say('testing')
      const tested = await invoke('test', key.value)

      if (tested !== 'tested')
        return tested === 'invalid' || tested === 'failed' ? 'invalid' : 'failed'
      const saved = await invoke('save', key.value)

      if (saved === 'saved') {
        clear()

        return null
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
})
