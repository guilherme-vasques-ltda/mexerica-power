export const MAX_YAML_BYTES = 16_384
export const MAX_YAML_LINES = 1_000
export const MAX_YAML_DEPTH = 32
export const MAX_YAML_ALIAS_COUNT = 25

function countLineBlockIndicators(line: string, start: number): number {
  let count = 0

  for (let i = start; i < line.length; i += 1) {
    const ch = line[i]
    const next = line[i + 1]
    const isSep = next === undefined || next === ' ' || next === '\t'

    if ((ch === '-' || ch === '?' || ch === ':') && isSep) {
      count += 1
    }
  }

  return count
}

function lineIndentWidth(line: string): { indent: number; firstNonSpace: number } {
  let indent = 0
  let i = 0

  while (i < line.length) {
    if (line[i] === ' ') indent += 1
    else if (line[i] === '\t') indent += 2
    else break
    i += 1
  }

  return { indent, firstNonSpace: i }
}

function updateFlowDepth(line: string, start: number, current: number): number {
  let depth = current

  for (let i = start; i < line.length; i += 1) {
    const ch = line[i]

    if (ch === '[' || ch === '{') {
      depth += 1
      if (depth > MAX_YAML_DEPTH) return depth
    } else if ((ch === ']' || ch === '}') && depth > 0) {
      depth -= 1
    }
  }

  return depth
}

function updateIndentStack(indentStack: number[], indent: number): number {
  while (indentStack.length > 1 && indent < (indentStack.at(-1) ?? 0)) indentStack.pop()
  if (indent > (indentStack.at(-1) ?? 0)) indentStack.push(indent)

  return indentStack.length
}

/** Checks size, line count, block indentation, inline block indicators, and flow nesting bounds. */
export function exceedsYamlSafetyBounds(content: string): boolean {
  if (content.length > MAX_YAML_BYTES || Buffer.byteLength(content, 'utf8') > MAX_YAML_BYTES) {
    return true
  }
  const lines = content.split('\n')

  if (lines.length > MAX_YAML_LINES) return true
  const indentStack: number[] = [0]
  let flowDepth = 0

  for (const line of lines) {
    const { indent, firstNonSpace } = lineIndentWidth(line)

    if (firstNonSpace < line.length && line[firstNonSpace] !== '#') {
      const indentDepth = updateIndentStack(indentStack, indent)
      const inlineBlocks = countLineBlockIndicators(line, firstNonSpace)

      if (indentDepth + inlineBlocks + flowDepth > MAX_YAML_DEPTH) return true
    }
    flowDepth = updateFlowDepth(line, firstNonSpace, flowDepth)
    if (flowDepth > MAX_YAML_DEPTH) return true
  }

  return false
}
