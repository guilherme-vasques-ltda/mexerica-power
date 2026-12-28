#!/usr/bin/env node
// Publishes a Desktop or CLI release to the download site (download.mexerica.app,
// an R2 bucket that is public only for reading). Run from apps/desktop:
//
//   node scripts/mexerica/publicar-downloads.mjs desktop release
//   node scripts/mexerica/publicar-downloads.mjs desktop-files release   (no key: files only, feeds untouched)
//   node scripts/mexerica/publicar-downloads.mjs desktop-feeds-backup <folder>   (saves the live feeds and .sig)
//   node scripts/mexerica/publicar-downloads.mjs cli <folder with nuphos-*.tar.gz> <X.Y.Z>
//   node scripts/mexerica/publicar-downloads.mjs whatsapp-bridge
//   node scripts/mexerica/publicar-downloads.mjs blockmap release/Mexerica-X.Y.Z-arm64.zip ...
//   node scripts/mexerica/publicar-downloads.mjs feed-refresh release/latest-mac.yml release/Mexerica-X.Y.Z-arm64.dmg
//
// Every .zip and .exe a feed names goes up with a .blockmap built from those very bytes (and an
// AppImage with its embedded one), or the publish stops: without it every update downloads the
// whole installer. An installer remade after the build (a ZIP from the notarized DMG) needs the
// blockmap command before the publish.
//
// Needs R2_ACCOUNT_ID, R2_DOWNLOADS_ACCESS_KEY_ID and R2_DOWNLOADS_SECRET_ACCESS_KEY
// (an R2 token limited to the bucket), and runs on the Mac whose Keychain holds the
// release key: the files that announce a release (latest*.yml, cli/latest, the
// install script and each archive's checksum) are signed with it, and the apps
// trust nothing unsigned.
//
// The files a release names go up first, each written only if the key is free (a
// published version never changes), and are read back from the public site. The
// files that announce it go up last, each written only if it is still the one
// read when the release was checked to be newer, so two publishes at once cannot
// step the site back to an older version.
import { createHash, createHmac } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { execFileSync as runFile } from 'node:child_process'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

import yaml from 'js-yaml'

import { hasAcpGateway, openabInArchive } from './openab-acp.mjs'
import { keychainKey, signatures } from './release-signature.mjs'

export const WHATSAPP_BRIDGE_PREFIX = 'whatsapp-bridge'
export const BUCKET = 'mexerica-power-downloads'
export const PUBLIC_URL = 'https://download.mexerica.app'
export const DESKTOP_PREFIX = 'desktop/stable'
export const CLI_PREFIX = 'cli'
const NEVER_CACHED = 'no-cache, max-age=0, must-revalidate'
const VERSIONED = 'public, max-age=31536000, immutable'
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u
/** Every CLI release carries all four archives `mexerica update` and install.sh ask for. */
export const CLI_TARGETS = [
  'aarch64-apple-darwin',
  'x86_64-apple-darwin',
  'aarch64-unknown-linux-musl',
  'x86_64-unknown-linux-musl',
]

/** The local runtime `mexerica agent` downloads beside the CLI (a Box has no other). */
export const AGENT_PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64']

const fail = (message) => {
  throw new Error(message)
}

export function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))

  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]

  return false
}

const digest = (algorithm, bytes, encoding) => createHash(algorithm).update(bytes).digest(encoding)

export function contentType(name) {
  if (name.endsWith('.yml')) return 'text/yaml'
  if (name.endsWith('.sig') || name.endsWith('.sshsig')) return 'text/plain; charset=utf-8'
  if (name.endsWith('.dmg')) return 'application/x-apple-diskimage'
  if (name.endsWith('.zip')) return 'application/zip'
  if (name.endsWith('.exe')) return 'application/vnd.microsoft.portable-executable'
  if (name.endsWith('.deb')) return 'application/vnd.debian.binary-package'
  if (name.endsWith('.tar.gz')) return 'application/gzip'
  if (name.endsWith('.sh') || name.endsWith('.sha256') || name === 'latest')
    return 'text/plain; charset=utf-8'

  return 'application/octet-stream'
}

/** Installers electron-updater downloads by difference, through a .blockmap beside them. */
const DIFFERENTIAL = /\.(zip|exe)$/u

