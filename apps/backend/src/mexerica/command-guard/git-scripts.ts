// The commands a `git` line hands to a shell: an alias, a command run on each commit or
// submodule, and the programs a setting names.
import { VARIABLE, unreadable } from './shell-expansions'
import { joined } from './words'

const GIT_VALUE = /^(?:-[cC]|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env))$/u

/**
 * What `git -c alias.<name>=<command> <name>` runs: a git command, or a shell one after `!`.
 * `--config-env` takes the command from a variable, which nobody can read here.
 */
function aliasScripts(rest: string[]): string[] {
  let at = 0
  const aliases = new Map<string, string>()

  while (rest[at]?.startsWith('-')) {
    const option = rest[at] ?? ''
    const attached = option.startsWith('--config-env=')
    const pair = attached ? option.slice(option.indexOf('=') + 1) : (rest[at + 1] ?? '')
    const [, name, value] = /^alias\.([^=]+)=(.*)$/isu.exec(pair) ?? []

    if (name && value !== undefined && /^(?:-c$|--config-env)/u.test(option))
      aliases.set(name.toLowerCase(), option === '-c' ? value : VARIABLE)
    at += GIT_VALUE.test(rest[at] ?? '') ? 2 : 1
  }
  const alias = aliases.get((rest[at] ?? '').toLowerCase())

  if (alias === undefined) return []
  if (unreadable(alias)) return [VARIABLE]
  const given = joined(rest.slice(at + 1))

  return [
    alias.startsWith('!')
      ? `${alias.slice(1)} ${given}`
      : `git ${joined(rest.slice(0, at))} ${alias} ${given}`,
  ]
}

/** A setting whose value git runs. */
const RUN_SETTING =
  /^(?:core\.(?:pager|editor|sshcommand|askpass|fsmonitor)|sequence\.editor|diff\.external|credential\.helper)=(.*)$/isu
const RUN_OPTION = /^(?:--exec=|--extcmd=|-x)(.*)$/su

/** The value of each `option` given, as the next word or attached to it. */
function values(rest: string[], names: RegExp, attached: RegExp): string[] {
  return rest.flatMap((word, at) => {
    if (names.test(word)) return rest[at + 1] === undefined ? [] : [rest[at + 1] ?? '']
    const found = attached.exec(word)?.[1]

    return found ? [found] : []
  })
}

export function gitScripts(rest: string[]): string[] {
  const settings = rest.flatMap((word, at) => {
    const value = rest[at - 1] === '-c' ? RUN_SETTING.exec(word)?.[1] : undefined

    return value ? [value.replace(/^!/u, '')] : []
  })
  const found = [...aliasScripts(rest), ...settings]

  if (rest.includes('rebase') || rest.includes('difftool'))
    found.push(...values(rest, /^(?:-x|--exec|--extcmd)$/u, RUN_OPTION))
  if (rest.includes('filter-branch'))
    found.push(...values(rest, /^--[a-z-]+-filter$/u, /^--[a-z-]+-filter=(.*)$/su))
  const each = rest.indexOf('foreach')

  if (rest.includes('submodule') && each !== -1)
    found.push(
      rest
        .slice(each + 1)
        .filter((word) => word !== '--recursive')
        .join(' '),
    )
  const run = rest.indexOf('run')

  if (rest.includes('config'))
    found.push(...rest.filter((word) => word.startsWith('!')).map((word) => word.slice(1)))

  if (rest.includes('bisect') && run !== -1) found.push(joined(rest.slice(run + 1)))

  return found
}
