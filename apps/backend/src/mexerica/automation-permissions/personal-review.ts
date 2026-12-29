import { createHmac } from 'node:crypto'

import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { personalContext } from './personal-context'
import { scopeStillExists } from './personal-data'
import { displayPersonalRoutine } from './personal-presentation'
import { personalReadScope } from './personal-scope'

import type { PersonalContext } from './personal-context'
import type { ReadScope } from './personal-scope'
import type { PermissionScope } from './store'

export const reviewInput = z
  .object({
    scope: personalReadScope,
    basis: z.string().length(64),
    editorRevision: z.int().nonnegative(),
    creation: z.int().positive().nullable(),
  })
  .strict()
export const confirmationInput = reviewInput.extend({
  receipt: z.string().length(64),
  version: z.guid().nullable(),
  until: z.number().int(),
})
export const reviewMs = 5 * 60_000
export const changed = () =>
  new AppError(409, 'personal_read_changed', 'This access changed. Reload and review it again.')

export function previewReceipt(
  context: PersonalContext,
  scope: ReadScope,
  creation: number | null,
  version: string | null,
  until: number,
) {
  return createHmac('sha256', config.auth.jwtSecret ?? '')
    .update(
      JSON.stringify([
        context.basis,
        context.trigger.configRevision ?? 0,
        displayPersonalRoutine(context),
        scope,
        creation,
        version,
        until,
      ]),
    )
    .digest('hex')
}

export async function checkedContext(
  owner: PermissionScope,
  { basis, editorRevision, scope, creation }: z.infer<typeof reviewInput>,
) {
  const context = await personalContext(owner)

  if (
    !context ||
    context.basis !== basis ||
    (context.trigger.configRevision ?? 0) !== editorRevision ||
    !context.areas.includes(scope.area) ||
    !(await scopeStillExists(context.dataOwner, scope, creation))
  )
    throw changed()

  return context
}
