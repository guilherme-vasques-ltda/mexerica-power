import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import {
  channelGuideView,
  eligibleChannelGuide,
  normalizeChannelGuide,
} from '@/lib/agent/channel-guide'
import { agentConversations, getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const path = '/conversations/:sessionId/guide'
const guideBody = z
  .object({ guide: z.string(), guideRevision: z.number().int().nonnegative().safe() })
  .strict()

async function readableGuide(c: Context<{ Variables: AuthVariables }, typeof path>) {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'session_required', 'Sign in to access the channel guide.')
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'You are not a member of this team.')
  const channel = await getReadableConversation(c.req.param('sessionId'), userId, teamId)

  if (!channel || channel.teamId !== teamId || !eligibleChannelGuide(channel))
    throw new AppError(404, 'not_found', 'Channel guide not found.')

  return { channel, teamId, userId }
}

agent.get(path, async (c) => {
  const { channel, userId } = await readableGuide(c)

  c.header('Cache-Control', 'no-store')

  return c.json(channelGuideView(channel, userId))
})

agent.patch(
  path,
  bodyLimit({
    maxSize: 64 * 1024,
    onError: () => {
      throw new AppError(413, 'body_too_large', 'Channel guide request is too large.')
    },
  }),
  async (c) => {
    const { channel, teamId, userId } = await readableGuide(c)

    if (channel.userId !== userId)
      throw new AppError(403, 'forbidden', 'Only the channel owner can edit its guide.')
    if (channel.archivedAt)
      throw new AppError(409, 'guide_archived', 'Restore the channel before editing its guide.')
    const { guide: raw, guideRevision } = guideBody.parse(await c.req.json().catch(() => null))
    const guide = normalizeChannelGuide(raw)

    if (guide === undefined || guideRevision >= Number.MAX_SAFE_INTEGER)
      throw new AppError(400, 'invalid_guide', 'Invalid channel guide or revision.')
    const updated = await agentConversations().findOneAndUpdate(
      {
        _id: channel._id,
        sessionId: channel.sessionId,
        userId,
        teamId,
        kind: 'channel',
        external: { $exists: false },
        archivedAt: { $exists: false },
        group: channel.group ?? { $exists: false },
        agentSessionIds: channel.agentSessionIds ?? { $exists: false },
        participantIds: channel.participantIds ?? { $exists: false },
        ...(guideRevision === 0
          ? { $or: [{ guideRevision: 0 }, { guideRevision: { $exists: false } }] }
          : { guideRevision }),
      },
      {
        ...(guide ? { $set: { guide } } : { $unset: { guide: '' } }),
        $inc: { guideRevision: 1 },
      },
      { returnDocument: 'after' },
    )

    if (!updated) {
      // Recheck the team as well as channel access before responding to a race.
      await readableGuide(c)
      throw new AppError(
        409,
        'guide_conflict',
        'The channel guide changed. Reload the latest version.',
      )
    }
    c.header('Cache-Control', 'no-store')

    return c.json(channelGuideView(updated, userId))
  },
)
