// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What one task spent so far, read from the service, for the worker's spend watch (MEP-1421).
import { z } from 'zod'

import { id, parse, remoteInput, validate } from './rest-shared'

import type { Adapter } from './adapter'
import type { ApiRequest } from './rest-shared'

const amount = z.union([z.number(), z.string()]).nullish()
const known = (value: unknown, scale = 1) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value / scale : undefined

/** Capy: the conversation's credit total (`usage.totalCredits`). */
export const capySpend =
  (request: ApiRequest): NonNullable<Adapter['spend']> =>
  async (target, token, remote) => {
    validate(target, 'capy')
    remoteInput(remote)
    const thread = parse(
      z.object({
        id,
        projectId: id.nullable(),
        usage: z.object({ totalCredits: amount }).nullish(),
      }),
      await request('capy', token, `/threads/${remote.id}`),
    )

    if (thread.id !== remote.id || thread.projectId !== target.project) return undefined

    return known(thread.usage?.totalCredits)
  }
