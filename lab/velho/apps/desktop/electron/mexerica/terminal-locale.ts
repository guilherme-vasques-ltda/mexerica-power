import { systemLocale } from '../main/i18n.ts'

/** The language of the terminal a command runs in, for text printed there with no window open. */
export function terminalLocale(env: NodeJS.ProcessEnv = process.env) {
  const { LC_ALL, LC_MESSAGES, LANG } = env
  const tag = (LC_ALL || LC_MESSAGES || LANG || '').split(/[.@]/u)[0] ?? ''

  return systemLocale([tag.replaceAll('_', '-')])
}

export type TerminalLocale = ReturnType<typeof terminalLocale>
