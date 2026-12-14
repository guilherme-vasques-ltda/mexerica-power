import { contents, entries, regular, withChild, withRoot } from './workspace-native.ts'
import { refuse, scopeParts } from './workspace-read-scope.ts'

import type { Entry, NativeReader } from './workspace-native.ts'

type Tool = 'read' | 'ls' | 'find' | 'grep'

const maxOutput = 32 * 1_024
const maxLine = 1_024
const maxResults = 256
const maxWidth = 512
const maxDepth = 8
const maxNodes = 2_048
const maxSearchBytes = 1_024 * 1_024
const truncated = '[truncated]'
const tools = new Set<Tool>(['read', 'ls', 'find', 'grep'])

function validPattern(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 256 &&
    Buffer.byteLength(value) <= 256 &&
    !/\p{C}/u.test(value)
  )
}

function request(tool: Tool, args: unknown) {
  if (!tools.has(tool)) return refuse()
  if (typeof args !== 'object' || args === null) return refuse()
  if (Reflect.ownKeys(args).some((key) => key !== 'path' && key !== 'pattern')) return refuse()
  const path: unknown = Object.getOwnPropertyDescriptor(args, 'path')?.value
  const pattern = Object.getOwnPropertyDescriptor(args, 'pattern')

  if (typeof path !== 'string') return refuse()
  const parts = scopeParts(path, false)

  if (tool === 'find' || tool === 'grep') {
    const value: unknown = pattern?.value

    if (!validPattern(value)) return refuse()

    return { parts, pattern: value }
  }
  if (pattern) return refuse()

  return { parts, pattern: '' }
}

function matchSegment(name: string, pattern: string) {
  let n = 0
  let p = 0
  let star = -1
  let retry = 0

  while (n < name.length) {
    if (pattern[p] === '*') {
      star = p++
      retry = n
    } else if (pattern[p] === '?' || pattern[p] === name[n]) {
      p += 1
      n += 1
    } else if (star < 0) return false
    else {
      p = star + 1
      n = ++retry
    }
  }
  while (pattern[p] === '*') p += 1

  return p === pattern.length
}

function glob(pattern: string) {
  const parts = pattern.split('/')

  if (
    parts.length > maxDepth + 1 ||
    parts.some((part) => !part || part === '.' || part === '..' || /[\\:[\]{}~]/u.test(part))
  )
    return refuse()

  return (path: string) => {
    const names = path.split('/')

    if (parts.length === 1) return matchSegment(names.at(-1) ?? '', pattern)
    let prefixes = new Set([0])

    for (const part of parts) {
      const next = new Set<number>()

      for (const index of prefixes) {
        if (part === '**') {
          for (let end = index; end <= names.length; end++) next.add(end)
        } else if (index < names.length && matchSegment(names[index], part)) {
          next.add(index + 1)
        }
      }
      prefixes = next
    }

    return prefixes.has(names.length)
  }
}

function text(bytes: Uint8Array) {
  const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)

  if (/\p{Cc}/u.test(value.replaceAll(/[\t\r\n]/gu, ''))) return refuse()

  return value
}

function narrow(line: string) {
  let bytes = 0
  let length = 0

  for (const point of line) {
    bytes += Buffer.byteLength(point)
    if (bytes + truncated.length > maxLine) break
    length += point.length
  }

  return line.slice(0, length) + truncated
}

async function search(node: Entry, start: string, tool: Exclude<Tool, 'read'>, pattern: string) {
  const match = tool === 'find' ? glob(pattern) : undefined
  const results: string[] = []
  const status = { partial: false, full: false }
  let nodes = 0
  let inputBytes = 0
  let outputBytes = 0

  function add(line: string) {
    const rendered = Buffer.byteLength(line) > maxLine ? narrow(line) : line
    const size = Buffer.byteLength(rendered) + 1

    if (results.length === maxResults || outputBytes + size > maxOutput - truncated.length) {
      status.full = true
      status.partial = true

      return
    }
    if (rendered !== line) status.partial = true
    results.push(rendered)
    outputBytes += size
  }

  async function grep(file: Entry, relative: string) {
    if ('stat' in file && file.stat.size > BigInt(maxOutput)) {
      status.partial = true

      return
    }
    inputBytes += 'stat' in file ? Number(file.stat.size) : maxOutput
    if (inputBytes > maxSearchBytes) {
      status.full = true
      status.partial = true

      return
    }
    const bytes = await contents(file, maxOutput)
    let value: string

    try {
      value = text(bytes)
    } catch {
      status.partial = true

      return
    }
    let number = 0

    for (const line of value.split(/\r?\n/u)) {
      number += 1
      if (line.includes(pattern)) add(`${relative}:${String(number)}:${line}`)
      if (status.full) break
    }
  }

  async function visit(current: Entry, relative: string, depth: number) {
    if (tool === 'grep' && regular(current)) return grep(current, relative)
    if (regular(current)) return refuse()
    if (depth >= maxDepth || nodes >= maxNodes) {
      status.partial = true

      return
    }
    const width = Math.min(maxWidth, maxNodes - nodes)
    const { names, visited } = await entries(current, width)

    nodes += visited
    if (visited > width) status.partial = true
    for (const name of names) {
      if (status.full) break
      const childPath = relative ? `${relative}/${name}` : name

      await withChild(current, name, async (child) => {
        if (tool === 'ls') add(regular(child) ? name : `${name}/`)
        else if (match?.(start ? childPath.slice(start.length + 1) : childPath)) {
          add(regular(child) ? childPath : `${childPath}/`)
        }
        if (tool !== 'ls' && !status.full && (!regular(child) || tool === 'grep')) {
          await visit(child, childPath, depth + 1)
        }
      })
    }
  }

  await visit(node, start, 0)
  if (status.partial) results.push(truncated)

  return results.join('\n')
}

export async function workspaceRead(
  root: string,
  tool: Tool,
  args: unknown,
  api?: NativeReader,
): Promise<string> {
  try {
    if (typeof root !== 'string') return refuse()
    const { parts, pattern } = request(tool, args)

    return await withRoot(root, parts, api, async (node, relative) =>
      tool === 'read'
        ? text(await contents(node, maxOutput))
        : search(node, relative, tool, pattern),
    )
  } catch {
    return refuse()
  }
}
