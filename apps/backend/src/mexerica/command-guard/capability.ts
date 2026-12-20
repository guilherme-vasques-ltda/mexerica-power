// MEP-1411: the server announces that every approval path runs the destructive command check
// (guard.ts), so an app may start new conversations in automatic approval. An app that does not
// see it, or a server without it, keeps asking first.
export const commandGuardCapabilities = () => ({ catastropheGuard: 1 as const })
