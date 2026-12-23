import { t } from './i18n'
import { answerBrowserAccess } from './storage'

/** Saves the yes. Chrome also asks about downloads, which tells where a file was saved. */
export async function allowBrowserAccess(): Promise<void> {
  const downloads = chrome.permissions.request({ permissions: ['downloads'] }).catch(() => false)

  await answerBrowserAccess(true)
  await downloads
}

type TermKey = 'accessBody' | 'accessAccounts' | 'accessAsks' | 'accessRemove'

function accessTerms(keys: TermKey[]): HTMLElement[] {
  return keys.map((key) => {
    const line = document.createElement('p')

    line.className = 'action-card-detail'
    line.textContent = t(key)

    return line
  })
}

export function createAccessCard(): HTMLElement {
  const card = document.createElement('section')

  card.className = 'action-card access-card'
  card.setAttribute('aria-labelledby', 'access-card-title')
  const title = document.createElement('h2')

  title.id = 'access-card-title'
  title.className = 'action-card-title'
  title.textContent = t('accessTitle')
  const buttons = document.createElement('div')

  buttons.className = 'action-card-btns'
  const later = document.createElement('button')

  later.type = 'button'
  later.className = 'mx-btn mx-btn-secondary mx-btn-sm'
  later.textContent = t('accessLater')
  later.addEventListener('click', () => void answerBrowserAccess(false))
  const allow = document.createElement('button')

  allow.type = 'button'
  allow.className = 'mx-btn mx-btn-primary mx-btn-sm'
  allow.textContent = t('accessAllow')
  allow.addEventListener('click', () => void allowBrowserAccess())
  buttons.append(later, allow)
  card.append(
    title,
    ...accessTerms(['accessBody', 'accessAccounts', 'accessAsks', 'accessRemove']),
    buttons,
  )

  return card
}

/** The Settings section: what is allowed now, and the button that changes it. */
export function createAccessSection(allowed: boolean, onChange: () => void): HTMLElement {
  const section = document.createElement('section')

  section.id = 'browser-access'
  section.className = 'opts-section'
  const title = document.createElement('h2')

  title.className = 'opts-section-title'
  title.textContent = t('accessSection')
  const state = document.createElement('p')

  state.className = 'action-card-title access-state'
  state.setAttribute('role', 'status')
  state.textContent = t(allowed ? 'accessOn' : 'accessOff')
  const button = document.createElement('button')

  button.type = 'button'
  button.className = `mx-btn ${allowed ? 'mx-btn-secondary' : 'mx-btn-primary'} access-toggle`
  button.textContent = t(allowed ? 'accessTurnOff' : 'accessAllow')
  button.addEventListener('click', () => {
    void (allowed ? answerBrowserAccess(false) : allowBrowserAccess()).then(onChange)
  })
  section.append(
    title,
    state,
    ...accessTerms(['accessBody', 'accessAccounts', 'accessAsks']),
    button,
  )

  return section
}
