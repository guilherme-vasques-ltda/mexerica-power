// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MexericaClient } from './api/mexerica-client'
import { composerSendKeyRow } from './mexerica/composer-send-option'
import { createAboutSection } from './shared/about-view'
import { createAccessSection } from './shared/access-card'
import { mountMexericaAuthView } from './shared/auth-view'
import { currentLocale, LOCALE_OPTIONS, setLocale, t } from './shared/i18n'
import { createBrandWordmark, ICONS } from './shared/icons'
import { normalizeServerUrl, STATUS_PORT_NAME } from './shared/protocol'
import {
  applyTheme,
  DEFAULT_SERVER_URL,
  loadAuth,
  loadSettings,
  saveAuth,
  saveSettings,
} from './shared/storage'
import { DEFAULT_X_HANDLES_SETTING } from './shared/x-mentions'

import type { BackgroundMode, DiagnosticsSnapshot, DriverMode } from './shared/protocol'
import type { LanguagePref, StoredAuth, ThemePref } from './shared/storage'

const root = document.getElementById('root') as HTMLElement
let lastDiag: DiagnosticsSnapshot | null = null
let savedTimer: ReturnType<typeof setTimeout> | null = null

function initialsOf(auth: StoredAuth): string {
  const source = auth.user.name?.trim() || auth.user.email
  const parts = source.split(/[\s@._-]+/).filter(Boolean)

  return ((parts[0]?.[0] ?? 'M') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function flashSaved(): void {
  const pill = document.getElementById('opts-saved-pill')

  if (!pill) return
  pill.classList.add('visible')
  if (savedTimer) clearTimeout(savedTimer)
  savedTimer = setTimeout(() => pill.classList.remove('visible'), 1800)
}

async function render(): Promise<void> {
  const settings = await loadSettings()
  const auth = await loadAuth()

  setLocale(settings.language)
  applyTheme(settings.theme)

  root.replaceChildren()
  const shell = document.createElement('div')

  shell.className = 'opts-shell'

  // Header
  const header = document.createElement('header')

  header.className = 'opts-header'
  const headerLeft = document.createElement('div')

  headerLeft.className = 'opts-header-left'
  headerLeft.appendChild(createBrandWordmark(24))
  const h1 = document.createElement('h1')

  h1.textContent = t('optionsTitle')
  const sub = document.createElement('p')

  sub.textContent = t('optionsSubtitle')
  headerLeft.append(h1, sub)

  const savedPill = document.createElement('span')

  savedPill.id = 'opts-saved-pill'
  savedPill.className = 'opts-saved-pill'
  const chk = document.createElement('span')

  chk.className = 'mx-icon'
  chk.innerHTML = ICONS.check
  const savedTxt = document.createElement('span')

  savedTxt.textContent = t('saved')
  savedPill.append(chk, savedTxt)
  header.append(headerLeft, savedPill)
  shell.appendChild(header)

  // Section 1: Mexerica Account (sign in directly here if disconnected!)
  const accountSection = document.createElement('section')

  accountSection.className = 'opts-section'
  if (!auth) {
    mountMexericaAuthView({
      container: accountSection,
      serverUrl: settings.serverUrl,
      heading: t('connectTitle'),
      subtitle: t('connectSubtitle'),
      onAuthenticated: async () => {
        await render()
      },
    })
  } else {
    const title = document.createElement('h2')

    title.className = 'opts-section-title'
    title.textContent = t('accountLabel')

    const row = document.createElement('div')

    row.className = 'opts-account-row'
    const pill = document.createElement('div')

    pill.className = 'ob-account-pill'
    pill.style.flex = '1'
    const avatar = document.createElement('span')

    avatar.className = 'ob-avatar'
    avatar.textContent = initialsOf(auth)
    const meta = document.createElement('div')

    meta.className = 'ob-account-meta'
    const nameEl = document.createElement('div')

    nameEl.className = 'ob-account-name'
    nameEl.textContent = auth.user.name || auth.user.email
    const emailEl = document.createElement('div')

    emailEl.className = 'ob-account-email'
    emailEl.textContent =
      auth.serverUrl === DEFAULT_SERVER_URL
        ? auth.user.email
        : `${auth.user.email} · ${auth.serverUrl}`
    meta.append(nameEl, emailEl)
    pill.append(avatar, meta)

    const logoutBtn = document.createElement('button')

    logoutBtn.type = 'button'
    logoutBtn.className = 'mx-btn mx-btn-ghost mx-btn-sm'
    logoutBtn.textContent = t('signOut')
    logoutBtn.addEventListener('click', async () => {
      await saveAuth(null)
      await render()
    })

    row.append(pill, logoutBtn)
    accountSection.append(title, row)
  }
  shell.appendChild(accountSection)

  // Section 2: Browser control & Background tabs (tactile choice cards, instant save)
  const browserSection = document.createElement('section')

  browserSection.className = 'opts-section'
  const drvTitle = document.createElement('h2')

  drvTitle.className = 'opts-section-title'
  drvTitle.textContent = t('driverModeLabel')

  const drvGrid = document.createElement('div')

  drvGrid.className = 'opts-choice-grid'
  const driverChoices: { value: DriverMode; name: string; desc: string }[] = [
    { value: 'ask', name: t('driverAsk'), desc: t('driverAskDesc') },
    { value: 'auto', name: t('driverAuto'), desc: t('driverAutoDesc') },
    { value: 'read-only', name: t('driverReadOnly'), desc: t('driverReadOnlyDesc') },
  ]

  for (const item of driverChoices) {
    const btn = document.createElement('button')

    btn.type = 'button'
    btn.className = `opts-choice${settings.driverMode === item.value ? ' selected' : ''}`
    const n = document.createElement('span')

    n.className = 'opts-choice-name'
    n.textContent = item.name
    const d = document.createElement('span')

    d.className = 'opts-choice-desc'
    d.textContent = item.desc
    btn.append(n, d)
    btn.addEventListener('click', async () => {
      await saveSettings({ driverMode: item.value })
      drvGrid.querySelectorAll('.opts-choice').forEach((c) => c.classList.remove('selected'))
      btn.classList.add('selected')
      flashSaved()
    })
    drvGrid.appendChild(btn)
  }

  const bgTitle = document.createElement('h2')

  bgTitle.className = 'opts-section-title'
  bgTitle.textContent = t('bgModeLabel')

  const bgGrid = document.createElement('div')

  bgGrid.className = 'opts-choice-grid two-col'
  const bgChoices: { value: BackgroundMode; name: string; desc: string }[] = [
    { value: 'tab-group', name: t('bgGroup'), desc: t('bgGroupDesc') },
    { value: 'dedicated-window', name: t('bgWindow'), desc: t('bgWindowDesc') },
  ]

  for (const item of bgChoices) {
    const btn = document.createElement('button')

    btn.type = 'button'
    btn.className = `opts-choice${settings.backgroundMode === item.value ? ' selected' : ''}`
    const n = document.createElement('span')

    n.className = 'opts-choice-name'
    n.textContent = item.name
    const d = document.createElement('span')

    d.className = 'opts-choice-desc'
    d.textContent = item.desc
    btn.append(n, d)
    btn.addEventListener('click', async () => {
      await saveSettings({ backgroundMode: item.value })
      bgGrid.querySelectorAll('.opts-choice').forEach((c) => c.classList.remove('selected'))
      btn.classList.add('selected')
      flashSaved()
    })
    bgGrid.appendChild(btn)
  }

  browserSection.append(drvTitle, drvGrid, bgTitle, bgGrid)
  shell.append(
    createAccessSection(settings.browserAccess === true, () => void render()),
    browserSection,
  )

  // Section 3: Appearance, Language & Notifications
  const prefsSection = document.createElement('section')

  prefsSection.className = 'opts-section'
  const row2 = document.createElement('div')

  row2.className = 'opts-row-2'

  const themeField = document.createElement('div')

  themeField.className = 'opts-field'
  const themeLbl = document.createElement('label')

  themeLbl.className = 'mx-field-label'
  themeLbl.textContent = t('themeLabel')
  const themeSel = document.createElement('select')

  themeSel.className = 'opts-select'
  for (const [val, label] of [
    ['system', t('themeSystem')],
    ['light', t('themeLight')],
    ['dark', t('themeDark')],
  ] as const) {
    const opt = document.createElement('option')

    opt.value = val
    opt.textContent = label
    opt.selected = settings.theme === val
    themeSel.appendChild(opt)
  }
  themeSel.addEventListener('change', async () => {
    const theme = themeSel.value as ThemePref

    await saveSettings({ theme })
    applyTheme(theme)
    flashSaved()
  })
  themeField.append(themeLbl, themeSel)

  const langField = document.createElement('div')

  langField.className = 'opts-field'
  const langLbl = document.createElement('label')

  langLbl.className = 'mx-field-label'
  langLbl.textContent = t('langLabel')
  const langSel = document.createElement('select')

  langSel.className = 'opts-select'
  for (const [val, label] of [['auto', 'Auto'], ...LOCALE_OPTIONS] as const) {
    const opt = document.createElement('option')

    opt.value = val
    opt.textContent = label
    opt.selected = settings.language === val
    langSel.appendChild(opt)
  }
  langSel.addEventListener('change', async () => {
    const language = langSel.value as LanguagePref

    await saveSettings({ language })
    await render()
    flashSaved()
  })
  langField.append(langLbl, langSel)
  row2.append(themeField, langField)

  const switchRow = document.createElement('div')

  switchRow.className = 'opts-switch-row'
  const swCopy = document.createElement('div')

  swCopy.className = 'opts-switch-copy'
  const swLbl = document.createElement('span')

  swLbl.className = 'opts-switch-label'
  swLbl.textContent = t('notifyLabel')
  const swDesc = document.createElement('span')

  swDesc.className = 'opts-switch-desc'
  swDesc.textContent = t('notifyDesc')
  swCopy.append(swLbl, swDesc)

  const sw = document.createElement('label')

  sw.className = 'mx-switch'
  const swInput = document.createElement('input')

  swInput.type = 'checkbox'
  swInput.checked = settings.notifications
  const swTrack = document.createElement('span')

  swTrack.className = 'mx-switch-track'
  swInput.addEventListener('change', async () => {
    let enabled = swInput.checked

    if (enabled) {
      const granted = await chrome.permissions
        .request({ permissions: ['notifications'] })
        .catch(() => false)

      if (!granted) {
        enabled = false
        swInput.checked = false
      }
    }
    await saveSettings({ notifications: enabled })
    flashSaved()
  })
  sw.append(swInput, swTrack)
  switchRow.append(swCopy, sw)

  prefsSection.append(
    row2,
    switchRow,
    composerSendKeyRow(
      settings.composerSendKeyMode,
      navigator.userAgent.includes('Macintosh'),
      flashSaved,
    ),
  )
  shell.appendChild(prefsSection)

  // Section 4: X (Twitter) Mentions capture
  const xSection = document.createElement('section')

  xSection.className = 'opts-section'
  const xTitle = document.createElement('h2')

  xTitle.className = 'opts-section-title'
  xTitle.textContent = t('xMentionsTitle')

  const xSwitchRow = document.createElement('div')

  xSwitchRow.className = 'opts-switch-row'
  const xSwCopy = document.createElement('div')

  xSwCopy.className = 'opts-switch-copy'
  const xSwLbl = document.createElement('span')

  xSwLbl.className = 'opts-switch-label'
  xSwLbl.textContent = t('xMentionsEnableLabel')
  const xSwDesc = document.createElement('span')

  xSwDesc.className = 'opts-switch-desc'
  xSwDesc.textContent = t('xMentionsEnableDesc')
  xSwCopy.append(xSwLbl, xSwDesc)

  const xSw = document.createElement('label')

  xSw.className = 'mx-switch'
  const xSwInput = document.createElement('input')

  xSwInput.type = 'checkbox'
  xSwInput.checked = settings.xMentionsEnabled !== false
  const xSwTrack = document.createElement('span')

  xSwTrack.className = 'mx-switch-track'
  xSwInput.addEventListener('change', async () => {
    await saveSettings({ xMentionsEnabled: xSwInput.checked })
    flashSaved()
  })
  xSw.append(xSwInput, xSwTrack)
  xSwitchRow.append(xSwCopy, xSw)

  const xHandlesField = document.createElement('div')

  xHandlesField.className = 'opts-field'
  const xHandlesLbl = document.createElement('label')

  xHandlesLbl.className = 'mx-field-label'
  xHandlesLbl.textContent = t('xMentionsHandlesLabel')
  const xHandlesRow = document.createElement('div')

  xHandlesRow.className = 'opts-server-row'
  const xHandlesInput = document.createElement('input')

  xHandlesInput.type = 'text'
  xHandlesInput.className = 'mx-input mx-input-sm'
  xHandlesInput.placeholder = t('xMentionsHandlesHint')
  xHandlesInput.value = settings.xMentionsHandles || DEFAULT_X_HANDLES_SETTING
  const xHandlesSave = document.createElement('button')

  xHandlesSave.type = 'button'
  xHandlesSave.className = 'mx-btn mx-btn-secondary mx-btn-sm'
  xHandlesSave.textContent = t('save')
  xHandlesSave.addEventListener('click', async () => {
    await saveSettings({
      xMentionsHandles: xHandlesInput.value.trim() || DEFAULT_X_HANDLES_SETTING,
    })
    flashSaved()
  })
  xHandlesRow.append(xHandlesInput, xHandlesSave)
  xHandlesField.append(xHandlesLbl, xHandlesRow)

  const xBotField = document.createElement('div')

  xBotField.className = 'opts-field'
  const xBotLbl = document.createElement('label')

  xBotLbl.className = 'mx-field-label'
  xBotLbl.textContent = t('xMentionsBotLabel')
  let xBotTeamId = settings.lastTeamId ?? ''
  const selectedXBot = () =>
    (xBotTeamId ? settings.xMentionsBotByTeam?.[xBotTeamId] : undefined) ??
    settings.xMentionsBotSessionId ??
    ''

  const xBotSel = document.createElement('select')

  xBotSel.className = 'opts-select'
  const activeOpt = document.createElement('option')

  activeOpt.value = ''
  activeOpt.textContent = t('xMentionsBotActive')
  activeOpt.selected = !selectedXBot()
  xBotSel.appendChild(activeOpt)
  xBotSel.addEventListener('change', async () => {
    const picked = xBotSel.value || undefined
    const latest = await loadSettings()
    const nextByTeam = { ...(latest.xMentionsBotByTeam ?? {}) }

    if (xBotTeamId) {
      if (picked) nextByTeam[xBotTeamId] = picked
      else delete nextByTeam[xBotTeamId]
    }
    await saveSettings({
      xMentionsBotSessionId: picked,
      xMentionsBotByTeam: nextByTeam,
    })
    flashSaved()
  })
  xBotField.append(xBotLbl, xBotSel)

  if (auth) {
    void (async () => {
      try {
        const api = new MexericaClient(auth.serverUrl, auth.token, currentLocale())
        const teamList = await api.listTeams()
        const teamId =
          settings.lastTeamId && teamList.some((tm) => tm.id === settings.lastTeamId)
            ? settings.lastTeamId
            : teamList[0]?.id

        if (!teamId) return
        xBotTeamId = teamId
        const currentTarget =
          settings.xMentionsBotByTeam?.[teamId] ?? settings.xMentionsBotSessionId ?? ''
        const [bergaRes, botList] = await Promise.all([
          api.openBergaChat(teamId).catch(() => null),
          api.listBots(teamId).catch(() => []),
        ])

        activeOpt.selected = !currentTarget
        if (bergaRes && 'sessionId' in bergaRes) {
          const opt = document.createElement('option')

          opt.value = bergaRes.sessionId
          opt.textContent = `${t('bergaName')} (${t('bergaDesc')})`
          opt.selected = currentTarget === bergaRes.sessionId
          xBotSel.appendChild(opt)
        }
        for (const bot of botList) {
          const opt = document.createElement('option')

          opt.value = bot.sessionId
          opt.textContent = bot.title || bot.sessionId.slice(0, 8)
          opt.selected = currentTarget === bot.sessionId
          xBotSel.appendChild(opt)
        }
      } catch {
        // Offline or expired session; keep default option.
      }
    })()
  }

  const xLinkField = document.createElement('div')

  xLinkField.className = 'opts-field'
  const xLinkLbl = document.createElement('label')

  xLinkLbl.className = 'mx-field-label'
  xLinkLbl.textContent = t('xLinkLabel')
  const xLinkDesc = document.createElement('span')

  xLinkDesc.className = 'opts-switch-desc'
  xLinkDesc.textContent = t('xLinkDesc')
  const xLinkRow = document.createElement('div')

  xLinkRow.className = 'opts-server-row'
  const xLinkStatus = document.createElement('span')

  xLinkStatus.className = 'opts-switch-desc'
  const xLinkBtn = document.createElement('button')

  xLinkBtn.type = 'button'
  xLinkBtn.className = 'mx-btn mx-btn-secondary mx-btn-sm'
  xLinkBtn.hidden = true
  xLinkRow.append(xLinkStatus, xLinkBtn)
  xLinkField.append(xLinkLbl, xLinkDesc, xLinkRow)

  if (auth) {
    const api = new MexericaClient(auth.serverUrl, auth.token, currentLocale())
    let linked = false
    const showLink = async () => {
      try {
        if (!(await api.xBotAcksAvailable())) {
          xLinkStatus.textContent = t('xLinkUnavailable')
          xLinkBtn.hidden = true

          return
        }
        const link = await api.xAccountLink()

        linked = link.linked
        xLinkStatus.textContent =
          link.linked && link.username
            ? t('xLinkLinked', { username: link.username })
            : t('xLinkNone')
        xLinkBtn.textContent = link.linked ? t('xLinkDisconnect') : t('xLinkConnect')
        xLinkBtn.hidden = false
      } catch {
        xLinkStatus.textContent = t('xLinkUnavailable')
        xLinkBtn.hidden = true
      }
    }

    xLinkBtn.addEventListener('click', async () => {
      try {
        if (linked) {
          await api.unlinkXAccount()
          await showLink()
        } else {
          await chrome.tabs.create({ url: await api.startXAccountLink() })
        }
      } catch {
        await showLink()
      }
    })
    window.addEventListener('focus', () => void showLink())
    void showLink()
  }

  xSection.append(xTitle, xSwitchRow, xHandlesField, xBotField, xLinkField)
  shell.appendChild(xSection)

  // Tucked-away Self-host Server disclosure (hidden unless expanded)
  const serverDisc = document.createElement('details')

  serverDisc.className = 'opts-disclosure'
  if (settings.serverUrl !== DEFAULT_SERVER_URL) serverDisc.open = true
  const srvSum = document.createElement('summary')

  srvSum.textContent = t('customServerToggle')
  const srvBody = document.createElement('div')

  srvBody.className = 'opts-disclosure-body'
  const srvRow = document.createElement('div')

  srvRow.className = 'opts-server-row'
  const srvInput = document.createElement('input')

  srvInput.type = 'url'
  srvInput.className = 'mx-input mx-input-sm'
  srvInput.placeholder = t('serverPlaceholder')
  srvInput.value = settings.serverUrl
  const srvSave = document.createElement('button')

  srvSave.type = 'button'
  srvSave.className = 'mx-btn mx-btn-secondary mx-btn-sm'
  srvSave.textContent = t('save')
  srvSave.addEventListener('click', async () => {
    const normalized = normalizeServerUrl(srvInput.value)

    if (!normalized) return
    await saveSettings({ serverUrl: normalized })
    flashSaved()
  })
  srvRow.append(srvInput, srvSave)
  srvBody.appendChild(srvRow)
  serverDisc.append(srvSum, srvBody)
  shell.appendChild(serverDisc)

  // Tucked-away Diagnostics disclosure (hidden unless expanded)
  const diagDisc = document.createElement('details')

  diagDisc.className = 'opts-disclosure'
  const diagSum = document.createElement('summary')

  diagSum.textContent = t('diagnosticsTitle')
  const diagBody = document.createElement('div')

  diagBody.className = 'opts-disclosure-body'
  const pre = document.createElement('pre')

  pre.id = 'diag-pre'
  pre.className = 'opts-diag-pre'
  const copyBtn = document.createElement('button')

  copyBtn.type = 'button'
  copyBtn.className = 'mx-btn mx-btn-ghost mx-btn-sm'
  copyBtn.style.alignSelf = 'flex-start'
  copyBtn.textContent = t('copyDiagnostics')
  copyBtn.addEventListener('click', async () => {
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
    copyBtn.textContent = t('copied')
    setTimeout(() => {
      copyBtn.textContent = t('copyDiagnostics')
    }, 1800)
  })
  diagBody.append(pre, copyBtn)
  diagDisc.append(diagSum, diagBody)
  shell.appendChild(diagDisc)
  shell.appendChild(createAboutSection())

  root.appendChild(shell)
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