/** The block sizes a .blockmap lists add up to the size of the file it was built from. */
export function blockmapSize(bytes) {
  const map = JSON.parse(gunzipSync(bytes).toString('utf8'))

  return (map.files ?? []).reduce((sum, file) => sum + file.sizes.reduce((a, b) => a + b, 0), 0)
}

/**
 * The .blockmap an installer in a feed must carry, or null for one updated whole (.deb, .dmg).
 * Without it, or with one built from other bytes (a ZIP remade after the build), every update
 * from or to this version downloads the whole installer. An AppImage carries its own.
 */
function updateBlockmap(feed, entry, path, size) {
  const name = entry.url

  if (name.endsWith('.AppImage')) {
    if (!(Number(entry.blockMapSize) > 0))
      fail(`${feed}: ${name} has no embedded block map (blockMapSize)`)

    return null
  }
  if (!DIFFERENTIAL.test(name)) return null
  const remake = `run: node scripts/mexerica/publicar-downloads.mjs blockmap ${name}`

  if (!existsSync(`${path}.blockmap`))
    fail(`${name} has no .blockmap beside it, so updates would download it whole; ${remake}`)
  const blockmap = readFileSync(`${path}.blockmap`)
  let mapped

  try {
    mapped = blockmapSize(blockmap)
  } catch {
    fail(`${name}.blockmap is not a block map; ${remake}`)
  }
  if (mapped !== size) fail(`${name}.blockmap was built from other bytes; ${remake}`)

  return blockmap
}

/** Writes <file>.blockmap the way electron-builder does, for an installer remade after the build. */
export async function writeBlockmap(file) {
  const require = createRequire(import.meta.url)
  const builder = createRequire(require.resolve('electron-builder'))
  const { buildBlockMap } = builder('app-builder-lib/out/targets/blockmap/blockmap.js')

  await buildBlockMap(file, 'gzip', `${file}.blockmap`)
  if (blockmapSize(readFileSync(`${file}.blockmap`)) !== readFileSync(file).length)
    fail(`${file}.blockmap does not cover the whole file`)
  console.log(`wrote ${basename(file)}.blockmap`)
}

/**
 * Restates the size and sha512 a feed gives for installers changed after electron-builder
 * wrote it (a DMG notarized and stapled after the build), from the bytes now beside it. Each
 * must be a file the feed already names once, and not its top-level path; nothing else in
 * the feed changes.
 */
export function refreshFeed(feedPath, installers) {
  let text = readFileSync(feedPath, 'utf8')
  const feed = basename(feedPath)

  if (!installers.length) fail('name the installers to restate in the feed')
  for (const installer of installers) {
    const name = basename(installer)

    if (!SAFE_NAME.test(name)) fail(`unexpected file ${name}`)
    const named = (yaml.load(text, { schema: yaml.FAILSAFE_SCHEMA })?.files ?? []).filter(
      (entry) => entry.url === name,
    )

    if (named.length !== 1) fail(`${feed} must name ${name} once, not ${named.length} times`)
    if (new RegExp(`^path: ${RegExp.escape(name)}$`, 'mu').test(text))
      fail(`${name} is the top-level path of ${feed}; rebuild instead`)
    const bytes = readFileSync(installer)
    const entry = new RegExp(`^  - url: ${RegExp.escape(name)}\\n(?:    .*\\n)*`, 'mu')
    const block = entry.exec(text)?.[0] ?? ''

    if (
      (block.match(/^    sha512: /gmu) ?? []).length !== 1 ||
      (block.match(/^    size: /gmu) ?? []).length !== 1
    )
      fail(`${feed}: the entry of ${name} is not in the form electron-builder writes`)
    const restated = block
      .replace(/^    sha512: .*$/mu, `    sha512: ${digest('sha512', bytes, 'base64')}`)
      .replace(/^    size: .*$/mu, `    size: ${bytes.length}`)

    text = text.replace(block, restated)
  }
  writeFileSync(feedPath, text)
  for (const installer of installers) {
    const bytes = readFileSync(installer)
    const entry = yaml
      .load(text, { schema: yaml.FAILSAFE_SCHEMA })
      .files.find((item) => item.url === basename(installer))

    if (entry.size !== String(bytes.length) || entry.sha512 !== digest('sha512', bytes, 'base64'))
      fail(`${feed} still does not state ${basename(installer)}`)
    console.log(`${feed} now states ${basename(installer)} as built`)
  }
}

