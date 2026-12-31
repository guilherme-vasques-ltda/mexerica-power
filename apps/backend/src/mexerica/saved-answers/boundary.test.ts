import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const src = join(import.meta.dir, '../..')
const own = 'mexerica/saved-answers/'

/** Who may reach into this folder, and for what. Nothing that approves, pays, sends or grants. */
const ENTRIES: Record<string, string[]> = {
  // What a post shows of the answers its turn already used.
  'lib/agent/channel-chat.ts': ['mark'],
  // What a stored transcript keeps of the call: no names.
  'lib/agent/db/transcript-tool-output.ts': ['mark'],
  'lib/agent/message-metadata.ts': ['mark'],
  'lib/claude-code-preview/preview-tools/channels.ts': ['posted'],
  'lib/claude-code-preview/preview-tools/decisions.ts': ['consult'],
  'lib/claude-code-preview/preview-tools/index.ts': ['tool'],
  'mexerica/projects/cleanup.ts': ['store'],
  'routes/teams.ts': ['routes'],
}

const IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"]([^'"]+)['"]/gu

function imported(file: string): string[] {
  const code = readFileSync(join(src, file), 'utf8')

  return [...code.matchAll(IMPORT)].flatMap(([, name]) => {
    const path = name!.startsWith('@/')
      ? name!.slice(2)
      : name!.startsWith('.')
        ? relative(src, resolve(src, file, '..', name!))
        : ''

    return path.startsWith(own) ? [path.slice(own.length)] : []
  })
}

describe('who reads kept answers', () => {
  test('only this folder and its named entry points import it', () => {
    const files = (readdirSync(src, { recursive: true }) as string[]).filter(
      (file) => /\.[cm]?tsx?$/u.test(file) && !file.startsWith(own),
    )
    const found = Object.fromEntries(
      files.flatMap((file) => {
        const names = [...new Set(imported(file))]

        return names.length ? [[file, names]] : []
      }),
    )

    expect(found).toEqual(ENTRIES)
  })

  test('nothing else asks the collection for the answer kind or target', () => {
    const files = (readdirSync(src, { recursive: true }) as string[]).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith(own),
    )
    const named = files.filter((file) => {
      const code = readFileSync(join(src, file), 'utf8')

      return (
        /mexerica_notebook_entries|notebooks\/store/u.test(code) &&
        /kind:\s*['"]answer['"]|['"`]answer:/u.test(code)
      )
    })

    expect(named).toEqual([])
  })

  test('the store never closes or answers a request', () => {
    const files = readdirSync(join(src, own)).filter((file) => !file.endsWith('.test.ts'))
    const code = files.map((file) => readFileSync(join(src, own, file), 'utf8')).join('\n')

    expect(code).not.toMatch(
      /closeInputRequest|resolveInputRequest|answerDecision|approvalCards|updateInputRequest/u,
    )
  })
})
