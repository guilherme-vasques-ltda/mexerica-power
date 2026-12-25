// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  installAndJoinCommand,
  privateJoinCommand,
} from '../../../../backend/src/mexerica/join-command.ts'

export { installAndJoinCommand }

export type BoxJoin = {
  token: string
  expiresAt: string
  apiUrl: string | null
  cliInstallUrl?: string
}

/** The command that makes a machine one of your computers, run on the machine itself. */
export function joinCommand(join: BoxJoin): string {
  return privateJoinCommand(join.token, join.apiUrl)
}