/**
 * The Desktop upload plan from an electron-builder output folder: every
 * latest*.yml there must name one stable version, and every file it names must
 * be here with the size and sha512 it states (what electron-updater checks).
 */
export function desktopPlan(dir) {
  const feeds = readdirSync(dir).filter((name) => /^latest(-[a-z0-9-]+)?\.yml$/u.test(name))

  if (!feeds.length) fail(`no latest*.yml in ${dir}: build with the generic publish entry`)
  // Each file is read once: what is checked is what is signed and sent.
  const feedBytes = new Map(feeds.map((name) => [name, readFileSync(join(dir, name))]))
  const files = new Map()
  let version = null

  for (const feed of feeds) {
    const info = yaml.load(feedBytes.get(feed).toString('utf8'), { schema: yaml.FAILSAFE_SCHEMA })

    if (!STABLE.test(info?.version ?? '')) fail(`${feed}: version must be X.Y.Z`)
    if (version && info.version !== version) fail(`${feed} names ${info.version}, not ${version}`)
    version = info.version
    if (!Array.isArray(info.files) || !info.files.length) fail(`${feed} names no files`)
    for (const entry of info.files) {
      const name = entry.url

      if (!SAFE_NAME.test(name ?? '') || !name.includes(version))
        fail(`${feed}: unexpected file ${name}`)
      const path = join(dir, name)

      if (!existsSync(path)) fail(`${feed} names ${name}, which is not in ${dir}`)
      const bytes = readFileSync(path)

      if (String(bytes.length) !== String(entry.size)) fail(`${name}: size differs from ${feed}`)
      if (digest('sha512', bytes, 'base64') !== entry.sha512)
        fail(`${name}: sha512 differs from ${feed}`)
      files.set(name, bytes)
      const blockmap = updateBlockmap(feed, entry, path, bytes.length)

      if (blockmap) files.set(`${name}.blockmap`, blockmap)
    }
  }
  // The DMG goes up with the Mac feed only, so it is always checked with the Mac app.
  if (feeds.includes('latest-mac.yml'))
    for (const name of readdirSync(dir))
      if (/\.dmg$/u.test(name) && name.includes(`-${version}-`) && !files.has(name))
        files.set(name, readFileSync(join(dir, name)))

  return {
    version,
    files: [...files].map(([name, bytes]) => ({ key: `${DESKTOP_PREFIX}/${name}`, bytes })),
    feeds: feeds.map((name) => ({
      key: `${DESKTOP_PREFIX}/${name}`,
      bytes: feedBytes.get(name),
      signed: true,
    })),
  }
}

/** The CLI upload plan: each archive with its matching checksum, plus the install script. */
export function cliPlan(dir, version, installScript) {
  if (!STABLE.test(version ?? '')) fail('the CLI version must be X.Y.Z')
  const archives = readdirSync(dir).filter((name) => /^nuphos-[a-z0-9_-]+\.tar\.gz$/u.test(name))

  const missing = CLI_TARGETS.filter((target) => !archives.includes(`nuphos-${target}.tar.gz`))

  if (missing.length) fail(`missing archives for ${missing.join(', ')} in ${dir}`)
  const noRuntime = AGENT_PLATFORMS.filter(
    (platform) => !archives.includes(`nuphos-agent-${platform}.tar.gz`),
  )

  if (noRuntime.length) fail(`missing local runtimes for ${noRuntime.join(', ')} in ${dir}`)
  // A runtime whose openab lacks the ACP gateway starts no agent (it exits at once).
  for (const platform of AGENT_PLATFORMS) {
    const name = `nuphos-agent-${platform}.tar.gz`

    if (!hasAcpGateway(openabInArchive(join(dir, name))))
      fail(`${name}: its openab has no ACP gateway (build it with --features unified)`)
  }
  const files = []

  for (const name of archives) {
    const path = join(dir, name)

    if (!existsSync(`${path}.sha256`)) fail(`${name} has no .sha256 beside it`)
    const archive = readFileSync(path)
    const sum = readFileSync(`${path}.sha256`)

    if (sum.toString('utf8').split(/\s/u)[0] !== digest('sha256', archive, 'hex'))
      fail(`${name}: checksum file does not match`)
    files.push(
      { key: `${CLI_PREFIX}/v${version}/${name}`, bytes: archive },
      { key: `${CLI_PREFIX}/v${version}/${name}.sha256`, bytes: sum, signed: true },
    )
  }
  const script = readFileSync(installScript)

  files.push({ key: `${CLI_PREFIX}/v${version}/install.sh`, bytes: script, signed: true })

  return {
    version,
    files,
    feeds: [
      { key: `${CLI_PREFIX}/latest`, bytes: Buffer.from(`${version}\n`), signed: true },
      { key: `${CLI_PREFIX}/install.sh`, bytes: script, signed: true },
    ],
  }
}

