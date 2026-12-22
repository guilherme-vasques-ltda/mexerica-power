// A turn cancelled in the Task ends its repetition: nothing starts again by itself.
import { bergaRequests, isLive } from '../dispatch-store'

import { endRepeat } from './state'

const TRIES = 3

type Task = { userId: string; teamId: string; sessionId: string }

async function repeatOf(task: Task) {
  const doc = await bergaRequests().findOne({
    userId: task.userId,
    teamId: task.teamId,
    status: 'running',
    steps: { $elemMatch: { sessionId: task.sessionId, repeat: { $exists: true } } },
  })

  return { doc, step: doc?.steps.find((candidate) => candidate.sessionId === task.sessionId) }
}

/** Whether this Task's attempt is over and only the checks are left. */
export const isVerifying = async (task: Task) =>
  (await repeatOf(task)).step?.repeat?.phase === 'verifying'

export async function cancelRepeat(task: Task) {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const { doc, step } = await repeatOf(task)

    if (!doc || !step || !isLive(step)) return false
    // Read again when another worker moved the step meanwhile.
    if (await endRepeat(doc, step, 'cancelled')) return true
  }

  return false
}
