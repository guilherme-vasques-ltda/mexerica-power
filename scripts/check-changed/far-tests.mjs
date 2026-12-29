// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds the files that reach a changed file through other files.

/** Every file that reaches `code`, closest first, each with how many imports away it is. */
function reach({ imports, code, bare }) {
  const importers = new Map()

  for (const [file, names] of imports) {
    for (const name of new Set(names)) {
      if (!importers.has(name)) importers.set(name, [])
      importers.get(name).push(file)
    }
  }
  const distance = new Map(code.map((file) => [file, 0]))

  // A Map also visits what is added while it is walked, so this moves outwards one import at a time.
  for (const [file, steps] of distance) {
    for (const name of new Set([bare(file), bare(file).replace(/\/index$/u, '')])) {
      for (const importer of importers.get(name) ?? [])
        if (!distance.has(importer)) distance.set(importer, steps + 1)
    }
  }

  return distance
}

/**
 * The files that reach a changed one. First those that mock a module the changed file imports: that mock
 * lacks whatever name the change started to use, and nothing in the change points at it.
 */
export function farTests({ imports, code, bare, mocksIn }) {
  const used = new Set(code.flatMap((file) => imports.get(file) ?? []))
  const files = [...reach({ imports, code, bare }).keys()].filter((file) => file.includes('.test.'))
  const fragile = new Set(files.filter((file) => mocksIn(file).some((name) => used.has(name))))

  return files.toSorted((a, b) => fragile.has(b) - fragile.has(a))
}
