/** Tells the app this server keeps the versions of a Bot's instructions; an older one has no key. */
export const instructionVersionsCapabilities = () => ({ instructionVersions: 1 as const })
