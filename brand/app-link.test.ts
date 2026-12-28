import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { appLink, isPublicAppLink, publicScheme } from '../apps/backend/src/mexerica/app-link.ts'

import desktop from './desktop-builder.mjs'

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

test('the public scheme never accepts Nuphos or browser callbacks as a Mexerica link', () => {
  assert.equal(publicScheme, 'mexerica')
  assert.equal(isPublicAppLink(appLink('github-callback')), true)
  assert.equal(isPublicAppLink('nuphos://github-callback'), false)
  assert.equal(isPublicAppLink('https://github-callback'), false)
  assert.equal(isPublicAppLink('not a URL'), false)
})

test('installer, native clients and the pairing image agree on the public scheme', () => {
  const build = JSON.parse(read('apps/desktop/package.json')).build

  assert.equal(build.protocols, undefined)
  assert.deepEqual(
    desktop.protocols.flatMap((protocol) => protocol.schemes),
    [publicScheme],
  )
  assert.deepEqual(build.mac.protocols[0].schemes, ['http', 'https'])

  const gradle = read('apps/android/app/build.gradle.kts')
  const manifest = read('apps/android/app/src/main/AndroidManifest.xml')
  assert.match(gradle, /manifestPlaceholders\["mexericaScheme"\] = publicScheme/u)
  assert.match(gradle, /identity\["publicScheme"\]/u)
  assert.match(manifest, /android:scheme="\$\{mexericaScheme\}"/u)

  const ios = read('apps/ios/nuphos-ios/Info.plist')
  const swift = read('apps/ios/nuphos-ios/Services/NuphosWeb.swift')
  const iosLinks = read('apps/ios/nuphos-ios/Services/Chat/AppLink.swift')
  assert.ok(ios.includes(`<string>${publicScheme}</string>`))
  assert.ok(swift.includes(`static let callbackScheme = "${publicScheme}"`))
  assert.ok(iosLinks.includes(`url.scheme == "${publicScheme}"`))
  // Pairing a computer now goes through `--join`; any app-link template the image sets uses ours.
  const imageSchemes = [
    ...read('apps/runtime/image/Dockerfile').matchAll(/_URL_TEMPLATE="([a-z][\w+.-]*):\/\//gu),
  ].map(([, scheme]) => scheme)
  assert.deepEqual(
    imageSchemes.filter((scheme) => scheme !== 'http' && scheme !== 'https'),
    imageSchemes.filter((scheme) => scheme === publicScheme),
  )
})

// Old chat messages still carry `nuphos://` entity links; the mobile apps read both schemes.
const LEGACY_ENTITY_LINKS = [
  'url.startsWith("nuphos://") -> url.removePrefix("nuphos://")',
  'if ("mexerica://" in text || "nuphos://" in text)',
  'guard text.contains("mexerica://") || text.contains("nuphos://")',
  'guard url.scheme == "mexerica" || url.scheme == "nuphos",',
]

test('production sources do not reintroduce public Nuphos link literals', () => {
  const paths = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      'apps/backend/src',
      'apps/desktop/electron',
      'apps/desktop/src',
      'apps/desktop/package.json',
      'apps/android/app/src/main',
      'apps/ios/nuphos-ios',
      'apps/runtime/image',
    ],
    { cwd: fileURLToPath(root), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  const residual = paths
    .split('\0')
    .filter(
      (path) =>
        /\.(?:[cm]?[jt]sx?|json|kt|swift|plist|xml)$/u.test(path) && !/\.test\./u.test(path),
    )
    .filter((path) =>
      read(path)
        .split('\n')
        .some((line) => {
          if (/^\s*(?:\/\/|\/\*|\*|<!--)/u.test(line)) return false

          return (
            /nuphos:\/\/|scheme="nuphos"|(?:scheme|[Pp]rotocol)\s*[!=]==?\s*["']nuphos:?["']|<string>nuphos<\/string>/u.test(
              line,
            ) &&
            !line.includes("url.protocol === 'zeabur-atlas:' || url.protocol === 'nuphos:'") &&
            !LEGACY_ENTITY_LINKS.some((legacy) => line.includes(legacy))
          )
        }),
    )

  assert.deepEqual(residual, [])
})
