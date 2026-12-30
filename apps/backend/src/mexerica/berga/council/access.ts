import { inviteSourceAccessible } from './invites'
import { councilNotFound, councilOrigin } from './policy'
import { councils } from './store'

import type { CouncilScope } from './types'

export async function accessCouncilDocument(scope: CouncilScope, id: string) {
  const doc = await councils().findOne({ _id: id, ...scope })

  if (!doc || !(await councilOrigin(scope, doc.originSessionId))) throw councilNotFound()
  if (doc.invite && !(await inviteSourceAccessible(scope, doc.invite, doc.originSessionId)))
    throw councilNotFound()

  return doc
}
