type StagedUpdate = { version: string; proof: string }

/** The update Squirrel.Mac took. It cannot be handed back: it goes in when the app quits. */
let staged: StagedUpdate | null = null
let withdrawn: string | null = null

export const stagedProof = () => staged?.proof ?? null

export function noteStaged(update: StagedUpdate | null) {
  staged = update
  withdrawn = null
}

/** What a signed answer offers now; null when it offers nothing newer than this app. */
export function noteOffer(version: string | null) {
  withdrawn = staged && staged.version !== version ? staged.version : null
}

/** The update that is no longer offered but still goes in when the app quits. */
export const withdrawnUpdate = () =>
  withdrawn === null ? null : { kind: 'withdrawn' as const, version: withdrawn }