/**
 * The WhatsApp bridge component (MEP-397): one host.mjs and its GPL license text, and the
 * signed feed that names them (MEP-980), which the app checks before it downloads a version.
 * The version the app pins must be built byte for byte.
 */
export function whatsappBridgePlan(hostBytes, licenseBytes, pin, version = pin.version) {
  if (!STABLE.test(version)) fail(`the WhatsApp bridge version ${version} is not X.Y.Z`)
  if (version === pin.version) {
    if (digest('sha256', hostBytes, 'hex') !== pin.hostSha256)
      fail('built WhatsApp bridge host.mjs does not match the pinned sha256 in the app')
    if (digest('sha256', licenseBytes, 'hex') !== pin.licenseSha256)
      fail('WhatsApp bridge LICENSE does not match the pinned sha256 in the app')
  }
  const folder = `${DESKTOP_PREFIX}/${WHATSAPP_BRIDGE_PREFIX}`
  const files = [
    ['host.mjs', hostBytes],
    ['LICENSE', licenseBytes],
  ]
  const feed = {
    version,
    files: files.map(([name, bytes]) => ({
      name,
      sha256: digest('sha256', bytes, 'hex'),
      size: bytes.length,
    })),
  }

  return {
    version,
    files: files.map(([name, bytes]) => ({ key: `${folder}/${version}/${name}`, bytes })),
    feeds: [
      {
        key: `${folder}/latest.json`,
        bytes: Buffer.from(`${JSON.stringify(feed, null, 2)}\n`),
        signed: true,
      },
    ],
  }
}

/** Version and checksums pinned in the app; the publish must build exactly these bytes. */
export function whatsappBridgePin(componentSource) {
  const grab = (name) => {
    const match = new RegExp(`${name}\\s*=\\s*'([^']+)'`, 'u').exec(componentSource)

    if (!match) fail(`cannot read ${name} from whatsapp-bridge-component.ts`)

    return match[1]
  }

  return {
    version: grab('WHATSAPP_BRIDGE_VERSION'),
    hostSha256: grab('WHATSAPP_BRIDGE_HOST_SHA256'),
    licenseSha256: grab('WHATSAPP_BRIDGE_LICENSE_SHA256'),
  }
}

/**
 * Bundles the bridge into one file with the same bytes from any folder and machine. Bun
 * writes the build folder into CommonJS dependencies that use __dirname, so it gets a fixed value.
 */
export function bundleWhatsappBridge(bridgeDir, out) {
  runFile(
    'bun',
    [
      'build',
      'src/host-index.ts',
      '--target=node',
      '--format=esm',
      '--define',
      '__dirname="/whatsapp-bridge"',
      '--outfile',
      out,
    ],
    { cwd: bridgeDir },
  )
  if (readFileSync(out).includes(realpathSync(bridgeDir)))
    fail('the built WhatsApp bridge records the folder it was built in')
}

