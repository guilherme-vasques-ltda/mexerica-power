// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { win32 } from 'node:path'

const PERCENT_VAR = 'MEXERICA_CMD_PERCENT'
const LINE_BREAK = /[\r\n]/u
const BATCH_SUFFIX = /\.(cmd|bat)$/iu

function normalizeBatchTarget(file, platform) {
  if (platform !== 'win32') return undefined

  const nameStart = Math.max(file.lastIndexOf('\\'), file.lastIndexOf('/')) + 1
  const name = file.slice(nameStart).replace(/(?<![ .])[ .]+$/u, '')
  if (!BATCH_SUFFIX.test(name)) return undefined

  if (/^[\\/]{2}[?.][\\/]/u.test(file))
    throw new TypeError('file must not use a Windows device namespace for a batch launcher')
  if (file.includes('"')) throw new TypeError('file must not contain quotes for a batch launcher')

  return file.slice(0, nameStart) + name.replace(BATCH_SUFFIX, (suffix) => suffix.toLowerCase())
}

function cmdExecutable() {
  const root = (process.env.SystemRoot ?? process.env.SYSTEMROOT)
    ?.replaceAll('/', '\\')
    .replace(/\\+$/u, '')
  const systemRoot =
    root &&
    /^[a-z]:\\/iu.test(root) &&
    root
      .slice(3)
      .split('\\')
      .every((part) => part && !/[ .]$/u.test(part) && !/[:*?"<>|\p{Cc}]/u.test(part))
      ? root
      : 'C:\\Windows'
  const systemCmd = win32.join(systemRoot, 'System32', 'cmd.exe')
  // Only accept ComSpec when it points to the host's System32 copy.
  const comSpec = (process.env.ComSpec ?? process.env.COMSPEC)?.replaceAll('/', '\\')

  return comSpec?.toLowerCase() === systemCmd.toLowerCase() ? comSpec : systemCmd
}

function quoteBatchArg(value) {
  // CRT needs 2n backslashes before a closing quote and 2n+1 before a literal quote.
  const crt = value.replaceAll(/\\+|"/gu, (run, offset) => {
    if (run === '"') return '\\"'
    const next = value[offset + run.length]

    return next === '"' || next === undefined ? run + run : run
  })
  const quoted = '"' + crt + '"'

  // Plain CRT quotes protect simple arguments through both cmd parses. For arguments with
  // literal quotes, escape the whole CRT token once for /c and once for the wrapper's %*.
  return value.includes('"')
    ? quoted.replaceAll(/[\s",;=^&|<>()\u00ff]/gu, (char) => (char === '^' ? '^^^^' : '^^^' + char))
    : quoted
}

/** Resolves a CLI launch for both the desktop app and the runtime image. */
export function cmdShell(file, args = [], platform = process.platform) {
  if (typeof file !== 'string' || !file || file.includes('\0'))
    throw new TypeError('file must be a non-empty string without NUL')
  if (!Array.isArray(args)) throw new TypeError('args must be an array')
  for (let index = 0; index < args.length; index += 1) {
    if (typeof args[index] !== 'string' || args[index].includes('\0'))
      throw new TypeError('args[' + index + '] must be a string without NUL')
  }

  const target = normalizeBatchTarget(file, platform)
  if (target === undefined) return { file, args, shell: false }

  if (LINE_BREAK.test(file))
    throw new TypeError('file must not contain CR or LF for a batch launcher')
  const lineBreakIndex = args.findIndex((arg) => LINE_BREAK.test(arg))
  if (lineBreakIndex !== -1)
    throw new TypeError(
      'args[' + lineBreakIndex + '] must not contain CR or LF for a batch launcher',
    )

  // A wrapper can enable delayed expansion with setlocal EnableDelayedExpansion, which expands
  // !VAR!. Forwarding via call ... %* adds another parse. Escaping counts toward cmd.exe's
  // 8191-character limit, and MEXERICA_CMD_PERCENT=% is visible in the child's environment.
  const commandLine = '"' + ['"' + target + '"', ...args.map(quoteBatchArg)].join(' ') + '"'
  const hasPercent = commandLine.includes('%')

  // Percent expansion is single-pass, including when a batch wrapper expands %*.
  return {
    file: cmdExecutable(),
    args: [
      '/d',
      '/e:on',
      '/v:off',
      '/s',
      '/c',
      commandLine.replaceAll('%', '%' + PERCENT_VAR + '%'),
    ],
    shell: false,
    windowsVerbatimArguments: true,
    ...(hasPercent ? { envPatch: { [PERCENT_VAR]: '%' } } : {}),
  }
}

export function cmdLaunchOptions(command, env) {
  const options = {
    shell: false,
    ...(command.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
  }
  if (!command.envPatch) return env === undefined ? options : { ...options, env }

  const patchedEnv = { ...(env === undefined ? process.env : env) }
  const patchKeys = new Set(Object.keys(command.envPatch).map((key) => key.toUpperCase()))
  for (const key of Object.keys(patchedEnv)) {
    if (patchKeys.has(key.toUpperCase())) delete patchedEnv[key]
  }

  return { ...options, env: Object.assign(patchedEnv, command.envPatch) }
}
