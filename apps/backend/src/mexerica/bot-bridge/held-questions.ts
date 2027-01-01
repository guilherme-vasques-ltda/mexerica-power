// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { consultationOpen } from '../berga/consultation'

import type { Scope, Turn } from './store'

/** Leaves out a Berga step's question that may not go out now. */
export async function allowedOut(scope: Scope, turns: Turn[]) {
  const open = await Promise.all(
    turns.map(({ consultation, ...turn }) =>
      consultation
        ? consultationOpen(scope, { ...turn, consultation }, true)
        : Promise.resolve(true),
    ),
  )

  return turns.filter((_, index) => open[index])
}