/** Builds the bridge component from this repo's GPL folder and checks it against the pin. */
export function buildWhatsappBridge(here) {
  const bridgeDir = join(here, '../../../whatsapp-bridge')
  const pin = whatsappBridgePin(
    readFileSync(join(here, '../../electron/mexerica/whatsapp-bridge-component.ts'), 'utf8'),
  )
  const work = mkdtempSync(join(tmpdir(), 'whatsapp-bridge-'))
  const source = join(work, 'source')
  const out = join(work, 'host.mjs')

  // Built from a copy outside the repository, with only its locked dependencies: inside it,
  // Bun would also bundle optional packages that happen to be installed in the root.
  cpSync(bridgeDir, source, {
    recursive: true,
    filter: (path) => basename(path) !== 'node_modules',
  })
  runFile('bun', ['install', '--frozen-lockfile'], { cwd: source, stdio: 'inherit' })
  bundleWhatsappBridge(source, out)

  const { version } = JSON.parse(readFileSync(join(bridgeDir, 'package.json'), 'utf8'))

  return whatsappBridgePlan(
    readFileSync(out),
    readFileSync(join(bridgeDir, 'LICENSE')),
    pin,
    version,
  )
}

/**
 * The plan with each signed file's signatures beside it: `.sig` (what the app, the
 * CLI and OpenSSL check) and, for the CLI, `.sshsig` (what ssh-keygen checks).
 */
export function withSignatures(plan, privateKey, publicKey) {
  const add = (items, ssh) =>
    items.flatMap((item) => {
      if (!item.signed) return [item]
      const { bytes } = item
      const { sig, sshsig } = signatures(item.key, bytes, privateKey, publicKey)

      return [
        item,
        { key: `${item.key}.sig`, bytes: sig },
        ...(ssh ? [{ key: `${item.key}.sshsig`, bytes: sshsig }] : []),
      ]
    })
  const ssh = plan.feeds.some((item) => item.key.startsWith(`${CLI_PREFIX}/`))

  return { ...plan, files: add(plan.files, ssh), feeds: add(plan.feeds, ssh) }
}

/** Checks a signature by a Developer ID of the expected team. */
function checkDeveloperId(path, verify) {
  execFileSync('codesign', [...verify, path], { stdio: 'inherit' })
  // codesign -dvv prints to stderr.
  const info = execFileSync('sh', ['-c', 'codesign -dvv "$1" 2>&1', 'sh', path], {
    encoding: 'utf8',
  })
  const team = /^TeamIdentifier=(\S+)$/mu.exec(info)?.[1]

  if (!team || team === 'not' || /^Signature=adhoc$/mu.test(info))
    fail(`${basename(path)} is not signed with a Developer ID`)
  if (!/^Authority=Developer ID Application: /mu.test(info))
    fail(`${basename(path)} is not signed with a Developer ID`)
  if (team !== process.env.APPLE_TEAM_ID) fail(`${basename(path)} is signed by team ${team}`)
}

/** Checks a built .app: a valid signature, nested code included, by the expected Developer ID. */
const checkApp = (app) => checkDeveloperId(app, ['--verify', '--deep', '--strict'])

/**
 * Checks a DMG as the person downloads it: signed by the expected Developer ID, with its
 * notarization ticket stapled, and accepted by Gatekeeper as a notarized download. Without
 * it macOS refuses to open the disk image, however well the app inside is signed.
 */
function checkDmg(dmg) {
  checkDeveloperId(dmg, ['--verify', '--strict'])
  execFileSync('xcrun', ['stapler', 'validate', dmg], { stdio: 'inherit' })
  // spctl exits non-zero when Gatekeeper refuses, and prints its verdict to stderr.
  const verdict = execFileSync(
    'sh',
    [
      '-c',
      'spctl --assess --type open --context context:primary-signature -vv "$1" 2>&1',
      'sh',
      dmg,
    ],
    { encoding: 'utf8' },
  )

  if (!/^source=Notarized Developer ID$/mu.test(verdict))
    fail(`${basename(dmg)} is not accepted by Gatekeeper as a notarized download`)
}

function appsIn(folder) {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.app'))
    .map((name) => join(folder, name))
}

/** Unmounts a checked DMG; macOS may hold it busy for a few seconds after codesign reads it. */
function detach(mounted) {
  if (!existsSync(mounted) || readdirSync(mounted).length === 0) return
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      execFileSync('hdiutil', ['detach', mounted, '-quiet'], { stdio: 'ignore' })

      return
    } catch {
      execFileSync('sleep', ['2'])
    }
  }
  execFileSync('hdiutil', ['detach', mounted, '-force', '-quiet'], { stdio: 'ignore' })
}

