// The pieces the order phrases are built from. Every repeat is bounded, so a hostile text cannot make
// a pattern backtrack.
const { raw } = String

export const one = (words: string) => `(?:${words})`
/** Up to `max` of these words, each with its space, in any order. */
export const upTo = (max: number, words: string) => `(?:(?:${words}) ){0,${String(max)}}`
export const phrase = (...pieces: string[]) => new RegExp(raw`\b${pieces.join('')}`, 'g')
