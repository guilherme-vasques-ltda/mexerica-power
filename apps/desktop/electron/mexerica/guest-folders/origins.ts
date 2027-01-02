// Whether what a file gained came from something that may not leave the computer.
import { MAX_FILE_BYTES } from './versions.ts'

import type { Git } from './changes.ts'

// Shorter lines, such as a lone bracket, repeat everywhere.
const MIN_LINE = 12
// Keeps each read of contents under the output limit.
const MAX_BATCH_BYTES = 32 * 1024 * 1024

export type Outgoing = {
  path: string
  oid: string
  /** What the file itself had at the base. */
  own?: string
}

/** The contents of these objects, leaving out the ones over the size limit. */
async function contents(git: Git, oids: string[]) {
  const found = new Map<string, Buffer>()

  if (oids.length === 0) return found
  const input = [...new Set(oids)].map((oid) => `${oid}\n`).join('')
  const sizes = (await git(['cat-file', '--batch-check'], { input })).toString().trim().split('\n')
  const batches: string[][] = [[]]
  let total = 0

  for (const line of sizes) {
    const [oid = '', type, size] = line.split(' ')

    if (type !== 'blob') throw new Error('Unreadable Git object')
    if (Number(size) > MAX_FILE_BYTES) continue
    if (total + Number(size) > MAX_BATCH_BYTES) {
      batches.push([])
      total = 0
    }
    batches.at(-1)!.push(oid)
    total += Number(size)
  }
  for (const batch of batches) {
    if (batch.length === 0) continue
    const output = await git(['cat-file', '--batch'], {
      input: batch.map((oid) => `${oid}\n`).join(''),
    })
    let at = 0

    for (const oid of batch) {
      const start = output.indexOf('\n', at) + 1
      const size = Number(output.subarray(at, start).toString().trim().split(' ')[2])

      found.set(oid, output.subarray(start, start + size))
      at = start + size + 1
    }
  }

  return found
}

const isText = (data: Buffer) => !data.subarray(0, 8000).includes(0)
const withEnds = (data: Buffer) => data.toString('utf8').split(/(?<=\n)/u)
const long = (lines: string[]) =>
  lines.map((line) => line.trim()).filter((line) => line.length >= MIN_LINE)

/** The long lines of these objects. */
export async function linesOf(git: Git, oids: string[]) {
  const lines = new Set<string>()

  for (const data of (await contents(git, oids)).values())
    if (isText(data)) for (const line of long(withEnds(data))) lines.add(line)

  return lines
}

/**
 * Which of these are, about half or more, one of the sources: Git looks for each among the sources
 * only, as it does for a copied file.
 */
async function copiedFrom(git: Git, sources: string[], files: { path: string; oid: string }[]) {
  const index = 'origins'
  const add = async (entries: string[]) => {
    await git(['update-index', '-z', '--index-info'], { index, input: entries.join('') })

    return (await git(['write-tree'], { index })).toString().trim()
  }
  const before = await add(sources.map((oid) => `100644 ${oid}\ts/${oid}\0`))
  const after = await add(files.map((file, at) => `100644 ${file.oid}\td/${at}\0`))
  const output = await git([
    'diff-tree',
    '-r',
    '--find-renames',
    '--find-copies',
    '--find-copies-harder',
    '--no-rename-empty',
    // No limit: over it, Git skips the detection without failing.
    '-l0',
    '--raw',
    '--no-abbrev',
    '-z',
    before,
    after,
  ])
  const tokens = output.toString().split('\0')
  const copied = new Set<string>()

  for (let at = 0; at < tokens.length; at++) {
    const status = tokens[at]!.split(' ')[4]

    if (!status) continue
    const traced = status.startsWith('C') || status.startsWith('R')

    // A traced file is listed after the source's name.
    at += traced ? 2 : 1
    if (traced) copied.add(files[Number(tokens[at]!.slice(2))]!.path)
  }

  return copied
}

/**
 * Which files hold content of the sources, or a line of the private ones, beyond what they already
 * had at the base.
 */
export async function takenFrom(
  git: Git,
  files: Outgoing[],
  sources: Set<string>,
  privateLines: Set<string>,
) {
  const taken = new Set<string>()
  const data = await contents(git, [
    ...new Set(files.flatMap((file) => (file.own ? [file.oid, file.own] : [file.oid]))),
  ])
  const gained: { path: string; oid: string }[] = []

  for (const file of files) {
    const now = data.get(file.oid)

    // Nothing new, or nothing at all: empty files are alike everywhere.
    if (file.oid === file.own || now?.length === 0) continue
    if (sources.has(file.oid)) {
      taken.add(file.path)
      continue
    }
    const own = file.own ? data.get(file.own) : undefined

    if (!now || !isText(now)) {
      gained.push(file)
      continue
    }
    const had = new Set(own ? withEnds(own) : [])
    const lines = withEnds(now).filter((line) => !had.has(line))

    if (long(lines).some((line) => privateLines.has(line))) taken.add(file.path)
    else if (!own) gained.push(file)
    else if (lines.length > 0) {
      const oid = await git(['hash-object', '-w', '--stdin'], { input: lines.join('') })

      gained.push({ path: file.path, oid: oid.toString().trim() })
    }
  }
  if (gained.length > 0 && sources.size > 0)
    for (const name of await copiedFrom(git, [...sources], gained)) taken.add(name)

  return taken
}

/** Whether a patch takes one of these lines out: the guest would read it. */
export const removes = (patch: string, lines: Set<string>) =>
  patch.split('\n').some((line) => line.startsWith('-') && lines.has(line.slice(1).trim()))
