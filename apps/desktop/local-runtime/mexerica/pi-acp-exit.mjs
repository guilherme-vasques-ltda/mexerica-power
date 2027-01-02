// pi-acp does not notice when its Pi ends in the middle of an answer: the turn waits for an end that
// never comes, and every later message waits behind it. From a session's first turn on, pi-acp now ends
// with its Pi and for the same reason, so the turn fails at once and the next message starts Pi again.
const ANCHOR = 'this.pendingTurn = { resolve: t.resolve, reject: t.reject };'

const ENDS = `
    if (!this.endsWithPi) {
      this.endsWithPi = true;
      const { child } = this.proc;
      child.once("exit", (code, signal) => {
        // One it ended itself, as a session closed.
        if (child.killed) return;
        void this.flushEmits().finally(() => process.stdout.write("", () => {
          if (signal) process.kill(process.pid, signal);
          else process.exit(code || 1);
        }));
      });
    }`

/** The source of pi-acp that ends with its Pi. A line that moved stops the build. */
export function endWithPi(source) {
  if (source.split(ANCHOR).length !== 2) throw new Error('pi-acp: the start of a turn moved')

  return source.replace(ANCHOR, () => `${ANCHOR}${ENDS}`)
}
