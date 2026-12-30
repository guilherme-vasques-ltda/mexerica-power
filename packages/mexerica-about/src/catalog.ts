const site = 'https://mexerica.app'
const docs = 'https://docs.mexerica.app'
const source = 'https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main'

export const aboutDocsLanguages = [
  'bn',
  'de',
  'en',
  'es-ar',
  'fr',
  'gn',
  'hi',
  'it',
  'pl',
  'pt-br',
  'pt-pt',
  'ru',
  'uk',
  'ur',
] as const

export const aboutWebsitePaths = {
  en: {
    website: '/',
    terms: '/terms/',
    privacy: '/privacy/',
    security: '/security/',
    subprocessors: '/subprocessors/',
    support: '/support/',
    download: '/download/',
  },
  pt: {
    website: '/pt/',
    terms: '/termos/',
    privacy: '/privacidade/',
    security: '/seguranca/',
    subprocessors: '/subprocessadores/',
    support: '/suporte/',
    download: '/pt/download/',
  },
  es: {
    website: '/es/',
    terms: '/es/terms/',
    privacy: '/es/privacy/',
    security: '/es/security/',
    subprocessors: '/es/subprocessors/',
    support: '/es/support/',
    download: '/es/download/',
  },
} as const

export const aboutLinks = [
  { id: 'documentation', group: 'help', href: `${docs}/en/introduction` },
  { id: 'website', group: 'help', href: site },
  { id: 'support', group: 'help', href: site },
  { id: 'terms', group: 'legal', href: site },
  { id: 'privacy', group: 'legal', href: site },
  { id: 'security', group: 'legal', href: site },
  { id: 'subprocessors', group: 'legal', href: site },
  { id: 'license', group: 'legal', href: `${source}/LICENSE` },
  { id: 'notices', group: 'legal', href: `${source}/NOTICE` },
  { id: 'artLicense', group: 'legal', href: `${source}/brand/LICENCA-DA-ARTE.md` },
  { id: 'desktopDownload', group: 'downloads', href: site },
  { id: 'iosBeta', group: 'downloads', href: site },
  {
    id: 'chromeStore',
    group: 'downloads',
    href: 'https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf',
  },
] as const

export type AboutLinkId = (typeof aboutLinks)[number]['id']
export type AboutLink = {
  id: AboutLinkId
  group: (typeof aboutLinks)[number]['group']
  href: string
}

export function getAboutLinks(locale: string): AboutLink[] {
  const tag = locale.toLowerCase().replaceAll('_', '-')
  const [language, region] = tag.split('-')
  const website = aboutWebsitePaths[language === 'pt' || language === 'es' ? language : 'en']
  const preferredDocs =
    language === 'pt'
      ? region === 'pt'
        ? 'pt-pt'
        : 'pt-br'
      : language === 'es'
        ? 'es-ar'
        : language
  const docsLanguage = aboutDocsLanguages.find((code) => code === preferredDocs) ?? 'en'

  return aboutLinks.map(({ id, group, href }) => {
    switch (id) {
      case 'documentation':
        return { id, group, href: `${docs}/${docsLanguage}/introduction` }
      case 'website':
      case 'support':
      case 'terms':
      case 'privacy':
      case 'security':
      case 'subprocessors':
        return { id, group, href: site + website[id] }
      case 'desktopDownload':
        return { id, group, href: site + website.download }
      case 'iosBeta':
        return { id, group, href: `${site}${website.download}#iphone` }
      default:
        return { id, group, href }
    }
  })
}
