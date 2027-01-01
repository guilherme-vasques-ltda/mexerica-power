import { config } from '@/config'
import { saveAreaCapture } from '@/mexerica/memory-control/capture-areas'
import {
  areaAllowed,
  AUTO_TAG,
  captureGuard,
  captureSource,
} from '@/mexerica/memory-control/capture-guard'
import { classifyCapture } from '@/mexerica/memory-control/capture-rule'
import { preferenceKey } from '@/mexerica/memory-control/review-policy'
import { allows, preferences } from '@/mexerica/memory-control/settings'
import { secretIn } from '@/mexerica/personal-areas-tools/secrets'

import { availableTo } from './availability'
import { createMemoryRecord } from './records'
import { agentMemories, LIVE_RECORD_FILTER } from './shared'

import type { KnownTopic, Source } from '@/mexerica/memory-control/capture-guard'

/** Whether a live memory this conversation can use already states the same preference. */
function knownTopic({ userId, teamId, sessionId, bot }: Source): KnownTopic {
  return async (topic, prefs, session) => {
    const pool = agentMemories().find(
      {
        teamId,
        ownerUserId: userId,
        scope: 'personal',
        restrictedToSessionId: bot ? sessionId : { $exists: false },
        $and: [LIVE_RECORD_FILTER, await availableTo(userId, teamId, sessionId, prefs)],
      },
      { session, projection: { text: 1 }, maxTimeMS: 500 },
    )

    for await (const row of pool) if (preferenceKey(row.text) === topic) return true

    return false
  }
}

/** Called only after the app's direct owner turn is bound, before model output. */
export async function captureOwnerTurn(source: Source, typed?: string) {
  const { userId, teamId, sessionId } = source
  const owner = { userId, teamId, server: config.auth.publicBaseUrl }

  if (typed !== undefined && !classifyCapture(typed)) return
  const prefs = await preferences(owner)

  if (!prefs.captureEnabled || !allows(prefs, sessionId)) return
  const draft = await captureSource(source, prefs)

  if (!draft || (typed !== undefined && draft.text !== typed.trim())) return
  const item = classifyCapture(draft.text)

  if (!item || (await secretIn([draft.text, draft.name]))) return
  const guard = captureGuard(
    source,
    draft.fingerprint,
    item,
    prefs.revision,
    owner.server,
    knownTopic(source),
  )

  if (item.area === 'memory') {
    return createMemoryRecord({
      scope: 'personal',
      ownerUserId: userId,
      teamId,
      type: 'fact',
      text: item.text,
      categories: [AUTO_TAG, draft.name],
      source: 'auto_ingest',
      conversationId: sessionId,
      captureGuard: guard,
      ...(source.bot ? { restrictedToSessionId: sessionId } : {}),
    })
  }

  if (!(await areaAllowed(owner, item.area))) return
  const actor = { userId, teamId, sessionId, ...(draft.botId ? { botId: draft.botId } : {}) }

  return saveAreaCapture(owner, actor, item, draft.name, guard)
}
