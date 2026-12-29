// The shortest way from one list of lines to another. Pure: the Desktop compares texts with it too.
export type Step = { before: number; after: number } | { before: number } | { after: number }

/** The shortest way from one list to the other, as indexes into both. `spend` receives the cells it
 *  needs and says whether it may go on; if not, all between the equal ends is removed, then added. */
export function alignLists(
  a: readonly string[],
  b: readonly string[],
  spend: (cells: number) => boolean,
): Step[] {
  let start = 0

  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length

  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }
  const rows = endA - start
  const columns = endB - start

  const within = spend(rows * columns)
  const width = columns + 1
  const table = new Uint32Array(within ? (rows + 1) * width : 0)

  for (let i = within ? rows - 1 : -1; i >= 0; i -= 1)
    for (let j = columns - 1; j >= 0; j -= 1)
      table[i * width + j] =
        a[start + i] === b[start + j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0)
  const steps: Step[] = []

  for (let n = 0; n < start; n += 1) steps.push({ before: n, after: n })
  let i = 0
  let j = 0

  while (i < rows || j < columns) {
    if (within && i < rows && j < columns && a[start + i] === b[start + j]) {
      steps.push({ before: start + i, after: start + j })
      i += 1
      j += 1
    } else if (
      j >= columns ||
      (i < rows && (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))
    ) {
      steps.push({ before: start + i })
      i += 1
    } else {
      steps.push({ after: start + j })
      j += 1
    }
  }
  for (let n = 0; endA + n < a.length; n += 1) steps.push({ before: endA + n, after: endB + n })

  return steps
}
