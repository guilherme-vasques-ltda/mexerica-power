// The preload of a login's one-time code setup window (MEP-804), and nothing else. It exposes
// no API to the page: it reads the form itself, sends the link and sites to main once the
// person submits, and clears the link field. Each attempt spends its nonce; a refused one
// answers with the next. Bundled on its own (vite.config.ts).
import { ipcRenderer } from 'electron'

// The parts of the page this touches: the Electron tsconfig has no DOM types.
type Listen = (type: string, run: (event: { preventDefault: () => void }) => void) => void
type Field = { value: string; addEventListener: Listen }
type Shown = { textContent: string | null; dataset: Record<string, string | undefined> }
type SetupPage = {
  addEventListener: Listen
  navigator: { userActivation: { isActive: boolean } }
  document: { getElementById: (id: string) => unknown }
}

const page = globalThis as unknown as SetupPage
const NONCE_ARG = '--vault-totp-setup='
let nonce = process.argv.find((arg) => arg.startsWith(NONCE_ARG))?.slice(NONCE_ARG.length)
const camel = (code: string) => code.replace(/_(\w)/gu, (_, c: string) => c.toUpperCase())

page.addEventListener('DOMContentLoaded', () => {
  const field = (id: string) => page.document.getElementById(id) as Field | null
  const form = field('setup')
  const uri = field('uri')
  const sites = field('sites')
  const error = page.document.getElementById('error') as Shown | null
  const cancel = field('cancel')

  if (!form || !uri || !sites || !error || !cancel || !nonce) return
  for (const blocked of ['copy', 'cut', 'dragstart', 'contextmenu'])
    uri.addEventListener(blocked, (event) => {
      event.preventDefault()
    })
  cancel.addEventListener('click', () => {
    uri.value = ''
    void ipcRenderer.invoke('vaultTotp:setupCancel', nonce)
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    // A save comes from the person's own click or key, not from a script.
    if (!page.navigator.userActivation.isActive) return
    const totpUri = uri.value
    const allowedDomains = sites.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)

    uri.value = ''
    error.textContent = ''
    void ipcRenderer
      .invoke('vaultTotp:setupSave', nonce, { totpUri, allowedDomains })
      .then((result: { ok: boolean; code?: string; nonce?: string }) => {
        if (result.ok) return
        if (typeof result.nonce === 'string') nonce = result.nonce
        error.textContent = error.dataset[camel(result.code ?? 'denied')] ?? ''
      })
  })
})
