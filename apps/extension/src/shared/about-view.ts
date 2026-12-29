import { copyExtensionAboutVersion, EXTENSION_UPDATE_LINK, extensionAbout } from './about'
import { currentLocale, t } from './i18n'

import type { MessageKey } from './i18n'
import type { AboutLink, AboutLinkId } from '../../../../packages/mexerica-about/src/catalog'

const LABELS: Partial<Record<AboutLinkId, MessageKey>> = {
  documentation: 'aboutLinkDocumentation',
  website: 'aboutLinkWebsite',
  support: 'aboutLinkSupport',
  terms: 'aboutLinkTerms',
  privacy: 'aboutLinkPrivacy',
  security: 'aboutLinkSecurity',
  subprocessors: 'aboutLinkSubprocessors',
  license: 'aboutLinkLicense',
  notices: 'aboutLinkNotices',
  artLicense: 'aboutLinkArtLicense',
  desktopDownload: 'aboutLinkDesktopDownload',
  iosBeta: 'aboutLinkIosBeta',
}

const GROUPS: ReadonlyArray<readonly [AboutLink['group'], MessageKey]> = [
  ['help', 'aboutHelp'],
  ['legal', 'aboutPolicies'],
  ['downloads', 'aboutDownloads'],
]

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag)

  if (className) node.className = className
  if (text) node.textContent = text

  return node
}

function linkTo(href: string, label: string, note?: string, className = 'opts-about-link') {
  const anchor = element('a', className)

  anchor.href = href
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  const copy = element('span', 'opts-switch-copy')

  copy.append(element('span', 'opts-switch-label', label))
  if (note) copy.append(element('span', 'opts-switch-desc', note))
  anchor.append(copy, element('span', 'opts-about-arrow', '↗'))
  anchor.lastElementChild?.setAttribute('aria-hidden', 'true')
  anchor.append(element('span', 'mx-sr-only', t('aboutOpensInBrowser')))

  return anchor
}

function versionRow(version: string | null, updateHref: string | undefined) {
  const row = element('div', 'opts-account-row')
  const copy = element('div', 'opts-switch-copy')
  const status = element('span', 'opts-switch-desc')

  status.setAttribute('role', 'status')
  copy.append(element('span', 'opts-switch-desc', t('aboutVersion')))
  const value = element(
    'span',
    'opts-switch-label opts-about-version',
    version ?? t('aboutVersionUnavailable'),
  )

  copy.append(value, status)
  const actions = element('div', 'opts-about-actions')

  if (version) {
    const button = element('button', 'mx-btn mx-btn-secondary mx-btn-sm', t('aboutCopyVersion'))

    button.type = 'button'
    button.addEventListener('click', async () => {
      const result = await copyExtensionAboutVersion(version)

      status.textContent = result === 'done' ? t('aboutVersionCopied') : t('aboutCopyFailed')
    })
    actions.append(button)
  }
  if (updateHref) {
    actions.append(
      linkTo(updateHref, t('aboutCheckUpdates'), undefined, 'mx-btn mx-btn-secondary mx-btn-sm'),
    )
  }
  row.append(copy, actions)

  return row
}

/** The options page's About: version, help, policies and official downloads, nothing from the account. */
export function createAboutSection(about = extensionAbout(currentLocale())): HTMLElement {
  const section = element('section', 'opts-section')
  const title = element('h2', 'opts-section-title', t('aboutTitle'))

  title.id = 'opts-about-title'
  section.setAttribute('aria-labelledby', title.id)
  const update = about.links.find((link) => link.id === about.updateLink)

  section.append(title, versionRow(about.version, update?.href))
  for (const [group, heading] of GROUPS) {
    const list = element('div', 'opts-about-group')

    list.append(element('h3', 'opts-switch-desc', t(heading)))
    for (const link of about.links) {
      const label = LABELS[link.id]

      if (link.group !== group || link.id === EXTENSION_UPDATE_LINK || !label) continue
      list.append(
        linkTo(link.href, t(label), link.id === 'iosBeta' ? t('aboutIosBetaNote') : undefined),
      )
    }
    if (group === 'legal') list.append(element('p', 'opts-switch-desc', t('aboutPolicyNote')))
    section.append(list)
  }

  return section
}
