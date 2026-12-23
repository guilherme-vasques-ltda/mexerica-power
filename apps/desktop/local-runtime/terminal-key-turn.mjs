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

/** The relay's words, as electron/mexerica/terminal-key/relay.ts writes them. */
export const NO_AI =
  'No model chosen: connect an AI or choose a model for this Bot before the first message.'
const CODEX_ERROR = 'async createErrorEvent(params) {'

/**
 * Codex writes a refused request as its answer, so a teammate would read the relay's raw reply
 * (`NO_AI`). This one fails the turn instead, as the other agents do, and the apps say it.
 */
export function withCodexNoAi(source) {
  if (!source.includes('createErrorEvent(')) return source
  if (source.split(CODEX_ERROR).length !== 2)
    throw new Error(`Desktop adapter patch anchor moved: ${CODEX_ERROR}`)

  return source.replace(
    CODEX_ERROR,
    () => `${CODEX_ERROR}
    if (!params.willRetry && params.error.message.includes(${JSON.stringify(NO_AI)})) {
      this.failure = RequestError.internalError({ message: ${JSON.stringify(NO_AI)} }, ${JSON.stringify(NO_AI)});
      return null;
    }`,
  )
}

/** Runs it before anything else in an adapter; its imports load first but start no agent. */
export function withTerminalKeyTurn(source) {
  const shebang = /^#![^\n]*\n/u.exec(source)?.[0] ?? ''

  return `${shebang}${mexericaTerminalKeyTurn.toString()}\nmexericaTerminalKeyTurn()\n${source.slice(shebang.length)}`
}
