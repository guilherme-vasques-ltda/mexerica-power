import { fileToolMode } from '@/mexerica/file-touch/activity'

import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>

/** Something a step names, or that an action did: a command as typed, or a file. */
export type Subject = { kind: 'command' | 'file'; value: string }

/** What the app itself saw for a step: which kind of proof, the call that gave it, and when. */
export type StepCheck = { kind: Subject['kind']; callId: string; at: number }

/** Text this long was cut for display, so it may name something that no longer shows. */
const CUT_TEXT = 200
const FILE =
  /^(?:\.{0,2}\/)?(?:[\p{L}\p{M}\p{N}_@.+-]+\/)*[\p{L}\p{M}\p{N}_@+-][\p{L}\p{M}\p{N}_@.+-]*\.[A-Za-z][A-Za-z0-9]{0,9}$/u
/** A longer command is a script, which no step quotes whole. */
const COMMAND_LIMIT = 1_000
const HIDDEN = '[•••]'

const filePath = (value: string) => value.replaceAll('\\', '/').replace(/^\.\//, '')

const AROUND = `()[]"'“”‘’,;:.!?`

/** A word without the punctuation around it. A leading dot stays: it belongs to a path. */
function bareWord(word: string): string {
  let start = 0
  let end = word.length

  while (start < end && word[start] !== '.' && AROUND.includes(word[start]!)) start++
  while (end > start && AROUND.includes(word[end - 1]!)) end--

  return word.slice(start, end)
}

/**
 * Everything a step names in a way that can be checked: what it quotes in backticks, and the file
 * names in its plain words. Empty when it names nothing, or when part of it cannot be read.
 */
export function citations(text: string): Subject[] {
  if (Array.from(text).length >= CUT_TEXT || text.includes(HIDDEN)) return []
  const parts = text.split('`')

  if (parts.length % 2 === 0) return []
  const found = parts.flatMap((part, index): Subject[] => {
    const value = part.trim()

    if (index % 2 === 1) {
      if (FILE.test(value)) return [{ kind: 'file', value: filePath(value) }]

      return [{ kind: 'command', value }]
    }

    return value.split(/\s+/).flatMap((word): Subject[] => {
      const name = bareWord(word)

      return FILE.test(name) ? [{ kind: 'file', value: filePath(name) }] : []
    })
  })

  return found.some(({ value }) => !value) ? [] : found
}

/**
 * The command a call ran, when its exit code can only be that command's. A pipe, a list, a
 * background job or a negation can end well with the command inside it failing. A leading `cd`
 * and a trailing `2>&1` change neither what ran nor how it ended.
 */
export function provableCommand(input: unknown): string | null {
  const { command, run_in_background: background } = (input ?? {}) as Record<string, unknown>

  if (typeof command !== 'string' || command.length > COMMAND_LIMIT || background === true)
    return null
  // Codex reports the shell it ran the command with.
  const shell = /^(?:\/\S+\/)?(?:ba|z)?sh -l?c (['"])([^'"\\]*)\1$/.exec(command.trim())
  const ran = (shell?.[2] ?? command).trim()
  const line = (ran.endsWith(' 2>&1') ? ran.slice(0, -' 2>&1'.length).trimEnd() : ran).replace(
    /^cd [^\s;&|]+ && /,
    '',
  )

  if (!line || line.startsWith('!') || /[|;&\n\r]/.test(line.replaceAll(' && ', ' '))) return null

  return line
}

function writtenFiles(update: ToolUpdate, input: unknown): string[] {
  if (fileToolMode({ ...update, rawInput: input }) !== 'write') return []
  const { file_path, filePath: path } = (input ?? {}) as Record<string, unknown>

  return [...(update.acpCall?.fileLocations ?? []), file_path, path].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  )
}

/** What an update says its call is doing, for the ones whose result can prove a step. */
export function subjectsOf(update: ToolUpdate, input: unknown): Subject[] {
  const command = provableCommand(input)
  const files = [...new Set(writtenFiles(update, input).map(filePath))]

  return [
    ...(command ? [{ kind: 'command' as const, value: command }] : []),
    ...files.map((value) => ({ kind: 'file' as const, value })),
  ]
}

/** Whether what was done is what the step named: the same command, or that file at the path's end. */
export function proves(done: Subject, named: Subject): boolean {
  if (done.kind !== named.kind) return false
  if (done.value === named.value) return true

  return (
    done.kind === 'file' &&
    !named.value.startsWith('..') &&
    !named.value.startsWith('/') &&
    done.value.endsWith(`/${named.value}`)
  )
}
