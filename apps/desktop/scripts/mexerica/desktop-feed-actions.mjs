import { createPrivateKey } from 'node:crypto'
import { appendFile } from 'node:fs/promises'

import { DESKTOP_FEED_PUBLIC_KEY } from '../../electron/mexerica/desktop-update-channel.ts'

import { publishDesktopAnnouncement } from './desktop-feed-publication.mjs'
import { makeReceipt } from './desktop-feed-release.mjs'
import { desktopFeedStore } from './desktop-feed-store.mjs'

const [command, dir] = process.argv.slice(2)
const env = process.env
const cut = {
  source: env.SOURCE_SHA,
  workflow: env.GITHUB_WORKFLOW_SHA,
  version: env.VERSION,
  run: env.GITHUB_RUN_ID,
  attempt: env.GITHUB_RUN_ATTEMPT,
  artifact: env.ARTIFACT_ID,
  artifactDigest: env.ARTIFACT_DIGEST,
}

if (command === 'receipt') {
  const { receipt, sha256 } = await makeReceipt(dir, cut)

  await appendFile(env.GITHUB_OUTPUT, `receipt=${receipt.toString('base64')}\ndigest=${sha256}\n`)
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    [
      '### Desktop publication approval',
      '',
      `- Version: \`${cut.version}\``,
      `- Source: \`${cut.source}\``,
      `- Release tools: \`${cut.workflow}\``,
      `- Run / attempt: \`${cut.run}\` / \`${cut.attempt}\``,
      `- Artifact: \`${cut.artifact}\` / SHA-256 \`${cut.artifactDigest}\``,
      `- Receipt SHA-256: \`${sha256}\``,
      '',
    ].join('\n'),
  )
} else if (command === 'publish') {
  if (!DESKTOP_FEED_PUBLIC_KEY) throw new Error('Desktop publication is not configured')
  const key = Buffer.from(env.DESKTOP_RELEASE_ED25519_PKCS8_B64 ?? '', 'base64')

  delete env.DESKTOP_RELEASE_ED25519_PKCS8_B64
  let privateKey

  try {
    privateKey = createPrivateKey({ key, format: 'der', type: 'pkcs8' })
  } finally {
    key.fill(0)
  }
  const store = desktopFeedStore({
    R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
    R2_DOWNLOADS_ACCESS_KEY_ID: env.DESKTOP_FEED_R2_ACCESS_KEY_ID,
    R2_DOWNLOADS_SECRET_ACCESS_KEY: env.DESKTOP_FEED_R2_SECRET_ACCESS_KEY,
  })
  const receipt = Buffer.from(env.APPROVED_RECEIPT ?? '', 'base64')

  await publishDesktopAnnouncement({
    dir,
    receipt,
    approval: { cut, sha256: env.APPROVED_DIGEST },
    privateKey,
    publicKey: DESKTOP_FEED_PUBLIC_KEY,
    store,
  })
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    `Published Desktop \`${cut.version}\` and verified readback.\n`,
  )
} else {
  throw new Error('Expected a Desktop receipt or publication command')
}
