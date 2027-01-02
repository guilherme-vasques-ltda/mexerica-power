// Whether what a file gained came from something that may not leave the computer.
import type { Git } from './changes.ts'

/** The content of a file over this size, now or at the base, is not compared: it stays. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024
// Shorter lines, such as a lone bracket, repeat everywhere.
const MIN_LINE = 12
// Keeps each read of contents under the output limit.
const MAX_BATCH_BYTES = 32 * 1024 * 1024
// Room for the indentation around a line that is looked for.
const MAX_INDENT = 64 * 1024

export type Outgoing = {
  path: string
  oid: string
  /** What the file itself had at the base. */
  own?: string
}

/** The contents of these objects, leaving out the ones over the size limit. */
async function contents(git: Git, oids: string[], max: number) {
  const found = new Map<string, Buffer>()

  if (oids.length === 0) return found
  const input = [...new Set(oids)].map((oid) => `${oid}\n`).join('')
  const sizes = (await git(['cat-file', '--batch-check'], { input })).toString().trim().split('\n')
  const batches: string[][] = [[]]
  let total = 0

  for (const line of sizes) {
    const [oid = '', type, size] = line.split(' ')

    if (type !== 'blob') throw new Error('Unreadable Git object')
    if (Number(size) > max) continue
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

/** Which of the wanted lines are in these objects, read as a stream: they may be of any size. */
async function linesIn(git: Git, oids: string[], wanted: Set<string>) {
  const found = new Set<string>()

  if (oids.length === 0 || wanted.size === 0) return found
  let longest = 0

  for (const line of wanted) longest = Math.max(longest, line.length)
  const input = [...new Set(oids)].map((oid) => `${oid}\n`).join('')
  const look = (line: string) => {
    const trimmed = line.trim()

    if (wanted.has(trimmed)) found.add(trimmed)
  }
  let pending = ''

  for await (const chunk of git.text(['cat-file', '--batch'], input)) {
    const lines = (pending + chunk).split('\n')

    pending = lines.pop()!
    for (const line of lines) look(line)
    // Too long to be one of them: a mark that matches nothing stands for its start.
    if (pending.length > longest + MAX_INDENT) pending = '\0'
  }
  look(pending)

  return found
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
 * `taken` holds content of the sources, or a line of the private ones, beyond what it already had
 * at the base. `uncompared` is over the size limit, so nothing can be said of it, and of `binary`
 * no line is read. `lines` are the private lines these files have or had.
 */
export async function takenFrom(
  git: Git,
  files: Outgoing[],
  {
    sources,
    secret,
    max = MAX_FILE_BYTES,
  }: { sources: Set<string>; secret: string[]; max?: number },
) {
  const taken = new Set<string>()
  const uncompared = new Set<string>()
  const binary = new Set<string>()
  const data = await contents(
    git,
    files.flatMap((file) => (file.own ? [file.oid, file.own] : [file.oid])),
    max,
  )
  const compared: (Outgoing & { lines?: string[] })[] = []
  // Lines it had count when a patch takes them out, and lines it gained in any case.
  const wanted = new Set<string>()

  for (const file of files) {
    const now = data.get(file.oid)

    if (file.oid === file.own || (!file.own && now?.length === 0)) continue
    // Empty files are alike everywhere, but the patch may still show their old lines.
    if (now?.length !== 0 && sources.has(file.oid)) {
      taken.add(file.path)
      continue
    }
    const own = file.own ? data.get(file.own) : undefined

    if (!now || (file.own && !own)) {
      uncompared.add(file.path)
      continue
    }
    if (!isText(now) || (own && !isText(own))) {
      binary.add(file.path)
      if (now.length > 0) compared.push(file)
      continue
    }
    const before = own ? withEnds(own) : []
    const had = new Set(before)
    const lines = withEnds(now).filter((line) => !had.has(line))

    for (const line of [...long(before), ...long(lines)]) wanted.add(line)
    compared.push({ ...file, lines })
  }
  const privateLines = await linesIn(git, secret, wanted)
  const gained: { path: string; oid: string }[] = []

  for (const { path, oid, own, lines } of compared) {
    if (lines && long(lines).some((line) => privateLines.has(line))) taken.add(path)
    else if (!lines || !own) gained.push({ path, oid })
    else if (lines.length > 0) {
      const added = await git(['hash-object', '-w', '--stdin'], { input: lines.join('') })

      gained.push({ path, oid: added.toString().trim() })
    }
  }
  if (gained.length > 0 && sources.size > 0)
    for (const name of await copiedFrom(git, [...sources], gained)) taken.add(name)

  return { taken, uncompared, binary, lines: privateLines }
}

/** Whether a patch takes one of these lines out: the guest would read it. */
export const removes = (patch: string, lines: Set<string>) =>
  patch.split('\n').some((line) => line.startsWith('-') && lines.has(line.slice(1).trim()))
