import { createHash } from 'node:crypto'

export const baselinePath = 'scripts/mexerica/visible-brand-baseline.json'
export const historicalWord = /(?<![\w.-])Nuphos(?![\w-]|\.\w)/g
export const historicalCli = /(?<![\w./:-])nuphos(?= (?:update|vault)\b)/g
const productWord = /(?<![a-z0-9_./-])nuphos(?![a-z0-9_-]|\.[a-z0-9])/i
const historicalHost = /(?:^|\.)nuphos\.ai$/i
const pathParts =
  /(?:^|\/)(?:node_modules|dist|build|coverage|DerivedData|vendor|__tests__|__fixtures__|fixtures)(?:\/|$)/
const testFile = /\.(?:test|spec|stories)\./
const legalFile = /(?:^|\/)(?:notice|license|trademark|readme)(?:\.|$)/i
const desktopRoot = /^apps\/desktop\/(?:src\/|public\/|electron\/|index\.html$|package\.json$)/
const androidRoot =
  /^apps\/android\/(?:app\/src\/(?!test[^/]*\/|androidTest[^/]*\/)[^/]+\/|mexerica\/res\/|app\/build\.gradle\.kts$)/
const iosRoot = /^apps\/ios\/(?!tests\/|UITests\/|[^/]*Tests\/|app-store\/|docs\/|runtime\/)[^/]+\//
const backendRoot = /^apps\/backend\/src\//
const retiredArtwork =
  /(?:nuphos[-_ ]?(?:icon|mark|lockup|banner|logo)|(?:download-app-store|download-macos|follow-x|join-discord)\.svg|get-it-on-google-play\.png|app-icons\/[a-f]\d?\.png)/i
const artworkFile = /\.(?:png|svg|jpe?g|ico|icns|webp|gif|pdf|avif)$/i

const appCatalog = 'apps/ios/nuphos-ios/Assets.xcassets/'
const widgetCatalog = 'apps/ios/NuphosWidgets/Assets.xcassets/'
const androidMainArtwork = 'apps/android/app/src/main/res/'
const androidBrandArtwork = 'apps/android/mexerica/res/'
const markIndex = '8d529f732749539839b691e0acbbc7fa7cfb2f8d629f9bf7294dc0072e2bf39d'
const assetHashes = new Map([
  [
    `${androidMainArtwork}drawable-nodpi/nuphos_icon.png`,
    '6fbdba47a7ddf9484235b2eef8f8ee29b813faa2658b01e9a1687f85489cf6a8',
  ],
  [
    `${androidMainArtwork}drawable-nodpi/nuphos_lockup.png`,
    '43f9859cda43551e2faed0423c51a3e61977c5effcc68fba10f127b1abfeadf3',
  ],
  [
    `${androidMainArtwork}drawable-night-nodpi/nuphos_lockup.png`,
    'db31efef8081de2dd8c96b3a5e134e0dd34f65cde37bccea37a4c1df2fde71f7',
  ],
  [
    `${androidBrandArtwork}drawable-nodpi/nuphos_icon.png`,
    '7fb62ba067420951018351ab7cddcc77f09a0f57593fe948079a780507953106',
  ],
  [
    `${androidBrandArtwork}drawable-nodpi/nuphos_lockup.png`,
    '30a4ef50d034a42749133481b0f0ac7f7df6b2c4a057aef6355c2c29e8ca32a8',
  ],
  [
    `${androidBrandArtwork}drawable-night-nodpi/nuphos_lockup.png`,
    'cc983d1c1548a23a1937a4974affc406022ba4d0bf5da906164ca8e6fc0d866d',
  ],
  [
    'apps/desktop/public/nuphos-icon.png',
    '4f1a0c73d4a031329d98aae7a61aa9a515f3eb1f7cce7138fe5d0952255527a4',
  ],
  [
    `${appCatalog}NuphosMark.imageset/icon.png`,
    'ec65d0bc0d242e232af69dc76241709bdb4daa46a496264b002e0d44e9c7e2c2',
  ],
  [
    `${widgetCatalog}NuphosMark.imageset/icon.png`,
    '654b994e797549afc587637b6087d90dcfe69e237b30433aff86d3d8214ca902',
  ],
  [`${appCatalog}NuphosMark.imageset/Contents.json`, markIndex],
  [`${widgetCatalog}NuphosMark.imageset/Contents.json`, markIndex],
  [
    `${appCatalog}NuphosLockup.imageset/Contents.json`,
    'a6a3ca85ca113a197aee9c780bf281293ab1543530b2c0490793dc9d8f56c21b',
  ],
  [
    `${appCatalog}NuphosLockup.imageset/lockup-light.png`,
    '647f9368d30d8d530286f3f440432434b1efbbc6b5c34d06006a20956632ef25',
  ],
  [
    `${appCatalog}NuphosLockup.imageset/lockup-dark.png`,
    'f8941462a27f3281991aec744cb45aa8cade05c3e7e01ef4628b51ea9fca8308',
  ],
])

export const sha256 = (value) => createHash('sha256').update(value).digest('hex')

