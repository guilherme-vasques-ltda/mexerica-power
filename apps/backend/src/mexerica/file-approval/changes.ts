// The files a request would change and what changes in each, from the diffs its runtime reported.
// Codex asks by the call's id alone, after a notice with the diffs; Cursor sends them in the request.
import { alignLists } from '../../../../../packages/file-changes/src/align.ts'

import type { AskedChange } from '../../../../../packages/file-changes/src/title.ts'

/** Lines kept around each change. */
const CONTEXT = 3
/** Cells compared for one request; past it, a file shows all removed, then all added. */
const MAX_CELLS = 4_000_000
/** A path that could read as something else on the card. */
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}]/u

const fields = (value: unknown) =>
  (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
const optionalText = (value: unknown) =>
  value === undefined || value === null || typeof value === 'string'

/** A text's lines; the last one says when it ends without a line break, as a diff does. */
function linesOf(text: string) {
  const lines = text.split('\n')
  const last = lines.pop()

  return last ? [...lines, `${last}\n\\ No newline at end of file`] : lines
}

function unifiedPatch(before: string, after: string, spend: (cells: number) => boolean): string {
  const a = linesOf(before)
  const b = linesOf(after)
  const steps = alignLists(a, b, spend)
  const kept = steps.map(() => false)

  steps.forEach((step, at) => {
    if ('before' in step && 'after' in step) return
    kept.fill(true, Math.max(0, at - CONTEXT), at + CONTEXT + 1)
  })
  const out: string[] = []
  let oldLine = 1
  let newLine = 1
  let header = -1
  let removed = 0
  let added = 0

  steps.forEach((step, at) => {
    const old = 'before' in step
    const fresh = 'after' in step

    if (kept[at]) {
      if (!kept[at - 1]) {
        header = out.push('') - 1
        removed = 0
        added = 0
      }
      removed += Number(old)
      added += Number(fresh)
      const mark = old && fresh ? ' ' : old ? '-' : '+'

      out.push(`${mark}${(old ? a[step.before] : b[(step as { after: number }).after]) ?? ''}`)
      const oldStart = removed ? oldLine + Number(old) - removed : oldLine - 1
      const newStart = added ? newLine + Number(fresh) - added : newLine - 1

      out[header] =
        `@@ -${String(oldStart)},${String(removed)} +${String(newStart)},${String(added)} @@`
    }
    oldLine += Number(old)
    newLine += Number(fresh)
  })

  return out.join('\n')
}

function askedChange(entry: unknown, spend: (cells: number) => boolean): AskedChange | undefined {
  const { path, oldText, newText, _meta } = fields(entry)
  const { kind, previousPath, patch: whole } = fields(_meta)

  if (typeof path !== 'string' || !path || UNSAFE.test(path)) return
  if (!optionalText(oldText) || typeof newText !== 'string') return
  if (previousPath !== undefined && (typeof previousPath !== 'string' || UNSAFE.test(previousPath)))
    return
  const moved = previousPath === undefined ? {} : { previousPath }
  const deleted = kind === 'delete'
  const added = !deleted && (oldText === null || oldText === undefined)
  // The adapter could not rebuild the file, so it hands over Codex's own diff.
  const patch =
    typeof whole === 'string'
      ? whole
      : unifiedPatch((oldText as string | null | undefined) ?? '', newText, spend)

  if (typeof whole === 'string' && !whole.startsWith('@@')) return
  if (previousPath !== undefined) return { path, status: 'renamed', ...moved, patch }
  if (deleted) return { path, status: 'deleted', patch }
  if (added && typeof whole !== 'string') return { path, status: 'added', patch }

  // Nothing to read is a change the runtime did not report.
  return patch ? { path, status: 'modified', patch } : undefined
}

/** Every file of the call, or undefined when one of them cannot be shown: nobody approves a part. */
export function askedChanges(content: unknown): AskedChange[] | undefined {
  if (!Array.isArray(content)) return
  const diffs = content.filter((entry) => fields(entry).type === 'diff')
  let cells = MAX_CELLS
  const spend = (needed: number) => {
    if (needed > cells) return false
    cells -= needed

    return true
  }
  const changes = diffs.flatMap((entry) => askedChange(entry, spend) ?? [])

  return changes.length > 0 && changes.length === diffs.length ? changes : undefined
}
