// Vault items the app keeps for itself (MEP-501): the private notes keyring is wrapped only for
// the person's own devices, so no generic Vault screen, share or agent read may reach it.
const PREFIX = 'mexerica.project-notes.'

export const keptByApp = (name: string) => name.startsWith(PREFIX)
export const keyringItem = (teamId: string) => `${PREFIX}${teamId}`