/**
 * A macOS release must carry an app signed with a Developer ID, or Squirrel.Mac
 * cannot update it later, and a DMG that is itself signed, notarized and stapled, or
 * Gatekeeper refuses to open it. What is checked is each ZIP and DMG that goes up,
 * and the app inside it, as the person gets them, not what is left in the build folder.
 */
export function checkMacSignature(plan) {
  const delivered = plan.files.filter((item) => /\.(zip|dmg)$/u.test(item.key))

  if (!delivered.length) fail('latest-mac.yml is here but no ZIP or DMG of the app is')
  if (!/^[A-Z0-9]{10}$/u.test(process.env.APPLE_TEAM_ID ?? ''))
    fail('set APPLE_TEAM_ID to the team whose Developer ID signs the app')
  for (const item of delivered) {
    // A private copy of the very bytes that go up, so the check covers what is sent.
    const work = mkdtempSync(join(tmpdir(), 'publicar-mac-'))
    const mounted = join(work, 'mnt')
    const copy = join(work, basename(item.key))

    writeFileSync(copy, item.bytes, { mode: 0o600 })
    try {
      if (item.key.endsWith('.zip')) {
        execFileSync('ditto', ['-x', '-k', copy, mounted])
      } else {
        checkDmg(copy)
        console.log(`signed, notarized and stapled: ${basename(copy)}`)
        mkdirSync(mounted)
        execFileSync('hdiutil', [
          'attach',
          '-nobrowse',
          '-readonly',
          '-noautoopen',
          '-mountpoint',
          mounted,
          copy,
        ])
      }
      const apps = appsIn(mounted)

      if (apps.length !== 1) fail(`${basename(copy)} holds ${apps.length} apps, not one`)
      checkApp(apps[0])
      console.log(`signed by the expected Developer ID: the app in ${basename(copy)}`)
    } finally {
      if (item.key.endsWith('.dmg')) detach(mounted)
      rmSync(work, { recursive: true, force: true })
    }
  }
}

const hmac = (key, text) => createHmac('sha256', key).update(text).digest()

/** One signed S3 request (AWS Signature V4) to the R2 API. */
export function signedRequest({
  method,
  key,
  bytes = Buffer.alloc(0),
  headers = {},
  env = process.env,
  now = new Date(),
}) {
  const account = env.R2_ACCOUNT_ID
  const id = env.R2_DOWNLOADS_ACCESS_KEY_ID
  const secret = env.R2_DOWNLOADS_SECRET_ACCESS_KEY

  if (!account || !id || !secret)
    fail('set R2_ACCOUNT_ID, R2_DOWNLOADS_ACCESS_KEY_ID and R2_DOWNLOADS_SECRET_ACCESS_KEY')
  if (!/^[a-f0-9]{32}$/u.test(account)) fail('R2_ACCOUNT_ID must be the 32-character account id')
  const host = `${account}.r2.cloudflarestorage.com`
  const path = `/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`
  const stamp = now
    .toISOString()
    .replace(/[-:]/gu, '')
    .replace(/\.\d{3}/u, '')
  const day = stamp.slice(0, 8)
  const all = {
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    host,
    'x-amz-content-sha256': digest('sha256', bytes, 'hex'),
    'x-amz-date': stamp,
  }
  const names = Object.keys(all).sort()
  const canonical = [
    method,
    path,
    '',
    ...names.map((n) => `${n}:${all[n].trim()}`),
    '',
    names.join(';'),
    all['x-amz-content-sha256'],
  ].join('\n')
  const scope = `${day}/auto/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, digest('sha256', canonical, 'hex')].join('\n')
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), 'auto'), 's3'), 'aws4_request')
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex')

  delete all.host

  return {
    url: `https://${host}${path}`,
    init: {
      method,
      headers: {
        ...all,
        authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
      },
      body: method === 'PUT' ? bytes : undefined,
    },
  }
}

/** A large upload can drop on the way; the same signed request is sent again, up to three times. */
async function retried(send) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send()
    } catch (error) {
      if (attempt === 3) throw error
      console.log(`network error (${error.message}), trying again`)
    }
  }
}

