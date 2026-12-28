import { createPrivateKey } from 'node:crypto'
import { appendFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { desktopUpdates } from '../../electron/mexerica/desktop-update-channel.ts'

import {
  desktopToolsApproval,
  githubApprovalApi,
  PUBLICATION_ENV,
} from './desktop-feed-approval.mjs'
import { approvedRecoveryInput, requirePublicCheckApproval } from './desktop-feed-external.mjs'
import { publishDesktopAnnouncement, stageDesktopFiles } from './desktop-feed-publication.mjs'
import { makeReceipt } from './desktop-feed-release.mjs'
import { desktopFeedStore } from './desktop-feed-store.mjs'

const [command, dir] = process.argv.slice(2)
const env = process.env

if (env.GITHUB_RUN_ATTEMPT !== '1')
  throw new Error('Dispatch a new run for another Desktop approval')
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
  attempt: env.GITHUB_RUN_ATTEMPT,
  artifact: env.ARTIFACT_ID,
  artifactDigest: env.ARTIFACT_DIGEST,
  previousTools: tools,
  policyDigest: policy.id,
}
const store = desktopFeedStore({
  R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
  R2_DOWNLOADS_ACCESS_KEY_ID: env.DESKTOP_FEED_R2_ACCESS_KEY_ID,
  R2_DOWNLOADS_SECRET_ACCESS_KEY: env.DESKTOP_FEED_R2_SECRET_ACCESS_KEY,
})
if (command === 'receipt') {
  const { receipt, sha256 } = await makeReceipt(dir, cut)

  await writeFile(join(env.RUNNER_TEMP, 'desktop-receipt.json'), receipt)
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
      `- Download artifact \`desktop-receipt-${cut.run}-${cut.attempt}\`; run the public \`before\` check after staging and use its line in the approval.`,
      `- Recovery policy epoch and SHA-256: \`${policy.epoch}\` / \`${policy.id}\``,
      `- Last approved tools: \`${tools.sha}\` (${tools.run === 'bootstrap' ? 'first publication baseline' : `run [${tools.run}](${api.runUrl}${tools.run})`})`,
      `- [Compare the exact tools commits](${api.repoUrl}/compare/${tools.sha}...${cut.workflow}); scoped diff SHA-256: \`${tools.digest}\``,
      '',
      'Release-sensitive paths changed since the last approval:',
      ...(tools.files.length === 0 ? ['- None'] : tools.files.map((file) => `- \`${file}\``)),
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
  requirePublicCheckApproval(
    await api.get(`/actions/runs/${cut.run}/approvals`),
    PUBLICATION_ENV,
    approval.sha256,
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