export function classifyPath(path) {
  if (pathParts.test(path) || testFile.test(path) || legalFile.test(path)) return null
  if (assetHashes.has(path)) return 'verified-asset'
  const desktop = desktopRoot.test(path)
  const android = androidRoot.test(path)
  const ios = iosRoot.test(path)
  const backend = backendRoot.test(path)

  if (!desktop && !android && !ios && !backend && !path.startsWith('assets/')) return null
  if (retiredArtwork.test(path) && artworkFile.test(path)) return 'retired-asset'
  if (path.startsWith('assets/')) return null
  if (path === 'apps/backend/src/generated/api/openapi.json') return null
  if (desktop && /^(?:apps\/desktop\/src\/i18n\/locales\/)/.test(path) && path.endsWith('.json'))
    return 'locale'
  if ((desktop || backend) && /\.[cm]?[jt]sx?$/.test(path)) return 'typescript'
  if (android && /\.(?:kt|kts|java)$/.test(path)) return 'android-code'
  if (ios && /\.(?:swift|m|mm|strings|pbxproj)$/.test(path)) return 'ios-code'
  if (/\.(?:xml|plist|entitlements|stringsdict|storyboard|xib)$/.test(path)) return 'xml'
  if (/\.(?:html?|mjml|hbs|svg|s?css|txt)$/.test(path)) return 'markup'
  if (/\.(?:json|xcstrings|webmanifest)$/.test(path)) return 'json'

  return null
}

export function assetFinding(path, kind, bytes) {
  if (kind === 'verified-asset' && bytes && sha256(bytes) === assetHashes.get(path)) return null

  return {
    path,
    rule: 'VB003',
    context: 'artwork',
    value:
      kind === 'verified-asset' ? 'Unverified compatibility artwork' : 'Retired asset filename',
    line: 1,
    column: 1,
  }
}

export function isVerifiedImage(path, value) {
  return (
    (value === 'NuphosMark' && /^apps\/ios\/(?:nuphos-ios|NuphosWidgets|Shared)\//.test(path)) ||
    (value === 'NuphosLockup' && path.startsWith('apps/ios/nuphos-ios/'))
  )
}

const entities = {
  amp: '&',
  apos: "'",
  lt: '<',
  gt: '>',
  quot: '"',
  period: '.',
  colon: ':',
  sol: '/',
  commat: '@',
  nbsp: ' ',
}

export function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (original, entity) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? original
    const code = /^#x/i.test(entity)
      ? Number.parseInt(entity.slice(2), 16)
      : Number(entity.slice(1))

    return code <= 0x10ffff ? String.fromCodePoint(code) : original
  })
}

function decodePercent(value) {
  return value.replace(/(?:%[\da-f]{2})+/gi, (encoded) => {
    try {
      return decodeURIComponent(encoded)
    } catch {
      return encoded
    }
  })
}

export function hasHistoricalDestination(value) {
  const decoded = decodePercent(decodeEntities(value))
  let inherited = false
  const plain = decoded.replace(/(?:https?:)?\/\/[^\s"'<>()[\]{}]+/gi, (candidate) => {
    const absolute = candidate.startsWith('//') ? `https:${candidate}` : candidate
    const host = URL.parse(absolute)?.hostname.replace(/\.$/, '')

    inherited ||= Boolean(host && historicalHost.test(host))

    return ' '
  })

  if (inherited) return true
  for (const [candidate] of plain.matchAll(/[a-z\d.-]+/gi)) {
    if (historicalHost.test(candidate.replace(/\.$/, ''))) return true
  }

  return /(?:github\.com[/:]nuphos\/|ghcr\.io\/nuphos\/|(?:^|[\s"'/:])nuphos\.(?:s3[.-][\w.-]+\.amazonaws\.com|r2\.dev)\b)/i.test(
    decoded,
  )
}

const fields = new Set(
  'accessibilitylabel action alt aria-label aria-description body buttontext caption contentdescription description displayname error fallback helpertext href html icon label link message name placeholder poster sendername src srcset subject subtitle summary text title tooltip url'.split(
    ' ',
  ),
)

export const isPresentationField = (name) => fields.has(name?.toLowerCase())

export function classifyCandidate(candidate) {
  const value = decodeEntities(candidate.value).replaceAll('\r\n', '\n').trim()

  if (!value) return null
  if (candidate.asset && retiredArtwork.test(decodePercent(value))) return { rule: 'VB003', value }
  if (candidate.destination && hasHistoricalDestination(value)) return { rule: 'VB002', value }
  if (!candidate.copy) return null

  const shown = candidate.transform ? candidate.transform(value) : value
  const bare = shown
    .replace(/\{[\w.-]+\}|\btag:nuphos\b|\bnuphos_ask\b|(?<![\w.:/])\/nuphos(?=\s|$|[`'"])/gi, '')
    .replace(/(?<![\w./:-])nuphos(?= (?:agent|login)\b)/g, '')
    .replace(/\bnuphos:\/\/\b|^nuphos:\/\/$|\bnuphos:(?:team|bot-template):(?:\{\}|[\w-]+)/g, '')

  if (
    candidate.context.startsWith('JSX.') &&
    candidate.context.endsWith('.@placeholder') &&
    /(?:\bnuphos-webhook\b|\/(?:nuphos|nuphosconnector)$|^nuphos-readonly$)/i.test(bare)
  )
    return { rule: 'VB001', value }

  if (!productWord.test(bare) && !candidate.directIdentifier) return null
  if (!productWord.test(bare) && !/^(?:nuphos[\w.-]*|ai\.nuphos\.[\w.]+)$/i.test(bare)) return null
  if (/^(?:notnuphos\.ai|nuphos\.ai\.[\w.-]+)$/i.test(bare)) return null

  return { rule: candidate.backend ? 'VB004' : 'VB001', value }
}

export function desktopBrand(value) {
  return value.replace(historicalWord, 'Mexerica').replace(historicalCli, 'mexerica')
}

export function androidBrand(value) {
  return value.replace(historicalWord, 'Mexerica').replaceAll('nuphos.ai', 'mexerica.app')
}

export function locate(source, offset) {
  const prefix = source.slice(0, offset)

  return { line: prefix.split('\n').length, column: offset - prefix.lastIndexOf('\n') }
}
