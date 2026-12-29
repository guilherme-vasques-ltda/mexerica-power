import { appendFile } from 'node:fs/promises'

import { desktopUpdates } from '../../electron/mexerica/desktop-update-channel.ts'

import { approvedRecoveryInput } from './desktop-feed-external.mjs'
import { restoreDesktopAnnouncement } from './desktop-feed-publication.mjs'
import { desktopFeedStore } from './desktop-feed-store.mjs'

const env = process.env
const policy = approvedRecoveryInput(env.SIGNED_POLICY, desktopUpdates)
const { LIVE_DIGEST: liveDigest, BACKUP_DIGEST: backupDigest } = env

await restoreDesktopAnnouncement({
  store: desktopFeedStore({
    announcements: {
      R2_ACCOUNT_ID: env.DESKTOP_FEED_R2_ACCOUNT_ID,
      R2_DOWNLOADS_ACCESS_KEY_ID: env.DESKTOP_FEED_ANNOUNCEMENT_ACCESS_KEY_ID,
      R2_DOWNLOADS_SECRET_ACCESS_KEY: env.DESKTOP_FEED_ANNOUNCEMENT_SECRET_ACCESS_KEY,
    },
  }),
  policy,
  liveDigest,
  backupDigest,
})
await appendFile(
  env.GITHUB_STEP_SUMMARY,
  `Desktop rollback restored \`${backupDigest}\` at the origin.\n`,
)