/** What the bucket holds at a key now: its ETag and bytes, or null when the key is free. */
export async function current(key, send = fetch) {
  // A compressed answer carries a weak ETag (W/"..."), which If-Match never matches.
  const request = signedRequest({ method: 'GET', key, headers: { 'accept-encoding': 'identity' } })
  const response = await retried(() => send(request.url, request.init))

  if (response.status === 404) return null
  if (!response.ok) fail(`reading ${key} failed: HTTP ${response.status}`)

  return {
    etag: response.headers.get('etag'),
    bytes: Buffer.from(await response.arrayBuffer()),
  }
}

/**
 * Writes one file only if the key still holds what `expected` says: nothing
 * (null, for a versioned file) or the ETag read before. A refusal (HTTP 412) is
 * fine only when the key already holds these very bytes, as after a retried
 * upload whose first answer was lost.
 */
export async function put(item, cacheControl, expected, send = fetch) {
  const { bytes } = item
  const name = item.key.split('/').pop()
  const sha512 = digest('sha512', bytes, 'base64')
  const request = signedRequest({
    method: 'PUT',
    key: item.key,
    bytes,
    headers: {
      'cache-control': cacheControl,
      'content-type': contentType(name),
      'x-amz-meta-sha512': sha512,
      ...(expected ? { 'if-match': expected } : { 'if-none-match': '*' }),
    },
  })
  const response = await retried(() => send(request.url, request.init))

  if (response.status === 412) {
    const head = signedRequest({ method: 'HEAD', key: item.key })
    const now = await retried(() => send(head.url, head.init))

    if (now.ok && now.headers.get('x-amz-meta-sha512') === sha512) {
      console.log(`same file already published: ${item.key}`)

      return
    }
    fail(
      expected
        ? `${item.key} changed while publishing (another publish?); run again to check the versions`
        : `${item.key} is already published with other content; publish a new version instead`,
    )
  }
  if (!response.ok)
    fail(
      `upload of ${item.key} failed: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`,
    )
  console.log(`published ${item.key} (${bytes.length} bytes)`)
}

/** The version a feed or cli/latest names. */
export function announcedVersion(key, bytes) {
  const text = bytes.toString('utf8')

  if (key.endsWith('.yml')) return yaml.load(text, { schema: yaml.FAILSAFE_SCHEMA })?.version
  if (key.endsWith('/latest.json')) {
    try {
      return JSON.parse(text)?.version
    } catch {
      return undefined
    }
  }

  return text.trim()
}

/**
 * Reads every announcement file as it is now and checks that this release is
 * newer than the version each names. Returns the ETags the writes must match.
 */
export async function announcementState(plan, send = fetch) {
  const etags = new Map()

  for (const item of plan.feeds) {
    const now = await current(item.key, send)

    etags.set(item.key, now?.etag ?? null)
    if (
      !now ||
      !(
        item.key.endsWith('.yml') ||
        item.key.endsWith('/latest.json') ||
        item.key === `${CLI_PREFIX}/latest`
      )
    )
      continue
    const live = announcedVersion(item.key, now.bytes)

    // The same announcement already up is a publish that stopped halfway: it may finish.
    const resumed = live === plan.version && now.bytes.equals(item.bytes)

    if (STABLE.test(live ?? '') && !newer(plan.version, live) && !resumed)
      fail(`${live} is already published at ${item.key}; ${plan.version} is not newer`)
  }

  return etags
}

/**
 * A Desktop release without its feeds, for a machine that does not hold the release key:
 * the live feeds are read only to check this version is newer, and are left as they are.
 * The Mac with the key then runs `desktop` on the same folder to sign and switch the feeds.
 */
export async function desktopFilesPlan(dir, send = fetch) {
  const plan = desktopPlan(dir)

  await announcementState(plan, send)

  return { ...plan, feeds: [] }
}

/** The live Desktop feeds and their signatures, kept so a release can be rolled back to them. */
export const DESKTOP_FEEDS = ['latest-mac.yml', 'latest.yml', 'latest-linux.yml']

/**
 * Saves the live Desktop feeds and their .sig files, read from the bucket, into `dir`.
 * Returns the version the Mac feed names.
 */
