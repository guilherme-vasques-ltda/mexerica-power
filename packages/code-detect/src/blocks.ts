/** How many lines were recognized, and where to try again when none were. */
export type LineScan = { count: number; next: number }

const KEY = /^(\s*)((?:- )?)("[^"]+"|[A-Za-z_][\w./-]*):(?:\s+(\S.*))?$/

/** How many lines from `from` are one YAML document, if any. It needs a value nested under a key. */
export function yamlLines(lines: string[], from: number): LineScan {
  if (!/^(?:---\s*$|[a-z_][\w./-]*:(?:\s|$))/.test(lines[from] ?? ''))
    return { count: 0, next: from + 1 }
  let keys = 0
  let filled = 0
  let nested = false
  let parent = -1
  let end = from

  for (let i = from; i < lines.length; i++) {
    const line = lines[i] ?? ''

    if (!line.trim()) continue
    const key = KEY.exec(line)
    const indent = line.length - line.trimStart().length

    if (key) {
      if (indent === 0 && !key[2] && !/^[a-z_"]/.test(key[3] ?? '')) break
      keys++
      if (parent >= 0 && (indent > parent || key[2]) && key[4]) nested = true
      if (!key[4]) parent = indent
    } else if (!/^\s*(?:- \S|#|---\s*$)/.test(line) && (indent === 0 || parent < 0)) break
    // A list or comment after a blank line is the message going on.
    if (!key && indent === 0 && !lines[i - 1]?.trim() && i > from) break
    filled++
    end = i + 1
  }

  const sure = nested && keys >= 3 && filled >= 4

  return { count: sure ? end - from : 0, next: Math.max(end, from + 1) }
}

const MAX_LINE = 2000
const MODIFIERS = String.raw`(?:(?:export|default|async|public|private|protected|static|final|abstract|pub)\s+)*`
const STRONG = [
  new RegExp(String.raw`^${MODIFIERS}function\b\*?\s*[\w$]*\s*\(`),
  new RegExp(
    String.raw`^${MODIFIERS}(?:class|interface|enum|struct|trait|impl|namespace)\s+[\w$].*[{:]$`,
  ),
  new RegExp(String.raw`^${MODIFIERS}(?:const|let|var|val)\s+[\w$[{][^=]*=\s*\S`),
  new RegExp(String.raw`^${MODIFIERS}type\s+\w+(?:<.+>)?\s*=\s*\S`),
  /^import\s+(?:.+\s+from\s+)?['"][^'"]+['"];?$/,
  /^from\s+[\w.]+\s+import\s+[\w*(]/,
  /^(?:async\s+)?def\s+\w+\s*\(.*\).*:?$/,
  /^(?:func|fn|fun|pub fn)\s+.*[({]/,
  /^(?:if|for|while|switch|catch)\s*\(.*\)\s*\{$/,
  /^(?:public|private|protected|static)\s+[\w<>[\], ]+\(.*\)\s*\{?$/,
  /^#include\s*[<"]/,
  /^<\?php\b/,
  /^[.#@:\w][\w\s.#:>,()@*=[\]"-]*\{$/,
]
const WEAK = [
  /^[\])}]+[;,)]*$/,
  /^\}\s*(?:else|catch|finally|while)\b.*$/,
  /^(?:return|throw|await|yield|raise)\b.*[;)\]}\w'"]$/,
  /^(?:import|package|using|use)\s+[\w.:*{}, ]+(?:\s+as\s+\w+)?;?$/,
  /^(?:if|for|while|with|try|elif|else|except|finally)\b.*:$/,
  /^[\w$.[\]'"]+\s*[-+*/]?=\s*\S/,
  /^[\w$.]+\(.*\)?[;,{]?$/,
  /^(?:\/\/|\/\*|\*\/)/,
  /^@\w+(?:\(.*\))?$/,
]

const matches = (shapes: RegExp[], line: string) => shapes.some((shape) => shape.test(line))

const LANGUAGES: [string, RegExp][] = [
  ['php', /^<\?php\b/m],
  ['c', /^#include\s*[<"]/m],
  [
    'python',
    /^\s*(?:(?:async\s+)?def\s+\w+\s*\(.*\).*:|from\s+[\w.]+\s+import\s|class\s+\w+.*:)\s*$/m,
  ],
  ['python', /^from\s+[\w.]+\s+import\s/m],
  ['go', /^(?:package\s+\w+$|func\s.*\{$)/m],
  ['rust', /^(?:pub\s+)?(?:fn\s|impl\s|use\s+\w+::)/m],
  ['java', /^\s*(?:public|private|protected)\s+(?:static\s+|final\s+)*[\w<>[\]]+\s+\w+.*[{;]$/m],
  [
    'typescript',
    /^\s*(?:export\s+|async\s+)*(?:function|const|let|var|import|interface|type|class)\b/m,
  ],
  ['css', /^\s+[\w-]+:\s*[^;{]+;$/m],
]

export function sourceLanguage(source: string): string {
  return LANGUAGES.find(([, shape]) => shape.test(source))?.[0] ?? 'javascript'
}

/** How many lines from `from` are program code, if any. */
export function sourceLines(lines: string[], from: number): LineScan {
  let strong = 0
  let shaped = 0
  let end = from

  for (let i = from; i < lines.length; i++) {
    const raw = lines[i] ?? ''
    const line = raw.trim()

    if (!line) continue
    if (line.length > MAX_LINE) break
    const indented = /^(?: {2}|\t)/.test(raw)
    const isStrong = matches(STRONG, line)

    if (i === from && (indented || !(isStrong || matches(WEAK, line)))) break
    if (!isStrong && !indented && !matches(WEAK, line)) break
    // An indented list or paragraph is Markdown, not code.
    if (indented && !isStrong && /^(?:[-*+]|\d+[.)])\s/.test(line)) break
    if (isStrong) strong++
    if (isStrong || matches(WEAK, line) || (indented && /[;{}()=:,]$|^[.<]/.test(line))) shaped++
    end = i + 1
  }
  const sure = strong >= 1 && shaped >= 3 && lines.slice(from, end).filter(Boolean).length >= 3

  return { count: sure ? end - from : 0, next: Math.max(end, from + 1) }
}
