// A tool behind the dispatcher is easy to run without having read its schema. A guessed argument it
// does not take would be dropped in silence, so the call is sent back with the schema instead.
type Schema = {
  properties?: Record<string, unknown>
  required?: string[]
  additionalProperties?: unknown
}

/** What to tell the agent when the arguments do not fit the tool, or undefined when they may. */
export function misfit(
  { name, inputSchema }: { name: string; inputSchema?: unknown },
  given: unknown,
): string | undefined {
  const { properties, required = [], additionalProperties } = (inputSchema ?? {}) as Schema

  if (!properties || typeof given !== 'object' || given === null) return undefined
  const args = given as Record<string, unknown>
  const missing = required.filter((key) => args[key] === undefined)
  // A `label` only titles the step, and the agent is told to send one.
  const unknown = additionalProperties
    ? []
    : Object.keys(args).filter((key) => key !== 'label' && !Object.hasOwn(properties, key))

  if (!missing.length && !unknown.length) return undefined

  return [
    `Nothing ran: these arguments do not fit ${name}.`,
    missing.length ? `Missing: ${missing.join(', ')}.` : '',
    unknown.length ? `Not taken: ${unknown.join(', ')}.` : '',
    `Call it again with arguments of this input schema: ${JSON.stringify(inputSchema)}`,
  ]
    .filter(Boolean)
    .join(' ')
}
