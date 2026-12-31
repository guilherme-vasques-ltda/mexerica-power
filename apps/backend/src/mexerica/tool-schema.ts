// The shape every client takes a tool's input in: one plain object. A root with no type makes
// Claude Code 2.1.347 refuse the whole tool list, and the model API refuses a union there.
import { isSpecType } from '@modelcontextprotocol/server'

import { logEvent } from '@/lib/observability'

type Schema = Record<string, unknown>
type Option = { properties?: Record<string, Schema>; required?: string[]; [key: string]: unknown }

const UNIONS = ['oneOf', 'anyOf', 'allOf']
const plainObject = (schema: Schema) =>
  schema.type === 'object' && !UNIONS.some((key) => key in schema)

/** One field as the options that have it declare it: their values together, or any of their shapes. */
function sharedField(shapes: Schema[]): Schema {
  const different = [...new Map(shapes.map((shape) => [JSON.stringify(shape), shape])).values()]

  if (different.length === 1) return different[0]!

  return different.every((shape) => 'const' in shape)
    ? { type: different[0]!.type, enum: different.map((shape) => shape.const) }
    : { anyOf: different }
}

/** Which fields go with each value of the field that tells the options apart. */
function choices(options: Option[], choice: string): string {
  return options
    .map(({ properties = {}, required = [] }) => {
      const fields = Object.keys(properties)
        .filter((name) => name !== choice)
        .map((name) => (required.includes(name) ? name : `${name} (optional)`))

      return `${String(properties[choice]!.const)}: ${fields.join(', ') || 'nothing else'}`
    })
    .join('; ')
}

/** The same input as one object. Which fields go together is told in words; the tool still checks it. */
export function objectInput(schema: Schema): Schema {
  if (plainObject(schema)) return schema
  const options = (schema.oneOf ?? schema.anyOf ?? []) as Option[]

  if (options.length === 0 || !options.every(plainObject)) return { type: 'object' }
  const names = [...new Set(options.flatMap(({ properties = {} }) => Object.keys(properties)))]
  const properties = Object.fromEntries(
    names.map((name) => [
      name,
      sharedField(options.flatMap(({ properties: own }) => (own?.[name] ? [own[name]] : []))),
    ]),
  )
  const choice = names.find((name) =>
    options.every((option) => 'const' in (option.properties?.[name] ?? {})),
  )

  if (choice) properties[choice] = { ...properties[choice], description: choices(options, choice) }

  return {
    type: 'object',
    properties,
    required: names.filter((name) => options.every(({ required }) => required?.includes(name))),
    ...(options.every((option) => option.additionalProperties === false)
      ? { additionalProperties: false }
      : {}),
  }
}

/** The tools to announce: one a client would refuse is left out and logged, never the whole list. */
export function acceptedTools(definitions: readonly unknown[]): unknown[] {
  return definitions.filter((definition) => {
    if (isSpecType.Tool(definition) && plainObject(definition.inputSchema)) return true
    logEvent('error', 'mexerica.mcp.tool_left_out', {
      tool: String((definition as { name?: unknown } | null)?.name),
    })

    return false
  })
}
