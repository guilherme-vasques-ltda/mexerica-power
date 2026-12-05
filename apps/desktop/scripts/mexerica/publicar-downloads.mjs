#!/usr/bin/env node
// Publishes a Desktop or CLI release to the download site (download.mexerica.app,
// an R2 bucket that is public only for reading). Run from apps/desktop:
//
//   node scripts/mexerica/publicar-downloads.mjs desktop release
//   node scripts/mexerica/publicar-downloads.mjs cli <folder with nuphos-*.tar.gz> <X.Y.Z>
//
// Needs R2_ACCOUNT_ID, R2_DOWNLOADS_ACCESS_KEY_ID and R2_DOWNLOADS_SECRET_ACCESS_KEY
// (an R2 token limited to the bucket). The files a release names go up first and
// are read back from the public site; the files that announce the release
// (latest*.yml, cli/latest) go up last, so the site never offers a file it lacks.
import { createHash, createHmac } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import yaml from 'js-yaml'

export const BUCKET = 'mexerica-power-downloads'
export const PUBLIC_URL = 'https://download.mexerica.app'
export const DESKTOP_PREFIX = 'desktop/stable'
export const CLI_PREFIX = 'cli'
const NEVER_CACHED = 'no-cache, max-age=0, must-revalidate'
const VERSIONED = 'public, max-age=31536000, immutable'
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u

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
  if (name.endsWith('.dmg')) return 'application/x-apple-diskimage'
  if (name.endsWith('.zip')) return 'application/zip'
  if (name.endsWith('.exe')) return 'application/vnd.microsoft.portable-executable'
  if (name.endsWith('.deb')) return 'application/vnd.debian.binary-package'
  if (name.endsWith('.tar.gz')) return 'application/gzip'
  if (name.endsWith('.sh') || name.endsWith('.sha256') || name === 'latest')
    return 'text/plain; charset=utf-8'

  return 'application/octet-stream'
}

/**
 * The Desktop upload plan from an electron-builder output folder: every
 * latest*.yml there must name one stable version, and every file it names must
 * be here with the size and sha512 it states (what electron-updater checks).
 */
export function desktopPlan(dir) {
  const feeds = readdirSync(dir).filter((name) => /^latest(-[a-z0-9-]+)?\.yml$/u.test(name))

  if (!feeds.length) fail(`no latest*.yml in ${dir}: build with the generic publish entry`)
  const files = new Map()
  let version = null

  for (const feed of feeds) {
    const info = yaml.load(readFileSync(join(dir, feed), 'utf8'), { schema: yaml.FAILSAFE_SCHEMA })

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
      files.set(name, path)
      if (existsSync(`${path}.blockmap`)) files.set(`${name}.blockmap`, `${path}.blockmap`)
    }
  }
  for (const name of readdirSync(dir))
    if (/\.dmg$/u.test(name) && name.includes(`-${version}-`)) files.set(name, join(dir, name))

  return {
    version,
    files: [...files].map(([name, path]) => ({ key: `${DESKTOP_PREFIX}/${name}`, path })),
    feeds: feeds.map((name) => ({ key: `${DESKTOP_PREFIX}/${name}`, path: join(dir, name) })),
  }
}

/** The CLI upload plan: each archive with its matching checksum, plus the install script. */
export function cliPlan(dir, version, installScript) {
  if (!STABLE.test(version ?? '')) fail('the CLI version must be X.Y.Z')
  const archives = readdirSync(dir).filter((name) => /^nuphos-[a-z0-9_-]+\.tar\.gz$/u.test(name))

  if (!archives.length) fail(`no nuphos-<target>.tar.gz in ${dir}`)
  const files = []

  for (const name of archives) {
    const path = join(dir, name)
    const sum = `${path}.sha256`

    if (!existsSync(sum)) fail(`${name} has no .sha256 beside it`)
    if (readFileSync(sum, 'utf8').split(/\s/u)[0] !== digest('sha256', readFileSync(path), 'hex'))
      fail(`${name}: checksum file does not match`)
    files.push(
      { key: `${CLI_PREFIX}/v${version}/${name}`, path },
      { key: `${CLI_PREFIX}/v${version}/${name}.sha256`, path: sum },
    )
  }
  files.push({ key: `${CLI_PREFIX}/v${version}/install.sh`, path: installScript })

  return {
    version,
    files,
    feeds: [
      { key: `${CLI_PREFIX}/install.sh`, path: installScript },
      { key: `${CLI_PREFIX}/latest`, bytes: Buffer.from(`${version}\n`) },
    ],
  }
}

