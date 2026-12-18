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
  addEventListener: (type: string, fn: (e: Event) => void) => void
}
type Event = { preventDefault: () => void; isTrusted: boolean; key?: string }
const page = globalThis as unknown as {
  addEventListener: Control['addEventListener']
  document: { getElementById: (id: string) => Control | null }
}

page.addEventListener('DOMContentLoaded', () => {
  const { document } = page
  const form = document.getElementById('credential')
  const key = document.getElementById('key')
  const show = document.getElementById('show')
  const paste = document.getElementById('paste')
  const test = document.getElementById('test')
  const save = document.getElementById('save')
  const cancel = document.getElementById('cancel')
  const remove = document.getElementById('remove')
  const status = document.getElementById('status')
  const ending = document.getElementById('ending')

  if (!form || !key || !show || !paste || !test || !save || !cancel || !status) return
  if (ending)
    void ipcRenderer
      .invoke(CREDENTIAL_ACTION, 'ending')
      .then((value: unknown) => {
        if (typeof value === 'string' && /^••••(?: [!-~]{4})?$/.test(value))
          ending.textContent = value
      })
      .catch(() => {})
  const clear = () => {
    key.value = ''
    key.type = 'password'
  }
  const close = () => {
    clear()
    void ipcRenderer.invoke(CREDENTIAL_ACTION, 'cancel').catch(() => {})
  }
  let busy = false
  let tested = false
  let removing = false
  const refresh = () => {
    test.disabled = busy || !key.value.trim()
    save.disabled = busy || !tested
    show.disabled = busy
    paste.disabled = busy
    key.readOnly = busy
    if (remove) remove.disabled = busy
  }

  async function send(action: 'test' | 'save' | 'remove') {
    if (!key || !status || busy) return
    busy = true
    tested = false
    refresh()
    status.textContent = action === 'test' ? (status.dataset.testing ?? '') : ''
    const result = await (
      action === 'remove'
        ? ipcRenderer.invoke(CREDENTIAL_ACTION, action)
        : ipcRenderer.invoke(CREDENTIAL_ACTION, action, key.value)
    ).catch(() => 'failed')

    busy = false
    tested = result === 'tested'
    if (result === 'saved') clear()
    status.textContent =
      status.dataset[
        result === 'tested' || result === 'invalid' || result === 'untested' ? result : 'failed'
      ] ?? ''
    refresh()
  }
  form.addEventListener('submit', (event) => event.preventDefault())
  for (const event of ['copy', 'cut', 'dragstart', 'drop', 'contextmenu'])
    key.addEventListener(event, (e) => e.preventDefault())
  key.addEventListener('input', () => {
    tested = false
    removing = false
    if (remove) remove.textContent = remove.dataset.remove ?? ''
    status.textContent = ''
    refresh()
  })
  show.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    key.type = key.type === 'password' ? 'text' : 'password'
    show.textContent = show.dataset[key.type === 'password' ? 'show' : 'hide'] ?? ''
    key.focus()
  })
  paste.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    key.focus()
    void ipcRenderer.invoke(CREDENTIAL_ACTION, 'paste').catch(() => {})
  })
  test.addEventListener('click', (event) => {
    if (event.isTrusted) void send('test')
  })
  save.addEventListener('click', (event) => {
    if (event.isTrusted) void send('save')
  })
  remove?.addEventListener('click', (event) => {
    if (!event.isTrusted) return
    if (removing) void send('remove')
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
  page.addEventListener('blur', () => {
    key.type = 'password'
    show.textContent = show.dataset.show ?? ''
  })
  page.addEventListener('pagehide', clear)
  refresh()
  key.focus()
})
