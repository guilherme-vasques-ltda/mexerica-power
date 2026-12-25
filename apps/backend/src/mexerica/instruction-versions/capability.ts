/** Tells the app this server keeps the versions of a Bot's instructions; an older one has no key. */
export const instructionVersionsCapabilities = () => ({
  instructionVersions: 1 as const,
  /** The owner can erase one version (MEP-2086); a server with the versions alone has no key. */
  instructionVersionDelete: 1 as const,
})
