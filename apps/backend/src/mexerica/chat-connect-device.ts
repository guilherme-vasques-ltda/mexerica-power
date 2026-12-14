import { ObjectId } from 'mongodb'

import { getTeamMembership } from '@/lib/identity'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { devices } from '@/lib/vault'

import { answerChatConnect } from './chat-connect-answer'
import { concludeChatConnect } from './chat-connect-mcp-select'
import { botAudience } from './plugins/audience'

import type { ChatAnswerDeps } from './chat-connect-answer'
import type { ClientSession } from 'mongodb'

type Receipt = {
  userId: string
  teamId: string
  botId: string
  sessionId: string
  requestId: string
  serverId: string
  deviceId: string
  revision: string
  fingerprint: string
  expiresAt: number
}

type Owner = Pick<Receipt, 'userId' | 'teamId' | 'sessionId' | 'requestId' | 'deviceId'>
type VerifiedDevice = {
  verified(owner: Owner): Promise<Receipt | null>
  active(receipt: Receipt): Promise<boolean>
  consume(receipt: Receipt, session: ClientSession): Promise<boolean>
}

export async function completeDeviceCard(
  owner: Owner,
  deps: ChatAnswerDeps,
  device?: VerifiedDevice,
) {
  if (!device) return false
  const proof = await device.verified(owner)

  if (
    !proof ||
    proof.userId !== owner.userId ||
    proof.teamId !== owner.teamId ||
    proof.sessionId !== owner.sessionId ||
    proof.requestId !== owner.requestId ||
    proof.deviceId !== owner.deviceId ||
    proof.botId !== owner.sessionId ||
    !/^[a-f0-9]{24}$/u.test(proof.serverId) ||
    !/^[a-f0-9]{64}$/u.test(proof.fingerprint) ||
    !Number.isSafeInteger(proof.expiresAt) ||
    proof.expiresAt <= Date.now() ||
    !(await device.active(proof))
  )
    return false
  const { userId, teamId, sessionId, requestId, serverId, botId } = proof
  const member = await getTeamMembership(userId, teamId)

  if (
    member?.role !== 'ADMINISTRATOR' ||
    (await botAudience({ userId, teamId }, botId)) !== 'owner'
  )
    return false
  const result = await answerChatConnect(
    {
      userId,
      teamId,
      sessionId,
      requestId,
      connection: `mcp:${serverId}`,
      botIds: [botId],
      role: member.role,
    },
    {
      ...deps,
      conclude: (args) =>
        concludeChatConnect({
          ...args,
          bindDevice: async (session) => {
            const server = await teamMcpServers().findOne(
              { _id: new ObjectId(serverId), teamId },
              { session },
            )
            const enrolled = await devices().findOne(
              { _id: proof.deviceId, userId, state: 'enrolled', computer: { $exists: false } },
              { session },
            )

            if (
              !server ||
              server.headers.length ||
              server.updatedAt.toISOString() !== proof.revision ||
              !enrolled ||
              proof.expiresAt <= Date.now() ||
              !(await device.active(proof)) ||
              !(await device.consume(proof, session))
            )
              throw new Error('MCP consent expired')
          },
        }),
    },
  )

  return result.forThisBot
}
