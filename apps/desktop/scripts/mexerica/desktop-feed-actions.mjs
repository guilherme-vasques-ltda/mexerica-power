import { createPrivateKey } from 'node:crypto'
import { appendFile } from 'node:fs/promises'

import { readDesktopRecovery } from '../../electron/mexerica/desktop-feed-recovery.ts'
import { DESKTOP_RECOVERY, desktopUpdates } from '../../electron/mexerica/desktop-update-channel.ts'

import { desktopToolsApproval, githubApprovalApi } from './desktop-feed-approval.mjs'
import { publishDesktopAnnouncement } from './desktop-feed-publication.mjs'
import { makeReceipt } from './desktop-feed-release.mjs'
import { desktopFeedStore } from './desktop-feed-store.mjs'

const [command, dir] = process.argv.slice(2)
const env = process.env

if (env.GITHUB_RUN_ATTEMPT !== '1')
  throw new Error('Dispatch a new run for another Desktop approval')
const api = githubApprovalApi(env)
const tools = await desktopToolsApproval({
  ...api,
  head: env.GITHUB_WORKFLOW_SHA,
  runId: env.GITHUB_RUN_ID,
  bootstrap: env.APPROVED_BASELINE,
})
const cut = {
  source: env.SOURCE_SHA,
  workflow: env.GITHUB_WORKFLOW_SHA,
  version: env.VERSION,
  run: env.GITHUB_RUN_ID,
  attempt: env.GITHUB_RUN_ATTEMPT,
  artifact: env.ARTIFACT_ID,
  artifactDigest: env.ARTIFACT_DIGEST,
  previousTools: tools,
}
const store = desktopFeedStore({
  R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
  R2_DOWNLOADS_ACCESS_KEY_ID: env.DESKTOP_FEED_R2_ACCESS_KEY_ID,
  R2_DOWNLOADS_SECRET_ACCESS_KEY: env.DESKTOP_FEED_R2_SECRET_ACCESS_KEY,
})
const currentPolicy = async () => {
  if (!desktopUpdates.recovery) throw new Error('Desktop publication is not configured')
  const bytes = await store.readEdge(DESKTOP_RECOVERY)

  return readDesktopRecovery(
    bytes.toString('utf8'),
    desktopUpdates.publicKey,
    desktopUpdates.recovery,
  )
}

if (command === 'receipt') {
  const policy = await currentPolicy()

  if (!policy.publicKey) throw new Error('Desktop publication is revoked')
  const { receipt, sha256 } = await makeReceipt(dir, cut)

  await appendFile(
    env.GITHUB_OUTPUT,
    `receipt=${receipt.toString('base64')}\ndigest=${sha256}\npolicy=${policy.id}\n`,
  )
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
      `- Recovery policy epoch and SHA-256: \`${policy.epoch}\` / \`${policy.id}\``,
      `- Last approved tools: \`${tools.sha}\` (${tools.run === 'bootstrap' ? 'first publication baseline' : `run [${tools.run}](${api.runUrl}${tools.run})`})`,
      `- [Compare the exact tools commits](${api.repoUrl}/compare/${tools.sha}...${cut.workflow}); scoped diff SHA-256: \`${tools.digest}\``,
      '',
      'Release-sensitive paths changed since the last approval:',
      ...(tools.files.length === 0 ? ['- None'] : tools.files.map((file) => `- \`${file}\``)),
      '',
    ].join('\n'),
  )
} else if (command === 'publish') {
  const policy = await currentPolicy()

  if (!policy.publicKey || policy.id !== env.APPROVED_POLICY)
    throw new Error('Desktop publication policy differs from the approved policy')
  const key = Buffer.from(env.DESKTOP_RELEASE_ED25519_PKCS8_B64 ?? '', 'base64')

  delete env.DESKTOP_RELEASE_ED25519_PKCS8_B64
  let privateKey

  try {
    privateKey = createPrivateKey({ key, format: 'der', type: 'pkcs8' })
  } finally {
    key.fill(0)
  }
  const receipt = Buffer.from(env.APPROVED_RECEIPT ?? '', 'base64')

  await publishDesktopAnnouncement({
    dir,
    receipt,
    approval: { cut, sha256: env.APPROVED_DIGEST },
    privateKey,
    policy,
    confirmPolicy: async (expected) => {
      if ((await currentPolicy()).id !== expected.id)
        throw new Error('Desktop publication policy changed while publishing')
    },
    store,
  })
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    `Published Desktop \`${cut.version}\` and verified readback.\n`,
  )
} else {
  throw new Error('Expected a Desktop receipt or publication command')
}
