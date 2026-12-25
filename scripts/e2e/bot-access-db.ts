// The Bot-access scenarios' reads and writes of the E2E database, where no route serves them.
import { inDatabase } from './database.ts'

import type { Stack } from './stack.ts'

type StoredAccess = {
  awsRoleIds?: string[]
  deviceIds?: string[]
  resendIntegrationIds?: string[]
  allCredentials?: boolean
  allDevices?: boolean
} | null

/** A Bot's stored credentialAccess, by its name; null until there is one. */
export function botNamed(stack: Stack, title: string) {
  return JSON.parse(
    inDatabase(
      stack.mongoUri,
      `const bot = await db.collection('agent_conversations').findOne({ title: process.argv[2], avatar: { $exists: true } })
    console.log(JSON.stringify(bot && { sessionId: bot.sessionId, access: bot.credentialAccess ?? null }))`,
      title,
    ),
  ) as { sessionId: string; access: StoredAccess } | null
}

/** Updates a Bot's record where no route does what a scenario needs. */
export function updateBot(stack: Stack, sessionId: string, update: object) {
  inDatabase(
    stack.mongoUri,
    `await db.collection('agent_conversations').updateOne({ sessionId: process.argv[2] }, JSON.parse(process.argv[3]))`,
    sessionId,
    JSON.stringify(update),
  )
}
