// MEP-1411: new conversations start in automatic approval only on a server that announces the
// destructive command check. An older server, or no answer, keeps them asking first.
export type ApprovalDefaultWindowApi = {
  mexericaCatastropheGuard(): Promise<boolean>
}

export const BOT_CAPABILITIES_PATH = '/agent/bots/capabilities'

/** Only `catastropheGuard: 1` counts: a missing key, an old server or a strange answer does not. */
export const catastropheGuardOffered = (features: unknown): boolean =>
  typeof features === 'object' &&
  features !== null &&
  'catastropheGuard' in features &&
  features.catastropheGuard === 1

export async function readCatastropheGuard(read: (path: string) => Promise<unknown>) {
  return catastropheGuardOffered(await read(BOT_CAPABILITIES_PATH).catch(() => null))
}
