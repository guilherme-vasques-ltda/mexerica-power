// Mexerica: a provider may repeat the key it refused in its error, in a shape no pattern knows.
// Whatever Pi has saved as a key is taken out of an error before anyone reads it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Shorter than this, a "key" is a placeholder such as `ollama`, and would cut ordinary words.
const SHORTEST = 8

const unescaped = (value) => value.replace(/\$([$!])/gu, '$1')

/** The text without any API key saved in this agent directory. */
export function withoutSavedKeys(agentDir, text, read = readFileSync) {
  let saved
  try {
    saved = JSON.parse(read(join(agentDir, 'auth.json'), 'utf8'))
  } catch {
    return text
  }
  return Object.values(saved ?? {})
    .map((entry) => entry?.key)
    .filter((key) => typeof key === 'string')
    .map(unescaped)
    .filter((key) => key.length >= SHORTEST)
    .sort((a, b) => b.length - a.length)
    .reduce((clean, key) => clean.replaceAll(key, '[redacted]'), text)
}
