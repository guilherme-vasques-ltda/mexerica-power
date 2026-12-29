import { actionUnavailable, councilChanged } from './policy'
import { councilView, expiredCouncilRound, settleCouncilRound, stoppedCouncilRound } from './round'
import { accessCouncilDocument } from './service'
import { isOpen, saveRound } from './store'

import type { CouncilRound, CouncilScope } from './types'

export type CouncilControl = 'pause' | 'resume' | 'stop' | 'finish'

function controlRound(round: CouncilRound, action: CouncilControl, now: Date): CouncilRound {
  if (!isOpen(round)) return round
  if (round.deadlineAt <= now) return expiredCouncilRound(round)
  if (action === 'finish') return settleCouncilRound(round, now)
  if (action === 'stop') return stoppedCouncilRound(round, now)
  if (action === 'pause' && (round.status === 'queued' || round.status === 'running'))
    return { ...round, status: 'paused', statusSince: now }
  if (action === 'resume' && round.status === 'paused')
    return { ...round, status: round.claim ? 'running' : 'queued', statusSince: now }
  if (
    (action === 'pause' && round.status === 'paused') ||
    (action === 'resume' && (round.status === 'queued' || round.status === 'running'))
  )
    return round
  throw actionUnavailable()
}

export async function controlCouncil(
  scope: CouncilScope,
  id: string,
  version: number,
  action: CouncilControl,
) {
  // A concurrent result or claim in the same review must not defeat a requested stop.
  for (let attempt = 0; attempt < 8; attempt++) {
    const doc = await accessCouncilDocument(scope, id)

    if (doc.current.version !== version) throw councilChanged()
    const round = controlRound(doc.current, action, new Date())

    if (round === doc.current) return councilView(doc)
    const saved = await saveRound(doc, round)

    if (saved) return councilView(saved)
  }
  throw councilChanged()
}
