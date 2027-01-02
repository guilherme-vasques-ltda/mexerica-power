// The name a person's base computer has where a cloud computer names its work. No conversation can
// have it, for the colon; and one per name is one per person.
const BASE = 'base:'

export const baseWork = (userId: string) => `${BASE}${userId}`

export const isBase = ({ workId }: { workId?: string }) => workId?.startsWith(BASE) === true
