// The owner operations on the person's own Capy connection, once the session is checked.
import { AppError } from '@/lib/errors'
import { authenticateToken } from '@/lib/identity/auth'

import { capyAuthority, personalCapy } from './personal-capy'
import { capyLinks } from './personal-capy-links'
import { capyFilesOn, saveCapyFile } from './personal-capy-save'

import type { operation } from './operations'
import type { CapyFilesDeps } from './personal-capy-save'
import type { takeMcpSlot } from './rate-limit'
import type { Scope } from './store'
import type { Context } from 'hono'
import type { ClientSession } from 'mongodb'
import type { z } from 'zod'

export type PersonalOp = Extract<z.infer<typeof operation>, { kind: `capy-${string}` }>

export const isPersonalCapy = (op: z.infer<typeof operation>): op is PersonalOp =>
  op.kind.startsWith('capy-')

export async function answerPersonalCapy(
  c: Context,
  sessionId: string,
  scope: Scope,
  op: PersonalOp,
  takeSlot: typeof takeMcpSlot,
  /** Null where saving a Captain's files is switched off. */
  files: CapyFilesDeps | null,
) {
  const slot = await takeSlot(`personal-capy:${scope.teamId}:${scope.userId}`)

  if (slot === 'limited') {
    c.header('Retry-After', '1')

    return c.body(null, 429)
  }
  if (slot === 'unavailable') throw new AppError(503, 'bridge_temporary', 'Operação indisponível.')
  const token = /^Bearer (\S+)$/u.exec(c.req.header('Authorization') ?? '')?.[1]

  const checkSession = async (session: ClientSession) => {
    const live = token && (await authenticateToken(token, false, session))

    if (!live || live.sessionId !== sessionId || live.user.id !== scope.userId)
      throw new AppError(403, 'bridge_session_required', 'Use a sessão humana do aplicativo.')
  }
  const offered = files && capyFilesOn(files) ? files : null

  if (op.kind === 'capy-save-file') {
    if (!offered) throw new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')

    return c.json(await saveCapyFile(scope, op, capyAuthority(scope, checkSession), offered))
  }
  if (op.kind === 'capy-tree' || op.kind === 'capy-sources' || op.kind === 'capy-link')
    return c.json(await capyLinks(scope, op, checkSession))

  return c.json(
    await personalCapy(
      scope,
      // Where files are not offered, asking for them changes nothing.
      op.kind === 'capy-history' && !offered ? { ...op, files: undefined } : op,
      checkSession,
    ),
  )
}
