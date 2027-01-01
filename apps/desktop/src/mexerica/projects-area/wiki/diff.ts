// Which sentences of a changed part are new and which left.
export type DiffPart = { text: string; changed: boolean }
export type DiffLines = { before?: DiffPart[]; after?: DiffPart[] }

const sentences = (text: string) =>
  text
    .split(/(?<=[.!?])\s+/u)
    .map((part) => part.trim())
    .filter(Boolean)

export function diffText(
  before: string | null | undefined,
  after: string | null | undefined,
): DiffLines {
  const oldText = before?.trim() ?? ''
  const newText = after?.trim() ?? ''
  const oldParts = sentences(oldText)
  const newParts = sentences(newText)
  const oldSet = new Set(oldParts)
  const newSet = new Set(newParts)
  const removed = oldParts.some((part) => !newSet.has(part))
  const hadOld = oldParts.length > 0
  const lines: DiffLines = {}

  if (oldText && removed)
    lines.before = oldParts.map((part) => ({ text: part, changed: !newSet.has(part) }))
  if (newText)
    lines.after = newParts.map((part) => ({
      text: part,
      changed: hadOld && !oldSet.has(part),
    }))

  return lines
}
