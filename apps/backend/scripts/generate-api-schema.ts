// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { z } from 'zod'

import { assertApiOperationSchemas, atlasApiOperations } from '../src/lib/api'

type JsonSchema = Record<string, unknown>

const checkOnly = process.argv.includes('--check')
const openApiPath = fileURLToPath(new URL('../src/generated/api/openapi.json', import.meta.url))

function toJsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'input'): JsonSchema {
  const { $schema: _schema, ...json } = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io,
  })

  return json
}

function parametersFromSchema(
  location: 'path' | 'query',
  schema: z.ZodTypeAny | undefined,
): JsonSchema[] {
  if (!schema) return []
  const json = toJsonSchema(schema)
  const properties =
    json.properties && typeof json.properties === 'object'
      ? (json.properties as Record<string, JsonSchema>)
      : {}
  const required = Array.isArray(json.required)
    ? new Set(json.required as string[])
    : new Set<string>()

  return Object.entries(properties).map(([name, propertySchema]) => ({
    name,
    in: location,
    required: location === 'path' || required.has(name),
    schema: propertySchema,
  }))
}

function buildOpenApi() {
  const paths: Record<string, Record<string, JsonSchema>> = {}

  for (const operation of atlasApiOperations) {
    assertApiOperationSchemas(operation)
    const path = operation.path.replace(/:(\w+)/g, '{$1}')

    paths[path] ??= {}
    const parameters = [
      ...parametersFromSchema('path', operation.pathSchema),
      ...parametersFromSchema('query', operation.querySchema),
    ]
    const requestSchema = operation.requestSchema ? toJsonSchema(operation.requestSchema) : null
    const responseSchema = toJsonSchema(operation.responseSchema, 'output')

    paths[path][operation.method] = {
      operationId: operation.operationId,
      tags: operation.tags,
      summary: operation.summary,
      description: operation.description,
      ...(operation.auth === 'bearer' ? { security: [{ bearerAuth: [] }] } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(requestSchema
        ? {
            requestBody: {
              required: true,
              content: {
                [operation.requestContentType ?? 'application/json']: {
                  schema: requestSchema,
                },
              },
            },
          }
        : {}),
      responses: {
        [operation.successStatus ?? 200]: {
          description: operation.successStatus === 201 ? 'Created' : 'OK',
          content: {
            'application/json': {
              schema: responseSchema,
            },
          },
        },
        400: { description: 'Invalid request' },
        401: { description: 'Unauthorized' },
        404: { description: 'Not found' },
      },
    }
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Nuphos API',
      version: '0.1.0',
      description: 'Generated from the Nuphos API operation registry.',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
        },
      },
    },
    paths,
  }
}

async function writeGenerated(path: string, value: unknown) {
  const next = `${JSON.stringify(value, null, 2)}\n`

  if (checkOnly) {
    const current = await readFile(path, 'utf8').catch(() => null)

    if (current !== next) {
      throw new Error(`${path} is stale. Run: bun run generate:api`)
    }

    return
  }
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, next)
}

await writeGenerated(openApiPath, buildOpenApi())

if (!checkOnly) {
  console.log(`Generated ${openApiPath}`)
}
