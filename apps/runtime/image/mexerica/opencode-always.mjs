// OpenCode 2.x saves an "Always allow" for good: for the whole project, past a restart, and for the
// person's own terminal. 1.x forgets it when it closes. Here 2.x is only ever told "once", and what was
// always allowed is remembered until this OpenCode stops, in the folder it was allowed in.
import { isAbsolute, relative, sep } from 'node:path'

const inside = (directory, path) => {
  const way = relative(directory, path)

  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/** What a standing approval covers; undefined for a call that is asked about every time. */
function covers(directory, { name, kind, rawInput, locations = [] } = {}) {
  if (!directory || !name) return
  if (!locations.every(({ path }) => typeof path === 'string' && inside(directory, path))) return
  if (kind === 'execute')
    return rawInput?.command
      ? JSON.stringify([directory, name, rawInput.command, ...locations.map(({ path }) => path)])
      : undefined

  return JSON.stringify([directory, kind === 'edit' ? 'edit' : name])
}

export function openCodeAlways() {
  const allowed = new Set()
  const asked = new Map()

  return {
    /** The answer to a request something always allowed covers; undefined when the client is to be asked. */
    answer({ id, params }, directory) {
      const covered = covers(directory, params.toolCall)
      const once = params.options.find(({ kind }) => kind === 'allow_once')
      if (!covered || !once) return
      if (!allowed.has(covered)) return void asked.set(id, covered)

      return {
        jsonrpc: '2.0',
        id,
        result: { outcome: { outcome: 'selected', optionId: once.optionId } },
      }
    },
    /** The client's answer as OpenCode is to read it: an "always" goes on as "once". */
    answered(message) {
      const outcome = message.method === undefined && message.result?.outcome
      if (!outcome) return message
      const covered = asked.get(message.id)
      asked.delete(message.id)
      if (outcome.optionId !== 'always') return message
      if (covered) allowed.add(covered)

      return {
        ...message,
        result: { ...message.result, outcome: { ...outcome, optionId: 'once' } },
      }
    },
    /** That OpenCode is gone. */
    stop() {
      allowed.clear()
      asked.clear()
    },
  }
}
