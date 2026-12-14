import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

function replace(source, original, replacement = '') {
  if (!source.includes(original)) throw new Error(`Pi editor source no longer matches: ${original}`)
  return source.replace(original, replacement)
}

export async function narrowEditorSources(root) {
  const tools = path.join(root, 'node_modules/@earendil-works/pi-coding-agent/dist/core/tools')

  for (const name of ['edit', 'write']) {
    const file = path.join(tools, `${name}.js`)
    let source = await readFile(file, 'utf8')
    const fallback = source.match(/^const default(?:Edit|Write)Operations = \{\n.*?^\};\n/msu)

    if (!fallback) throw new Error(`Pi editor fallback no longer matches: ${name}`)

    source = replace(source, fallback[0])
    source = replace(
      source,
      `options?.operations ?? default${name === 'edit' ? 'Edit' : 'Write'}Operations`,
      'options.operations',
    )
    source = replace(source, 'import { withFileMutationQueue } from "./file-mutation-queue.js";\n')
    source = replace(
      source,
      'import { resolveToCwd } from "./path-utils.js";',
      'import { resolve } from "node:path";',
    )
    source = replace(source, 'resolveToCwd(path, ctx?.cwd || cwd)', 'resolve(cwd, path)')
    source = replace(
      source,
      '            return withFileMutationQueue(absolutePath, async () => {\n',
    )
    source = replace(source, '            });\n        },', '        },')
    source = replace(source, `import { ${name}Renderers } from "./renderers/${name}.js";\n`)
    source = replace(source, `        ...${name}Renderers,\n`)

    if (name === 'edit') {
      source = replace(source, 'import { constants } from "fs";\n')
      source = replace(
        source,
        'import { access as fsAccess, readFile as fsReadFile, writeFile as fsWriteFile } from "fs/promises";\n',
      )
      source = replace(
        source,
        'applyReplacementsToOriginal, generateEditDiff, normalizeToLF',
        'applyReplacementsToOriginal, normalizeToLF',
      )
      source = replace(
        source,
        'const { baseContent, newContent, replacements }',
        'const { newContent, replacements }',
      )
      source = replace(
        source,
        '                // Diff before writing, so diff computation cannot fail after the write.\n                const editDiff = generateEditDiff(path, baseContent, newContent, replacements);\n',
      )
      source = replace(source, 'details: editDiff,', 'details: undefined,')
    } else {
      source = replace(
        source,
        'import { mkdir as fsMkdir, writeFile as fsWriteFile } from "fs/promises";\n',
      )
    }

    await writeFile(file, source)
  }

  const diff = path.join(tools, 'edit-diff.js')
  const source = await readFile(diff, 'utf8')
  const start = source.indexOf('export function normalizeToLF')
  const end = source.indexOf('/** Generate a standard unified patch. */')

  if (start < 0 || end <= start) throw new Error('Pi editor diff source no longer matches')
  await writeFile(diff, source.slice(start, end))
}
