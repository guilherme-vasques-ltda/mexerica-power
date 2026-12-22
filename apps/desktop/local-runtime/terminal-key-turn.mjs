/**
 * Names this session to the relay of the terminal's AI key (MEP-1735): the folder OpenAB gives the
 * session, by its name alone, since a header cannot carry every person's home path. Each session
 * has an adapter process of its own, so its environment is the session's.
 */
export function mexericaTerminalKeyTurn(env = process.env) {
  if (!env.MEXERICA_TERMINAL_KEY) return
  const turn = (env.OPENAB_CREDENTIALS_DIR ?? '').split(/[\\/]/u).pop() || 'none'
  env.MEXERICA_TERMINAL_TURN = turn
  if (env.ANTHROPIC_AUTH_TOKEN) env.ANTHROPIC_CUSTOM_HEADERS = `x-mexerica-turn: ${turn}`
}

/** Runs it before anything else in an adapter; its imports load first but start no agent. */
export function withTerminalKeyTurn(source) {
  const shebang = /^#![^\n]*\n/u.exec(source)?.[0] ?? ''

  return `${shebang}${mexericaTerminalKeyTurn.toString()}\nmexericaTerminalKeyTurn()\n${source.slice(shebang.length)}`
}
