import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { onDefaultServer } from './default-server.ts'
import {
  DESKTOP_FEED_PATH,
  DESKTOP_RECOVERY,
  desktopUpdateChannel,
  desktopUpdates,
} from './desktop-update-channel.ts'
import { RELEASE_SIGNING_PUBLIC_KEY, signedByRelease, signedMessage } from './release-signing.ts'
import {
  highestVersionFile,
  signatureUrl,
  UPDATE_FEED_URL,
  readSignedUpdateFeed,
  verifiedFeed,
} from './signed-update-feed.ts'

import type { AppUpdater } from 'electron-updater'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const testKey = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64')
const feed = 'version: 9.9.9\nfiles:\n  - url: Mexerica-9.9.9-arm64.zip\n'
const signed = (text: string, key = privateKey, name = 'desktop/stable/latest-mac.yml') =>
  sign(null, signedMessage(name, Buffer.from(text)), key).toString('base64')
const signature = signed(feed)
const legacy = desktopUpdateChannel(null)
const feedUrl = new URL(`${legacy.url}/latest-mac.yml?noCache=1`)
const legacyTrust = { path: legacy.path, publicKey: testKey }

function site(files: Record<string, string>) {
  return (url: URL) => Promise.resolve(files[url.pathname] ?? null)
}

test('a feed signed with the release key is read', async () => {
  const text = await verifiedFeed(
    site({
      '/desktop/stable/latest-mac.yml': feed,
      '/desktop/stable/latest-mac.yml.sig': `${signature}\n`,
    }),
    feedUrl,
    legacyTrust,
  )

  assert.equal(text, feed)
})

test('a feed that is unsigned, signed by another key or changed is refused', async () => {
  const other = generateKeyPairSync('ed25519').privateKey
  const cases: Record<string, string>[] = [
    { '/desktop/stable/latest-mac.yml': feed },
    {
      '/desktop/stable/latest-mac.yml': feed,
      '/desktop/stable/latest-mac.yml.sig': signed(feed, other),
    },
    {
      // Signed for another feed file: valid only where it was published.
      '/desktop/stable/latest-mac.yml': feed,
      '/desktop/stable/latest-mac.yml.sig': signed(feed, privateKey, 'desktop/stable/latest.yml'),
    },
    {
      '/desktop/stable/latest-mac.yml': feed.replace('9.9.9', '9.9.8'),
      '/desktop/stable/latest-mac.yml.sig': signature,
    },
    { '/desktop/stable/latest-mac.yml': feed, '/desktop/stable/latest-mac.yml.sig': 'short' },
  ]

  for (const files of cases)
    await assert.rejects(verifiedFeed(site(files), feedUrl, legacyTrust), /not signed/u)
})

test('the shipped key refuses a feed signed by any other key', () => {
  assert.equal(Buffer.from(RELEASE_SIGNING_PUBLIC_KEY, 'base64').length, 32)
  assert.equal(
    signedByRelease('desktop/stable/latest-mac.yml', Buffer.from(feed), signature),
    false,
  )
})

test('a missing signature is refused as unsigned, and other failures pass through', async () => {
  const missing = Object.assign(new Error('HTTP 404'), { statusCode: 404 })
  const offline = Object.assign(new Error('net::ERR_INTERNET_DISCONNECTED'), {})
  const answer = (sig: Error) => (url: URL) =>
    url.pathname.endsWith('.sig') ? Promise.reject(sig) : Promise.resolve(feed)

  await assert.rejects(
    verifiedFeed(answer(missing), feedUrl, legacyTrust),
    /not signed with the release key/u,
  )
  await assert.rejects(
    verifiedFeed(answer(offline), feedUrl, legacyTrust),
    /ERR_INTERNET_DISCONNECTED/u,
  )
})

test('a signed feed older than one seen before is refused', async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'feed-')), 'highest.json')
  const highest = highestVersionFile(state)
  const read = (version: string) => {
    const text = feed.replace('9.9.9', version)

    return verifiedFeed(
      site({
        '/desktop/stable/latest-mac.yml': text,
        '/desktop/stable/latest-mac.yml.sig': signed(text),
      }),
      feedUrl,
      { ...legacyTrust, highest },
    )
  }

  await read('1.2.0')
  await read('1.10.0')
  await read('1.10.0')
  await assert.rejects(read('1.9.9'), /names 1\.9\.9, older than 1\.10\.0/u)
  await assert.rejects(read('1.9.9'), { offers: '1.9.9' })
  assert.equal(highestVersionFile(state).read(), '1.10.0')
  writeFileSync(state, '{"version": "1.10')
  assert.throws(() => highestVersionFile(state).read(), SyntaxError)
  assert.equal(highestVersionFile(`${state}.missing`).read(), null)
})

test('the signature sits beside the feed file', () => {
  assert.equal(
    signatureUrl(feedUrl).href,
    'https://download.mexerica.app/desktop/stable/latest-mac.yml.sig?noCache=1',
  )
})

test('the updater reads the download site through the signed provider', async () => {
  let options: { provider: string; url: string; updateProvider: unknown } | undefined
  const updater = {
    setFeedURL: (value: typeof options) => {
      options = value
    },
  } as unknown as AppUpdater

  readSignedUpdateFeed(updater, join(mkdtempSync(join(tmpdir(), 'feed-')), 'highest.json'))
  assert.equal(options?.provider, 'custom')
  assert.equal(options?.url, UPDATE_FEED_URL)

  const { build } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as { build: { publish: { url: string } } }

  assert.equal(build.publish.url, UPDATE_FEED_URL)

  const requested: string[] = []
  const Provider = options?.updateProvider as new (...args: unknown[]) => {
    getLatestVersion: () => Promise<unknown>
  }
  const provider = new Provider(
    { provider: 'custom', url: UPDATE_FEED_URL },
    { channel: 'latest', isAddNoCacheQuery: false },
    {
      isUseMultipleRangeRequest: false,
      platform: 'darwin',
      executor: {
        request: (request: { path: string }) => {
          requested.push(request.path)

          return Promise.resolve(request.path.endsWith('.sig') ? signature : feed)
        },
      },
    },
  )

  await assert.rejects(provider.getLatestVersion(), /not signed with the release key/u)
  assert.deepEqual(
    requested.sort(),
    desktopUpdates.path === DESKTOP_FEED_PATH
      ? [`/${DESKTOP_RECOVERY}`]
      : ['/desktop/stable/latest-mac.yml', '/desktop/stable/latest-mac.yml.sig'],
  )
})

test('updates follow only the default backend, by scheme, host and port', () => {
  assert.equal(onDefaultServer('https://api.mexerica.app'), true)
  assert.equal(onDefaultServer('https://api.mexerica.app.'), true)
  assert.equal(onDefaultServer('https://api.mexerica.app/'), true)
  assert.equal(onDefaultServer('http://api.mexerica.app'), false)
  assert.equal(onDefaultServer('https://api.mexerica.app:8443'), false)
  assert.equal(onDefaultServer('https://self-hosted.example'), false)
  assert.equal(onDefaultServer('not a url'), false)
})
