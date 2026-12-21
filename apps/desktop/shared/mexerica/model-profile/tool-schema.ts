// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { oneOf, record, strings } from '../json-shape.ts'

const maxDepth = 24
const maxNodes = 10_000
const schemaTypes = ['object', 'array', 'string', 'boolean', 'integer', 'number', 'null'] as const
const commonKeys = new Set(['type', 'description', 'title', 'enum'])
const keywords: Record<(typeof schemaTypes)[number], readonly string[]> = {
  object: ['properties', 'required', 'additionalProperties'],
  array: ['items', 'minItems', 'maxItems'],
  string: ['minLength', 'maxLength'],
  integer: ['minimum', 'maximum'],
  number: ['minimum', 'maximum'],
  boolean: [],
  null: [],
}

type Fields = Record<string, unknown>

function plainRecord(value: unknown): Fields | null {
  const fields = record(value)

  if (!fields) return null
  const prototype: unknown = Object.getPrototypeOf(fields)

  return prototype === null || prototype === Object.prototype ? fields : null
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function size(value: unknown): value is number {
  return finite(value) && Number.isSafeInteger(value) && value >= 0
}

function bounds(min: unknown, max: unknown, check: (value: unknown) => value is number): boolean {
  return (
    (min === undefined || check(min)) &&
    (max === undefined || check(max)) &&
    (min === undefined || max === undefined || min <= max)
  )
}

function inside(value: number, min: unknown, max: unknown): boolean {
  return (!finite(min) || value >= min) && (!finite(max) || value <= max)
}

function codePoints(value: string): number {
  let count = 0

  for (
    let index = 0;
    index < value.length;
    index += (value.codePointAt(index) ?? 0) > 0xffff ? 2 : 1
  )
    count += 1

  return count
}

function scalar(schema: Fields, value: unknown): boolean {
  switch (schema.type) {
    case 'string':
      return (
        typeof value === 'string' && inside(codePoints(value), schema.minLength, schema.maxLength)
      )
    case 'integer':
      return (
        finite(value) &&
        Number.isSafeInteger(value) &&
        inside(value, schema.minimum, schema.maximum)
      )
    case 'number':
      return finite(value) && inside(value, schema.minimum, schema.maximum)
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    default:
      return false
  }
}

function visitWithinBudget() {
  let remaining = maxNodes

  return (depth: number) => depth <= maxDepth && --remaining >= 0
}

function validEnum(schema: Fields): boolean {
  if (schema.enum === undefined) return true
  const choices: readonly unknown[] = Array.isArray(schema.enum) ? schema.enum : []

  return (
    choices.length > 0 &&
    choices.length <= maxNodes &&
    new Set(choices).size === choices.length &&
    [...choices].every((choice) => scalar(schema, choice))
  )
}

function validProperties(schema: Fields, check: (child: unknown) => boolean): boolean {
  const properties = plainRecord(schema.properties)
  const required = schema.required === undefined ? [] : strings(schema.required)

  return (
    properties !== null &&
    required !== null &&
    schema.additionalProperties === false &&
    new Set(required).size === required.length &&
    [...required].every((name) => typeof name === 'string' && Object.hasOwn(properties, name)) &&
    Object.values(properties).every(check)
  )
}

function validSchemaMetadata(schema: Fields, allowed: readonly string[]): boolean {
  return (
    Object.keys(schema).every((key) => commonKeys.has(key) || allowed.includes(key)) &&
    (schema.title === undefined || typeof schema.title === 'string') &&
    (schema.description === undefined || typeof schema.description === 'string') &&
    validEnum(schema)
  )
}

function validSchema(root: unknown): root is Fields {
  const visit = visitWithinBudget()

  function check(value: unknown, depth: number): boolean {
    const schema = plainRecord(value)

    if (!visit(depth) || !schema || !oneOf(schema.type, schemaTypes)) return false
    if (!validSchemaMetadata(schema, keywords[schema.type])) return false
    switch (schema.type) {
      case 'object':
        return validProperties(schema, (child) => check(child, depth + 1))
      case 'array':
        return bounds(schema.minItems, schema.maxItems, size) && check(schema.items, depth + 1)
      case 'string':
        return bounds(schema.minLength, schema.maxLength, size)
      case 'number':
      case 'integer':
        return bounds(schema.minimum, schema.maximum, finite)
      case 'boolean':
      case 'null':
        return true
    }
  }

  return check(root, 0)
}

function validValue(schema: Fields, value: unknown): boolean {
  const visit = visitWithinBudget()

  function check(node: Fields, data: unknown, depth: number): boolean {
    if (!visit(depth)) return false
    if (node.type === 'object') {
      const fields = plainRecord(data)
      const properties = node.properties as Partial<Record<string, Fields>>

      return Boolean(
        fields &&
        ((node.required as string[] | undefined) ?? []).every((key) =>
          Object.hasOwn(fields, key),
        ) &&
        Object.entries(fields).every(([key, child]) => {
          if (!Object.hasOwn(properties, key)) return false
          const property = properties[key]

          return property !== undefined && check(property, child, depth + 1)
        }),
      )
    }
    if (node.type === 'array') {
      if (
        !Array.isArray(data) ||
        data.length > maxNodes ||
        !inside(data.length, node.minItems, node.maxItems)
      )
        return false
      for (let index = 0; index < data.length; index += 1) {
        if (!Object.hasOwn(data, index) || !check(node.items as Fields, data[index], depth + 1))
          return false
      }

      return true
    }

    return scalar(node, data) && (!Array.isArray(node.enum) || node.enum.includes(data))
  }

  return check(schema, value, 0)
}

export function validateToolSchema(
  schema: unknown,
  value: unknown,
  root: 'object' | 'any',
): 'invalid-schema' | 'invalid-value' | 'valid' {
  if (!validSchema(schema) || (root === 'object' && schema.type !== 'object'))
    return 'invalid-schema'

  return validValue(schema, value) ? 'valid' : 'invalid-value'
}
