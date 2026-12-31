// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** Count the selected archive entries for this Agent using only confirmed receipts. */
export function importFileCheck(
  files: readonly { path: string }[],
  deliveredFiles?: readonly string[],
) {
  const paths = new Set(files.map(({ path }) => path))

  if (!paths.size) return
  if (!Array.isArray(deliveredFiles)) return { total: paths.size }
  const delivered = new Set(deliveredFiles)

  return {
    total: paths.size,
    checked: [...paths].filter((path) => delivered.has(path)).length,
  }
}
