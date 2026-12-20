import { braced, credentialTarget } from './paths'
import { program, shortOption, withoutRedirects } from './words'

const removals = new Set([
  'rm',
  'rmdir',
  'rd',
  'del',
  'erase',
  'remove-item',
  'ri',
  'unlink',
  'shred',
])
const writes = new Set([
  'touch',
  'tee',
  'truncate',
  'mkdir',
  'mkfifo',
  'set-content',
  'add-content',
  'clear-content',
  'new-item',
  'out-file',
  'set-item',
  'set-itemproperty',
  'remove-itemproperty',
  'set-acl',
])
const copies = new Set(['cp', 'install', 'ln', 'copy', 'copy-item', 'cpi'])
const moves = new Set(['mv', 'move', 'move-item', 'mi', 'rename-item', 'ren'])
const metadata = new Set(['chmod', 'chown', 'chgrp'])

function operands(args: string[]): string[] {
  const end = args.indexOf('--')
  const before = end < 0 ? args : args.slice(0, end)

  return [...before.filter((arg) => !arg.startsWith('-')), ...(end < 0 ? [] : args.slice(end + 1))]
}

function editsInPlace(args: string[]): boolean {
  for (const arg of args) {
    if (arg === '--') break
    if (/^--in-place(?:=|$)|^-[abElnrsuz]*i/u.test(arg)) return true
  }

  return false
}

export function redirectsToCredentials(words: string[], cwd: string): boolean {
  return credentialTarget(
    words.filter((_, i) => words[i - 1] === '>' || words[i - 1] === '>&'),
    cwd,
  )
}

export function mutatesCredentials(words: string[], at: number, cwd: string): boolean {
  const name = program(words[at] ?? '')
  const args = withoutRedirects(words.slice(at + 1))
  const paths = operands(args)

  if (/^--(?:help|version)$/u.test(args[0] ?? '')) return false

  if (name === 'dd')
    return credentialTarget(
      args.filter((arg) => arg.startsWith('of=')).map((arg) => arg.slice(3)),
      cwd,
    )
  if (removals.has(name) || writes.has(name) || moves.has(name) || metadata.has(name))
    return credentialTarget(paths, cwd)
  if (copies.has(name)) {
    const target = args.findIndex(
      (arg) => arg === '-t' || arg === '--target-directory' || /^-destination$/iu.test(arg),
    )
    const explicit = args
      .find((arg) => arg.startsWith('--target-directory='))
      ?.split('=')
      .slice(1)
      .join('=')

    if (target !== -1 || explicit !== undefined)
      return credentialTarget([explicit ?? args[target + 1] ?? ''], cwd)

    return paths.length > 1 && credentialTarget(paths.slice(-1), cwd)
  }
  if (name === 'sed' && editsInPlace(args)) return credentialTarget(paths, cwd)

  return false
}

export function changesInBulk(words: string[], at: number): boolean {
  const name = program(words[at] ?? '')
  const args = withoutRedirects(words.slice(at + 1))

  if (/^--(?:help|version)$/u.test(args[0] ?? '')) return false

  const pos = operands(args)

  if (copies.has(name) || moves.has(name)) {
    if (!args.some((arg) => arg === '--force' || shortOption(arg, 'f'))) return false

    return bulk(pos.slice(0, -1))
  }

  return removals.has(name) && bulk(pos.filter((arg) => !/^\/[sqf]$/iu.test(arg)))
}

function bulk(paths: string[]): boolean {
  return (
    paths.length > 1 || paths.some((path) => /[*?[]/u.test(path) || (braced(path)?.length ?? 2) > 1)
  )
}
