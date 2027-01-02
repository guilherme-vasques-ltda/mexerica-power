// The server's own secret rules (apps/backend/src/lib/secrets), staged as plain modules beside the
// project file server, which covers what it reads on this computer (MEP-2716).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), '../../../backend/src')
export const SECRET_RULE_SOURCES = [
  'lib/secrets/nuphos-rule.ts',
  'lib/secrets/pem-block.ts',
  'lib/secrets/scan-merge.ts',
  'lib/secrets/scan-view.ts',
  'mexerica/secrets/escaped-text.ts',
  'mexerica/secrets/provider-shapes.ts',
]

const INDEX = `import { escapesAsSpace } from './escaped-text.mjs'
import { findNuphosSecrets } from './nuphos-rule.mjs'
import { mergeFindings } from './scan-merge.mjs'
import { scanView } from './scan-view.mjs'

const find = (text) => {
  const options = { contextual: true, pemHeaders: true }
  const findings = findNuphosSecrets(text, options)
  const spaced = escapesAsSpace(text)
  const view = scanView(text)

  if (spaced !== text) findings.push(...find(spaced))
  for (const { kind, range } of view ? findNuphosSecrets(view.text, options) : [])
    findings.push({ kind, range: view.toOriginal(range) })

  return mergeFindings(findings)
}

export function redact(text) {
  let out = ''
  let copied = 0

  for (const { kind, range } of find(text)) {
    out += text.slice(copied, range[0]) + '[REDACTED:' + kind + ']'
    copied = range[1]
  }

  return out + text.slice(copied)
}
`

/** Writes `secret-rule.mjs` and what it imports into `out`. */
export function stageSecretRule(out) {
  mkdirSync(out, { recursive: true })
  for (const source of SECRET_RULE_SOURCES) {
    const code = stripTypeScriptTypes(readFileSync(join(BACKEND, source), 'utf8')).replace(
      /from '(?:@\/mexerica\/secrets|\.)\/([\w-]+)'/gu,
      "from './$1.mjs'",
    )

    writeFileSync(join(out, source.split('/').at(-1).replace(/ts$/, 'mjs')), code)
  }
  writeFileSync(join(out, 'secret-rule.mjs'), INDEX)
}
