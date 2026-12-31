import { config } from '@/config'
import { createMemoryRecord } from '@/lib/agent/memory-native/store/records'

import { secretIn } from '../personal-areas-tools/secrets'

import { saveAreaCapture } from './capture-areas'
import { areaAllowed, AUTO_TAG, captureGuard, captureSource } from './capture-guard'
import { classifyCapture } from './capture-rule'
import { allows, preferences } from './settings'

import type { Source } from './capture-guard'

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
  const guard = captureGuard(source, draft.fingerprint, item, prefs.revision, owner.server)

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
