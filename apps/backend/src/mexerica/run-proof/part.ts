// The receipt of a Bot's reply (MEP-474): what its turn did, told by the results its tools
// returned. Only the server makes one. A part that arrives as data, from a client or the agent,
// is never one of `made`, so it is dropped wherever a message is stored.
export const PROOF_PART = 'data-mexerica-proof'

export type ProofKind = 'file' | 'page' | 'search' | 'command' | 'message' | 'helper' | 'action'
export type ProofState = 'done' | 'read' | 'failed' | 'unconfirmed' | 'refused'
export type ProofItem = {
  state: ProofState
  kind: ProofKind
  /** A file's name or a page's site. Never a path, an address or anything typed. */
  name?: string
  /** One of Mexerica's own tools, for the app to name in the person's language. */
  tool?: string
}

export type RunProof = {
  v: 1
  read: { files: number; pages: number; searches: number }
  done: { files: number; messages: number; commands: number; other: number }
  asked: number
  failed: number
  unconfirmed: number
  refused: number
  items: ProofItem[]
}

export type ProofPart = { type: typeof PROOF_PART; data: RunProof }

const made = new WeakSet<object>()

export function proofPart(data: RunProof): ProofPart {
  const part: ProofPart = { type: PROOF_PART, data }

  made.add(part)

  return part
}

/** A receipt the server did not make in this run. */
export const isForeignProof = (part: unknown) =>
  Boolean(
    part &&
    typeof part === 'object' &&
    (part as { type?: unknown }).type === PROOF_PART &&
    !made.has(part),
  )
