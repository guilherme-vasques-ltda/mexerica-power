/** The name a team gets when its owner never named it (see resolveOwnTeam in onboarding). */
export const DEFAULT_WORKSPACE_NAME = 'My workspace'

/** A workspace name worth showing beside an account: not empty and not the untouched default. */
export function visibleWorkspaceName(name: string | null | undefined): boolean {
  return Boolean(name) && name !== DEFAULT_WORKSPACE_NAME
}
