import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { onDefaultServer } from './default-server.ts'
import { RELEASE_SIGNING_PUBLIC_KEY, signedByRelease } from './release-signing.ts'
import {
  signatureUrl,
  UPDATE_FEED_URL,
  readSignedUpdateFeed,
  verifiedFeed,
} from './signed-update-feed.ts'

import type { AppUpdater } from 'electron-updater'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const testKey = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64')
const feed = 'version: 9.9.9\nfiles:\n  - url: Mexerica-9.9.9-arm64.zip\n'
const signature = sign(null, Buffer.from(feed), privateKey).toString('base64')
const feedUrl = new URL(`${UPDATE_FEED_URL}/latest-mac.yml?noCache=1`)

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
    testKey,
  )

  assert.equal(text, feed)
})

test('a feed that is unsigned, signed by another key or changed is refused', async () => {
  const other = generateKeyPairSync('ed25519').privateKey
  const cases: Record<string, string>[] = [
    { '/desktop/stable/latest-mac.yml': feed },
    {
      '/desktop/stable/latest-mac.yml': feed,
      '/desktop/stable/latest-mac.yml.sig': sign(null, Buffer.from(feed), other).toString('base64'),
    },
    {
      '/desktop/stable/latest-mac.yml': feed.replace('9.9.9', '9.9.8'),
      '/desktop/stable/latest-mac.yml.sig': signature,
    },
    { '/desktop/stable/latest-mac.yml': feed, '/desktop/stable/latest-mac.yml.sig': 'short' },
  ]

  for (const files of cases)
    await assert.rejects(verifiedFeed(site(files), feedUrl, testKey), /not signed/u)
})

test('the shipped key refuses a feed signed by any other key', () => {
  assert.equal(Buffer.from(RELEASE_SIGNING_PUBLIC_KEY, 'base64').length, 32)
  assert.equal(signedByRelease(Buffer.from(feed), signature), false)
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

  readSignedUpdateFeed(updater)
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
  assert.deepEqual(requested.sort(), [
    '/desktop/stable/latest-mac.yml',
    '/desktop/stable/latest-mac.yml.sig',
  ])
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