export async function backupFeeds(dir, send = fetch) {
  mkdirSync(dir, { recursive: true })
  for (const feed of DESKTOP_FEEDS)
    for (const name of [feed, `${feed}.sig`]) {
      const now = await current(`${DESKTOP_PREFIX}/${name}`, send)

      if (!now) fail(`${DESKTOP_PREFIX}/${name} is not in the bucket`)
      writeFileSync(join(dir, name), now.bytes)
    }
  const version = announcedVersion('latest-mac.yml', readFileSync(join(dir, 'latest-mac.yml')))

  if (!STABLE.test(version ?? '')) fail('the live latest-mac.yml names no X.Y.Z version')

  return version
}

/** Reads an uploaded file back from the bucket and compares it byte for byte. */
export async function readStored(item, send = fetch) {
  const now = await current(item.key, send)

  if (!now || digest('sha512', now.bytes, 'base64') !== digest('sha512', item.bytes, 'base64'))
    fail(`${item.key} in the bucket differs from the local file`)
}

/** Reads a published file back from the public site and compares it byte for byte. */
async function readBack(item) {
  const { bytes } = item
  const response = await fetch(`${PUBLIC_URL}/${item.key}`, {
    cache: 'no-store',
    redirect: 'error',
  })

  if (!response.ok) fail(`${PUBLIC_URL}/${item.key} answered HTTP ${response.status}`)
  const got = Buffer.from(await response.arrayBuffer())

  if (digest('sha512', got, 'base64') !== digest('sha512', bytes, 'base64'))
    fail(`${PUBLIC_URL}/${item.key} differs from the local file`)
}

async function main([kind, dir, version]) {
  const here = fileURLToPath(new URL('.', import.meta.url))
  let plan

  if (kind === 'desktop-feeds-backup' && dir) {
    console.log(`saved the live feeds of ${await backupFeeds(dir)} in ${dir}`)

    return
  }
  if (kind === 'feed-refresh' && dir) {
    refreshFeed(dir, process.argv.slice(4))

    return
  }
  if (kind === 'blockmap' && dir) {
    for (const file of process.argv.slice(3)) await writeBlockmap(file)

    return
  }
  if (kind === 'desktop' && dir) {
    plan = desktopPlan(dir)
    if (
      plan.feeds.some((feed) => feed.key.endsWith('/latest-mac.yml')) ||
      plan.files.some((item) => item.key.endsWith('.dmg'))
    )
      checkMacSignature(plan)
  } else if (kind === 'desktop-files' && dir) {
    plan = await desktopFilesPlan(dir)
  } else if (kind === 'cli' && dir) {
    plan = cliPlan(dir, version, join(here, '../../../cli/install.sh'))
  } else if (kind === 'whatsapp-bridge' && !dir) {
    plan = buildWhatsappBridge(here)
  } else {
    fail(
      'usage: publicar-downloads.mjs desktop <release folder> | desktop-files <release folder> | desktop-feeds-backup <folder> | cli <folder> <X.Y.Z> | whatsapp-bridge | blockmap <installer>... | feed-refresh <feed> <installer>...',
    )
  }
  // Announcements (the update feeds, cli/latest and a component's latest.json) carry the release key.
  if ([...plan.files, ...plan.feeds].some((item) => item.signed))
    plan = withSignatures(plan, keychainKey())
  const etags = await announcementState(plan)

  console.log(`publishing ${kind} ${plan.version}`)
  for (const item of plan.files) await put(item, VERSIONED, null)
  // Without the release key (desktop-files), the bytes are read back from the bucket; the Mac
  // that switches the feeds reads every file back from the public site before it does.
  for (const item of plan.files)
    await (kind === 'desktop-files' ? readStored(item) : readBack(item))
  // The file that names the version goes first: a publish that lost a race stops there.
  for (const item of plan.feeds) await put(item, NEVER_CACHED, etags.get(item.key))
  for (const item of plan.feeds) await readBack(item)
  if (!plan.feeds.length && kind === 'desktop-files')
    console.log(`done: the files of ${plan.version} are up; the feeds were not changed`)
  else console.log(`done: ${kind} ${plan.version} is live at ${PUBLIC_URL}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(`publicar-downloads: ${error.message}`)
    process.exit(1)
  })
