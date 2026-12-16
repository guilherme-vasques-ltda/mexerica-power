import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAtlasError } from '../../electron/atlas/error.ts'
import { agentAvatarPick } from '../lib/agentAvatarChoices.ts'

import { channelsApi } from './channels-api.ts'
import { parseAtlasError } from './errors.ts'

test("a chat's agents lend their faces to posts, whoever owns the Bot", async () => {
  ;(globalThis as { window?: unknown }).window = {
    api: {
      agentListChannelAgents: async () => ({
        agents: [{ sessionId: 'teammates-bot', title: '書記官', ownerId: 'b', avatar: '07-ada' }],
      }),
    },
  }

  assert.equal(agentAvatarPick('teammates-bot'), undefined)
  await channelsApi.agentListChannelAgents('chat', 'team')
  assert.equal(agentAvatarPick('teammates-bot'), '07-ada')
})

test('guide requests forward channel, team, revision and errors through IPC', async () => {
  const args: unknown[][] = []
  const guide = { guide: 'Release notes', guideRevision: 7, canEdit: true, maxLength: 4000 }
  const conflict = buildAtlasError('Changed', 'guide_conflict', undefined, 409)

  ;(globalThis as { window?: unknown }).window = {
    api: {
      agentGetChannelGuide: (...call: unknown[]) => {
        args.push(call)

        return Promise.resolve(guide)
      },
      agentUpdateChannelGuide: (...call: unknown[]) => {
        args.push(call)

        return Promise.reject(conflict)
      },
    },
  }

  assert.equal(await channelsApi.agentGetChannelGuide('channel', 'team'), guide)
  await assert.rejects(
    channelsApi.agentUpdateChannelGuide('channel', 'team', { guide: '', guideRevision: 7 }),
    (error) => {
      assert.equal(error, conflict)
      assert.deepEqual(parseAtlasError(error), {
        message: 'Changed',
        code: 'guide_conflict',
        status: 409,
      })

      return true
    },
  )
  assert.deepEqual(args, [
    ['channel', 'team'],
    ['channel', 'team', { guide: '', guideRevision: 7 }],
  ])
})
