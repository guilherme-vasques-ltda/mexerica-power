// A person whose account deletion came due (MEP-1272): their account keeps no name, address or
// photo, and what they left in a team that goes on shows this neutral label. Clients see
// `removed: true` and show it in the app's language; an older client shows this text.
export const REMOVED_PERSON_NAME = 'Removed person'

/** Set on the account row the moment it was made anonymous; never cleared. */
export const ANONYMIZED_AT = 'mexericaAnonymizedAt'
