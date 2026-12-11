// OpenCode 2.x lists the configuration sources it read instead of the merged result.
// The effective configuration is rebuilt from them in listed order, with the session's
// inline content last, and any source that cannot be read fails closed.
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export function parseJsonc(text) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) throw new Error('Unterminated comment.')
      i = end + 1
    } else out += c
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/gu, '$1'))
}

export function mergeConfig(base, next) {
  const merged = { ...base }
  for (const [key, value] of Object.entries(next)) {
    merged[key] = isObject(value) && isObject(base[key]) ? mergeConfig(base[key], value) : value
  }
  return merged
}

export async function effectiveConfigFromSources(sources, inlineContent, read = readFile) {
  let config = {}
  for (const source of sources) {
    if (!isObject(source)) throw new Error('Unrecognized configuration source.')
    if (typeof source.path !== 'string') {
      if (source.type === 'env' || source.type === 'content') continue
      throw new Error('Configuration source without a path.')
    }
    if (basename(source.path) === 'auth.json') continue
    const parsed = parseJsonc(await read(source.path, 'utf8'))
    if (!isObject(parsed)) throw new Error('Configuration source is not an object.')
    config = mergeConfig(config, parsed)
  }
  if (inlineContent) {
    const parsed = parseJsonc(inlineContent)
    if (!isObject(parsed)) throw new Error('Inline configuration is not an object.')
    config = mergeConfig(config, parsed)
  }
  return config
}
