// On a bought computer, the Agent of a person who does not manage it reads and writes only in its
// own folder. The computer holds it there; the server asks for that at every turn and starts nothing
// where the computer does not say it can.
import { runtimeBuildInfo } from '@/lib/claude-code-preview/openab-acp-runtime-meta'
import { isLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'

import { OWN_FOLDER_COPY } from './own-folder-copy'
import { OWN_FOLDER_ENV, inOwnFolder } from './own-folder-env'
import { closedFor, terminalIsClosed } from './shared-terminal'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const MARK = 'mexerica-own-folder.1'
/** Only the agents proved to stay in the folder. */
const PROVIDERS: ReadonlySet<string> = new Set(['opencode', 'pi'])
/** The conversations whose Agent this server saw start held to its folder. */
const held = new Set<string>()

export const ownFolderText = (language: SupportedLanguage) => OWN_FOLDER_COPY[language]

export async function ownFolderEnv(
  sessionId: string,
  runtimeId: string | undefined,
  person = closedFor,
): Promise<Record<string, string>> {
  const userId = isLocalRuntimeId(runtimeId) ? await person(sessionId) : undefined

  return userId ? { [OWN_FOLDER_ENV]: userId } : {}
}

export async function assertOwnFolder(
  sessionId: string,
  { provider, runtimeId }: { provider?: string; runtimeId?: string },
  env: Record<string, string> | undefined,
  initialize: () => Promise<Record<string, unknown>>,
  closed = terminalIsClosed,
): Promise<void> {
  held.delete(sessionId)
  if (!isLocalRuntimeId(runtimeId) || !(await closed(sessionId))) return
  const ready =
    provider !== undefined &&
    PROVIDERS.has(provider) &&
    inOwnFolder(env) &&
    runtimeBuildInfo(await initialize())
      .adapterVersion?.split('+')
      .includes(MARK)

  if (!ready)
    throw new AppError(
      409,
      'own_folder_unavailable',
      'This computer cannot keep your Agent in its own folder with this AI. Use OpenCode or Pi, or ask whoever manages the computer to update Mexerica on it.',
    )
  held.add(sessionId)
}

/** Whether the person stopped managing the computer after this Agent started with no limit. */
export async function refuseUnheld(sessionId: string, closed = terminalIsClosed): Promise<boolean> {
  return !held.has(sessionId) && (await closed(sessionId).catch(() => true))
}
