// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type BoxJoin = { token: string; expiresAt: string; apiUrl: string | null }

/** The command that makes a machine one of your computers, run on the machine itself. */
export function joinCommand(join: BoxJoin): string {
  // Always named: the installed CLI's own default may be another deployment.
  const api = join.apiUrl ? ` --api-url ${join.apiUrl}` : ''

  // The installer starts `nuphos agent` when given a token, so a PATH without it does not matter.
  return `curl -fsSL https://nuphos.ai/install | sh -s -- --join ${join.token}${api}`
}
