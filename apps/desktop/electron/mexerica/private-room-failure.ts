// Private conversations (MEP-396): every failure crosses IPC as one stable
// `private_*` code, so the renderer shows it in the person's language and a
// raw server or IPC text never reaches the screen.
import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'

/** The codes the renderer translates (src/mexerica/private-room/failure.ts). */
export const PRIVATE_FAILURES = [
  'private_no_vault_device',
  'private_keys_unreadable',
  'private_no_host',
  'private_bot_unavailable',
  'private_host_changed',
  'private_needs_confirmation',
  'private_unavailable',
  'private_room_full',
  'private_failed',
] as const
export type PrivateFailure = (typeof PRIVATE_FAILURES)[number]

const ours = (code: string | undefined): code is PrivateFailure =>
  (PRIVATE_FAILURES as readonly (string | undefined)[]).includes(code)

export const fail = (code: PrivateFailure, message: string) => buildAtlasError(message, code)

/** Any other failure as one of ours: a raw server or IPC text never reaches the screen. */
export function asFailure(error: unknown, notFound: PrivateFailure = 'private_failed'): Error {
  const { code } = atlasErrorInfo(error)

  if (ours(code)) return error as Error
  if (code === 'not_found') return fail(notFound, 'The private conversation is not available.')
  if (code === 'mexerica_private_rooms_disabled')
    return fail('private_unavailable', 'This server does not offer private conversations.')

  return fail('private_failed', 'The private conversation did not work.')
}
