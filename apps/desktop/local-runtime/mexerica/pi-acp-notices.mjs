// pi-acp says what it does (a retry, a summary, a new version) as if Pi had answered it. Each of those
// messages leaves with a mark here, so the shim takes out the notice (apps/runtime/image/mexerica/
// pi-notices.mjs) and never the same words in an answer.
const NOTICE = ' _meta: { piAcp: { notice: true } },'

/** Where pi-acp sends each one. */
const SENT = [
  ...['auto_retry_start', 'auto_retry_end', 'auto_compaction_start', 'auto_compaction_end'].map(
    (event) => `case "${event}": {\n        this.emit({`,
  ),
  'if (method === "input" || method === "editor") {\n      this.emit({',
  // With the startup listing off, all it holds is the notice of a new version.
  'this.startupInfoSent = true;\n    this.emit({',
  '${summary}` : "");\n        await this.conn.sessionUpdate({\n          sessionId: session.sessionId,\n          update: {',
]

/** The source of pi-acp with its notices marked. One that moved stops the build. */
export function markPiNotices(source) {
  return SENT.reduce((marked, anchor) => {
    if (marked.split(anchor).length !== 2)
      throw new Error(`pi-acp: a notice moved: ${anchor.slice(0, 60)}`)

    return marked.replace(anchor, () => `${anchor}${NOTICE}`)
  }, source)
}
