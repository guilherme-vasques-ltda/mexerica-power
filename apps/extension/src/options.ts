// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEXERICA_SYMBOL_SVG } from './shared/brand'
import { setLocale, t } from './shared/i18n'
import { normalizeServerUrl, STATUS_PORT_NAME } from './shared/protocol'
import { applyTheme, loadAuth, loadSettings, saveAuth, saveSettings } from './shared/storage'

import type { BackgroundMode, DiagnosticsSnapshot, DriverMode } from './shared/protocol'
import type { LanguagePref, ThemePref } from './shared/storage'

const root = document.getElementById('root') as HTMLElement
let lastDiag: DiagnosticsSnapshot | null = null

async function render(): Promise<void> {
  const settings = await loadSettings()
  const auth = await loadAuth()

  setLocale(settings.language)
  applyTheme(settings.theme)

  root.replaceChildren()
  const wrap = document.createElement('div')

  wrap.className = 'page-card'
  wrap.innerHTML = `
    <div class="brand-header">
      <span class="brand-icon">${MEXERICA_SYMBOL_SVG}</span>
      <div>
        <h1>${t('optionsTitle')}</h1>
        <p id="opt-account" class="muted"></p>
      </div>
    </div>

    <form id="opts-form" class="opts-form">
      <label>${t('serverLabel')}
        <input id="opt-server" type="url" required />
      </label>

      <label>${t('driverModeLabel')}
        <select id="opt-driver">
          <option value="ask">${t('driverAsk')}</option>
          <option value="auto">${t('driverAuto')}</option>
          <option value="read-only">${t('driverReadOnly')}</option>
        </select>
      </label>

      <label>${t('bgModeLabel')}
        <select id="opt-bg">
          <option value="tab-group">${t('bgGroup')}</option>
          <option value="dedicated-window">${t('bgWindow')}</option>
        </select>
      </label>

      <label>${t('themeLabel')}
        <select id="opt-theme">
          <option value="system">${t('themeSystem')}</option>
          <option value="light">${t('themeLight')}</option>
          <option value="dark">${t('themeDark')}</option>
        </select>
      </label>

      <label>${t('langLabel')}
        <select id="opt-lang">
          <option value="auto">Auto</option>
          <option value="pt-BR">Português (Brasil)</option>
          <option value="en">English</option>
        </select>
      </label>

      <label class="checkbox-row">
        <input id="opt-notify" type="checkbox" ${settings.notifications ? 'checked' : ''} />
        <span>${t('notifyLabel')}</span>
      </label>

      <div class="row-actions">
        <button type="submit" class="btn btn-primary">${t('save')}</button>
        ${auth ? `<button id="opt-logout" type="button" class="btn btn-ghost">${t('signOut')}</button>` : ''}
        <span id="opt-saved" class="saved-badge" hidden>${t('saved')}</span>
      </div>
    </form>

    <section class="diag-box">
      <div class="diag-head">
        <h2>${t('diagnosticsTitle')}</h2>
        <button id="btn-copy-diag" type="button" class="btn btn-ghost">${t('copyDiagnostics')}</button>
      </div>
      <pre id="diag-pre">…</pre>
    </section>
  `
  root.appendChild(wrap)

  ;(wrap.querySelector('#opt-account') as HTMLElement).textContent = auth
    ? `${auth.user.email} · ${auth.serverUrl}`
    : t('disconnected')
  ;(wrap.querySelector('#opt-server') as HTMLInputElement).value = settings.serverUrl
  ;(wrap.querySelector('#opt-driver') as HTMLSelectElement).value = settings.driverMode
  ;(wrap.querySelector('#opt-bg') as HTMLSelectElement).value = settings.backgroundMode
  ;(wrap.querySelector('#opt-theme') as HTMLSelectElement).value = settings.theme
  ;(wrap.querySelector('#opt-lang') as HTMLSelectElement).value = settings.language

  const form = wrap.querySelector('#opts-form') as HTMLFormElement

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const server = normalizeServerUrl((wrap.querySelector('#opt-server') as HTMLInputElement).value)

    if (!server) return
    let notifications = (wrap.querySelector('#opt-notify') as HTMLInputElement).checked

    if (notifications) {
      const granted = await chrome.permissions
        .request({ permissions: ['notifications'] })
        .catch(() => false)

      if (!granted) notifications = false
    }
    const next = await saveSettings({
      serverUrl: server,
      driverMode: (wrap.querySelector('#opt-driver') as HTMLSelectElement).value as DriverMode,
      backgroundMode: (wrap.querySelector('#opt-bg') as HTMLSelectElement).value as BackgroundMode,
      theme: (wrap.querySelector('#opt-theme') as HTMLSelectElement).value as ThemePref,
      language: (wrap.querySelector('#opt-lang') as HTMLSelectElement).value as LanguagePref,
      notifications,
    })

    setLocale(next.language)
    applyTheme(next.theme)
    const badge = wrap.querySelector('#opt-saved') as HTMLElement

    badge.hidden = false
    setTimeout(() => {
      badge.hidden = true
    }, 2000)
  })

  wrap.querySelector('#opt-logout')?.addEventListener('click', async () => {
    await saveAuth(null)
    await render()
  })

  wrap.querySelector('#btn-copy-diag')?.addEventListener('click', async () => {
    const btn = wrap.querySelector('#btn-copy-diag') as HTMLButtonElement
    const payload = JSON.stringify(
      {
        version: chrome.runtime.getManifest().version,
        settings: {
          serverUrl: settings.serverUrl,
          driverMode: settings.driverMode,
          backgroundMode: settings.backgroundMode,
        },
        diagnostics: lastDiag,
      },
      null,
      2,
    )

    await navigator.clipboard.writeText(payload).catch(() => {})
    btn.textContent = t('copied')
    setTimeout(() => {
      btn.textContent = t('copyDiagnostics')
    }, 1800)
  })

  renderDiagnostics()
}

function renderDiagnostics(): void {
  const pre = document.getElementById('diag-pre')

  if (!pre) return
  if (!lastDiag) {
    pre.textContent = 'Conectando ao serviço em segundo plano…'

    return
  }
  const lines = [
    `Painéis abertos: ${lastDiag.connectedPanels}`,
    `Abas com debugger ativo: ${lastDiag.attachedTabs.join(', ') || 'nenhuma'}`,
    `Abas em segundo plano: ${lastDiag.managedTabs.length}`,
    '',
    ...lastDiag.events
      .slice(-20)
      .map((e) => `[${new Date(e.at).toLocaleTimeString()}] ${e.level.toUpperCase()} ${e.message}`),
  ]

  pre.textContent = lines.join('\n')
}

const port = chrome.runtime.connect({ name: STATUS_PORT_NAME })

port.onMessage.addListener((raw) => {
  const msg = raw as { type?: string; snapshot?: DiagnosticsSnapshot }

  if (msg.type === 'diagnostics' && msg.snapshot) {
    lastDiag = msg.snapshot
    renderDiagnostics()
  }
})

void render()