/** A macOS build must be signed with a Developer ID, or Squirrel.Mac cannot update it later. */
function checkMacSignature(dir) {
  const apps = readdirSync(dir)
    .filter((name) => name.startsWith('mac'))
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isDirectory())
    .flatMap((folder) =>
      readdirSync(folder)
        .filter((n) => n.endsWith('.app'))
        .map((n) => join(folder, n)),
    )

  if (!apps.length)
    fail('latest-mac.yml is here but no built .app is beside it to check its signature')
  for (const app of apps) {
    execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
    // codesign -dvv prints to stderr.
    const info = execFileSync('sh', ['-c', 'codesign -dvv "$1" 2>&1', 'sh', app], {
      encoding: 'utf8',
    })
    const team = /^TeamIdentifier=(\S+)$/mu.exec(info)?.[1]

    if (!team || team === 'not' || /^Signature=adhoc$/mu.test(info))
      fail(`${basename(app)} is not signed with a Developer ID`)
    if (!/^Authority=Developer ID Application: /mu.test(info))
      fail(`${basename(app)} is not signed with a Developer ID`)
    if (process.env.APPLE_TEAM_ID && team !== process.env.APPLE_TEAM_ID)
      fail(`${basename(app)} is signed by team ${team}`)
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

async function put(item, cacheControl) {
  const bytes = item.bytes ?? readFileSync(item.path)
  const name = item.key.split('/').pop()
  const sha512 = digest('sha512', bytes, 'base64')
  const head = signedRequest({ method: 'HEAD', key: item.key })
  const existing = await fetch(head.url, head.init)

  if (existing.ok && cacheControl === VERSIONED) {
    if (existing.headers.get('x-amz-meta-sha512') !== sha512)
      fail(`${item.key} is already published with other content; publish a new version instead`)
    console.log(`same file already published: ${item.key}`)

    return
  }
  const request = signedRequest({
    method: 'PUT',
    key: item.key,
    bytes,
    headers: {
      'cache-control': cacheControl,
      'content-type': contentType(name),
      'x-amz-meta-sha512': sha512,
    },
  })
  const response = await retried(() => fetch(request.url, request.init))

  if (!response.ok)
    fail(
      `upload of ${item.key} failed: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`,
    )
  console.log(`published ${item.key} (${bytes.length} bytes)`)
}

/** Reads a published file back from the public site and compares it byte for byte. */
async function readBack(item) {
  const bytes = item.bytes ?? readFileSync(item.path)
  const response = await fetch(`${PUBLIC_URL}/${item.key}`, {
    cache: 'no-store',
    redirect: 'error',
  })

  if (!response.ok) fail(`${PUBLIC_URL}/${item.key} answered HTTP ${response.status}`)
  const got = Buffer.from(await response.arrayBuffer())

  if (digest('sha512', got, 'base64') !== digest('sha512', bytes, 'base64'))
    fail(`${PUBLIC_URL}/${item.key} differs from the local file`)
}

async function liveVersion(kind, plan) {
  const url =
    kind === 'cli' ? `${PUBLIC_URL}/${CLI_PREFIX}/latest` : `${PUBLIC_URL}/${plan.feeds[0].key}`
  const response = await fetch(url, { cache: 'no-store', redirect: 'error' })

  if (response.status === 404) return null
  if (!response.ok) fail(`${url} answered HTTP ${response.status}`)
  const text = await response.text()

  return kind === 'cli' ? text.trim() : yaml.load(text, { schema: yaml.FAILSAFE_SCHEMA })?.version
}

async function main([kind, dir, version]) {
  const here = fileURLToPath(new URL('.', import.meta.url))
  let plan

  if (kind === 'desktop' && dir) {
    plan = desktopPlan(dir)
    if (plan.feeds.some((feed) => feed.key.endsWith('/latest-mac.yml'))) checkMacSignature(dir)
  } else if (kind === 'cli' && dir) {
    plan = cliPlan(dir, version, join(here, '../../../cli/install.sh'))
  } else {
    fail('usage: publicar-downloads.mjs desktop <release folder> | cli <folder> <X.Y.Z>')
  }
  const live = await liveVersion(kind, plan)

  if (live && !newer(plan.version, live))
    fail(`${live} is already published; ${plan.version} is not newer`)
  console.log(`publishing ${kind} ${plan.version}${live ? ` over ${live}` : ''}`)
  for (const item of plan.files) await put(item, VERSIONED)
  for (const item of plan.files) await readBack(item)
  for (const item of plan.feeds) await put(item, NEVER_CACHED)
  for (const item of plan.feeds) await readBack(item)
  console.log(`done: ${kind} ${plan.version} is live at ${PUBLIC_URL}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(`publicar-downloads: ${error.message}`)
    process.exit(1)
  })
