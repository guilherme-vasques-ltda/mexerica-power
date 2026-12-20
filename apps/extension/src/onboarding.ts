// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mountMexericaAuthView } from './shared/auth-view'
import { setLocale, t } from './shared/i18n'
import { createBrandWordmark, ICONS } from './shared/icons'
import { applyTheme, loadAuth, loadSettings, markOnboarded } from './shared/storage'

import type { StoredAuth } from './shared/storage'

const root = document.getElementById('root') as HTMLElement

function initialsOf(auth: StoredAuth): string {
  const source = auth.user.name?.trim() || auth.user.email
  const parts = source.split(/[\s@._-]+/).filter(Boolean)

  return ((parts[0]?.[0] ?? 'M') + (parts[1]?.[0] ?? '')).toUpperCase()
}

async function render(): Promise<void> {
  const settings = await loadSettings()
  const auth = await loadAuth()

  setLocale(settings.language)
  applyTheme(settings.theme)

  root.replaceChildren()
  const shell = document.createElement('div')

  shell.className = 'ob-shell'

  // Left editorial column: brand lockup, mascot, clear headline, 3 concise capabilities.
  const story = document.createElement('section')

  story.className = 'ob-story'

  const brandRow = document.createElement('div')

  brandRow.className = 'ob-brand-row'
  const mascot = document.createElement('img')

  mascot.src = 'brand/mascote.png'
  mascot.alt = ''
  mascot.className = 'ob-mascot'
  brandRow.append(mascot, createBrandWordmark(32))

  const h1 = document.createElement('h1')

  h1.className = 'ob-hero-title'
  h1.textContent = t('onboardingHeroTitle')

  const lead = document.createElement('p')

  lead.className = 'ob-hero-lead'
  lead.textContent = t('onboardingHeroLead')

  const features = document.createElement('div')

  features.className = 'ob-features'
  const items: { icon: string; title: string; desc: string }[] = [
    {
      icon: ICONS.sidebar,
      title: t('onboardingFeat1Title'),
      desc: t('onboardingFeat1Desc'),
    },
    {
      icon: ICONS.crosshair,
      title: t('onboardingFeat2Title'),
      desc: t('onboardingFeat2Desc'),
    },
    {
      icon: ICONS.shield,
      title: t('onboardingFeat3Title'),
      desc: t('onboardingFeat3Desc'),
    },
  ]

  for (const item of items) {
    const row = document.createElement('div')

    row.className = 'ob-feat'
    const iconBox = document.createElement('div')

    iconBox.className = 'ob-feat-icon'
    iconBox.innerHTML = item.icon
    const copy = document.createElement('div')
    const title = document.createElement('h3')

    title.className = 'ob-feat-title'
    title.textContent = item.title
    const desc = document.createElement('p')

    desc.className = 'ob-feat-desc'
    desc.textContent = item.desc
    copy.append(title, desc)
    row.append(iconBox, copy)
    features.appendChild(row)
  }

  story.append(brandRow, h1, lead, features)

  // Right sheet: direct Mexerica account sign-in (or immediate ready state once connected).
  const sheet = document.createElement('section')

  sheet.className = 'ob-sheet'

  if (!auth) {
    mountMexericaAuthView({
      container: sheet,
      serverUrl: settings.serverUrl,
      heading: t('connectTitle'),
      subtitle: t('connectSubtitle'),
      onAuthenticated: async () => {
        await markOnboarded()
        await render()
      },
    })
  } else {
    await markOnboarded()
    const ready = document.createElement('div')

    ready.className = 'ob-ready'

    const badge = document.createElement('div')

    badge.className = 'ob-ready-badge'
    const chk = document.createElement('span')

    chk.className = 'mx-icon'
    chk.innerHTML = ICONS.check
    const badgeTxt = document.createElement('span')

    badgeTxt.textContent = t('accountLabel')
    badge.append(chk, badgeTxt)

    const readyTitle = document.createElement('h2')

    readyTitle.className = 'ob-ready-title'
    readyTitle.textContent = t('onboardingReadyTitle')

    const readyBody = document.createElement('p')

    readyBody.className = 'ob-ready-body'
    readyBody.textContent = t('onboardingReadyBody')

    const pill = document.createElement('div')

    pill.className = 'ob-account-pill'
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
    emailEl.textContent = auth.user.email
    meta.append(nameEl, emailEl)
    pill.append(avatar, meta)

    const tip = document.createElement('div')

    tip.className = 'ob-pin-tip'
    tip.textContent = t('onboardingPinTip')

    const optsBtn = document.createElement('button')

    optsBtn.type = 'button'
    optsBtn.className = 'mx-btn mx-btn-secondary mx-full'
    optsBtn.textContent = t('onboardingOpenSettings')
    optsBtn.addEventListener('click', () => {
      void chrome.runtime.openOptionsPage()
    })

    ready.append(badge, readyTitle, readyBody, pill, tip, optsBtn)
    sheet.appendChild(ready)
  }

  shell.append(story, sheet)
  root.appendChild(shell)
}

chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== 'local') return
  if (changes['mexerica.auth']) {
    void render()

    return
  }
  if (changes['mexerica.settings']?.newValue) {
    const next = changes['mexerica.settings'].newValue as {
      theme?: 'system' | 'light' | 'dark'
      language?: import('./shared/storage').LanguagePref
    }
    const prev = changes['mexerica.settings'].oldValue as {
      language?: import('./shared/storage').LanguagePref
    } | null

    if (next.theme) applyTheme(next.theme)
    // Only re-render when language actually changed; never destroy an active OTP/MFA form on serverUrl save.
    if (prev?.language && next.language && prev.language !== next.language) {
      void render()
    }
  }
})

void render()
