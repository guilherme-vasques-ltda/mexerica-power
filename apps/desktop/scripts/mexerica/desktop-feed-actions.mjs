import { createPrivateKey } from 'node:crypto'
import { appendFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { desktopUpdates } from '../../electron/mexerica/desktop-update-channel.ts'

import {
  desktopReceiptAttempt,
  desktopToolsApproval,
  githubApprovalApi,
} from './desktop-feed-approval.mjs'
import { approvedRecoveryInput } from './desktop-feed-external.mjs'
import { publishDesktopAnnouncement, stageDesktopFiles } from './desktop-feed-publication.mjs'
import { makeReceipt } from './desktop-feed-release.mjs'
import { desktopFeedStore } from './desktop-feed-store.mjs'

const [command, dir] = process.argv.slice(2)
const env = process.env

const receiptAttempt = desktopReceiptAttempt(
  command,
  env.GITHUB_RUN_ATTEMPT,
  env.APPROVED_RECEIPT_ATTEMPT,
)
const api = githubApprovalApi(env)
const policy = approvedRecoveryInput(env.SIGNED_POLICY, desktopUpdates)

if (!policy.publicKey) throw new Error('Desktop publication is revoked')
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
  attempt: receiptAttempt,
  artifact: env.ARTIFACT_ID,
  artifactDigest: env.ARTIFACT_DIGEST,
  previousTools: tools,
  policyDigest: policy.id,
}
const store = desktopFeedStore({
  files: {
    R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
    R2_DOWNLOADS_ACCESS_KEY_ID: env.DESKTOP_FEED_FILES_ACCESS_KEY_ID,
    R2_DOWNLOADS_SECRET_ACCESS_KEY: env.DESKTOP_FEED_FILES_SECRET_ACCESS_KEY,
  },
  announcements: {
    R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
    R2_DOWNLOADS_ACCESS_KEY_ID: env.DESKTOP_FEED_ANNOUNCEMENT_ACCESS_KEY_ID,
    R2_DOWNLOADS_SECRET_ACCESS_KEY: env.DESKTOP_FEED_ANNOUNCEMENT_SECRET_ACCESS_KEY,
  },
})
if (command === 'receipt') {
  const { receipt, sha256 } = await makeReceipt(dir, cut)

  await writeFile(join(env.RUNNER_TEMP, 'desktop-receipt.json'), receipt)
  await appendFile(
    env.GITHUB_OUTPUT,
    `receipt=${receipt.toString('base64')}\ndigest=${sha256}\nattempt=${receiptAttempt}\n`,
  )
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    [
      '### Desktop publication approval',
      '',
      `- Version: \`${cut.version}\``,
      `- Source: \`${cut.source}\``,
      `- Release tools: \`${cut.workflow}\``,
      `- [App changes since the last approval](${api.repoUrl}/compare/${tools.source}...${cut.source}) and [what main has that this version does not](${api.repoUrl}/compare/${cut.source}...${cut.workflow})`,
      `- Run / attempt: \`${cut.run}\` / \`${cut.attempt}\``,
      `- Artifact: \`${cut.artifact}\` / SHA-256 \`${cut.artifactDigest}\``,
      `- Receipt SHA-256: \`${sha256}\``,
      `- Download artifact \`desktop-receipt-${cut.run}-${cut.attempt}\` and review the full public \`before\` check before approving.`,
      `- Recovery policy epoch and SHA-256: \`${policy.epoch}\` / \`${policy.id}\``,
      `- Last approved tools: \`${tools.sha}\` (${tools.run === 'bootstrap' ? 'first publication baseline' : `run [${tools.run}](${api.runUrl}${tools.run})`})`,
      `- [Compare the exact tools commits](${api.repoUrl}/compare/${tools.sha}...${cut.workflow}); scoped diff SHA-256: \`${tools.digest}\``,
      '',
      'Release-sensitive paths changed since the last approval:',
      ...(tools.files.length === 0 ? ['- None'] : tools.files.map((file) => `- \`${file}\``)),
      ...tools.undone.map((file) => `- \`${file}\` (changed and undone; not in the comparison)`),
      '',
    ].join('\n'),
  )
} else if (command === 'stage' || command === 'publish') {
  const receipt = Buffer.from(env.APPROVED_RECEIPT ?? '', 'base64')
  const approval = { cut, sha256: env.APPROVED_DIGEST }

  if (command === 'stage') {
    await stageDesktopFiles({ dir, receipt, approval, store })
    await appendFile(
      env.GITHUB_STEP_SUMMARY,
      'Versioned files staged and verified at the origin. The announcement is unchanged.\n',
    )
    process.exit(0)
  }
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    `Publication attempt \`${env.GITHUB_RUN_ATTEMPT}\` uses the original receipt and artifact.\n`,
  )
  const key = Buffer.from(env.DESKTOP_RELEASE_ED25519_PKCS8_B64 ?? '', 'base64')

  delete env.DESKTOP_RELEASE_ED25519_PKCS8_B64
  let privateKey

  try {
    privateKey = createPrivateKey({ key, format: 'der', type: 'pkcs8' })
  } finally {
    key.fill(0)
  }
  await publishDesktopAnnouncement({
    dir,
    receipt,
    approval,
    privateKey,
    policy,
    store,
    record: async ({ liveDigest, backupDigest, epoch }) => {
      await appendFile(
        env.GITHUB_STEP_SUMMARY,
        `Desktop rollback: epoch \`${epoch}\`, expected announcement \`${liveDigest}\`, saved backup \`${backupDigest}\`.\n`,
      )
    },
  })
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    `Published Desktop \`${cut.version}\` and verified the origin. Run the public \`after\` check with the same receipt.\n`,
  )
} else {
  throw new Error('Expected a Desktop receipt, staging or publication command')
}
