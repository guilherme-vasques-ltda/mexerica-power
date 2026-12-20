// The bench's pure logic: reading driver answers, judging each check and writing the report.
// Nothing here talks to the driver, so the tests can feed it any answer.

export const PASSED = 'passed'
export const FAILED = 'failed'
export const SKIPPED = 'skipped'

export const EXIT_OK = 0
export const EXIT_FAILED = 1
export const EXIT_CANNOT_RUN = 2

const LABEL = { [PASSED]: 'PASSOU', [FAILED]: 'FALHOU', [SKIPPED]: 'PULOU' }
const FRONT_FIELDS = ['frontmost', 'is_frontmost', 'active', 'is_active', 'focused', 'is_focused']
const PERMISSION_FIELDS = ['accessibility', 'uia', 'atspi']
const TEXT_KEYS = /^(?:value|title|label|name|description|text|help|role_description|ax_value)$/i
const TREE_KEYS = /tree|markdown|snapshot/i
const NOISE = [
  /\[\s*\d+\s*\]/g,
  /\b(?:\w+_)?(?:x|y|w|h|width|height|id|pid|index|layer)\s*[=:]\s*-?\d+/gi,
]
const STANDALONE_84 = /(?:^|[^\w.,])84(?![\w.,])/
const HISTORY_LINE = /12\s*[×x*]\s*7/

export const check = (id, status, reason) => ({ id, status, reason })

/** Every readable string in an accessibility tree, whether it came as JSON or as text. */
export function treeStrings({ data, text }) {
  const found = []
  const walk = (node, key) => {
    if (typeof node === 'string') {
      if (key === undefined || TEXT_KEYS.test(key) || TREE_KEYS.test(key)) found.push(node)
    } else if (Array.isArray(node)) {
      for (const item of node) walk(item, key)
    } else if (node && typeof node === 'object') {
      for (const [name, value] of Object.entries(node)) walk(value, name)
    }
  }

  walk(data ?? null, undefined)
  if (text && !/^\s*[[{]/.test(text)) found.push(text)
  const strings = []

  for (const value of found) {
    for (const line of value.split(/\r?\n/)) {
      let clean = line

      for (const pattern of NOISE) clean = clean.replace(pattern, ' ')
      if (clean.trim()) strings.push(clean)
    }
  }
  return strings
}

export const hasStandalone84 = (strings) => strings.some((value) => STANDALONE_84.test(value))

/** Did 12 × 7 = 84 appear? Linux GNOME only counts a history line that shows the sum. */
export function resultCheck(before, after, platform) {
  if (before.length === 0 || after.length === 0)
    return check('result', SKIPPED, 'a árvore de acessibilidade da calculadora não pôde ser lida')
  if (hasStandalone84(before))
    return check('result', SKIPPED, '"84" já estava na tela antes da conta; nada a provar')
  if (platform === 'linux' && !after.some((value) => HISTORY_LINE.test(value)))
    return check('result', SKIPPED, 'a árvore não mostra a linha do histórico da conta')
  return hasStandalone84(after)
    ? check('result', PASSED, '"84" apareceu na calculadora depois de 1 2 × 7 =')
    : check('result', FAILED, '"84" não apareceu na calculadora depois de 1 2 × 7 =')
}

/** A cursor position, or null when the driver could not tell. */
export function cursorFrom(data) {
  if (!data || data.available === false) return null
  const { x, y } = data

  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

export function pointerCheck(before, after) {
  if (!before || !after)
    return check('pointer', SKIPPED, 'o driver não informou a posição do cursor')
  const dx = after.x - before.x
  const dy = after.y - before.y

  return dx === 0 && dy === 0
    ? check('pointer', PASSED, 'o cursor ficou parado (0 px)')
    : check('pointer', FAILED, `o cursor andou ${String(dx)} px em x e ${String(dy)} px em y`)
}

/**
 * The frontmost app from list_apps or list_windows, `null` when none is marked, or `undefined`
 * when the answer carries no active/frontmost/focused field at all.
 */
export function frontmostFrom(data) {
  const records = [data?.apps, data?.windows, data?.processes, Array.isArray(data) ? data : null]
    .filter(Array.isArray)
    .flat()
    .filter((record) => record && typeof record === 'object')
  const field = FRONT_FIELDS.find((name) =>
    records.some((record) => typeof record[name] === 'boolean'),
  )

  if (!field) return undefined
  const front = records.find((record) => record[field] === true)

  return front ? { pid: front.pid ?? null, name: front.name ?? front.app_name ?? null } : null
}

const sameApp = (a, b) =>
  a.pid !== null && b.pid !== null ? a.pid === b.pid : a.name !== null && a.name === b.name

export function frontCheck(before, after, skipReason) {
  if (skipReason) return check('front', SKIPPED, skipReason)
  if (before === undefined || after === undefined)
    return check('front', SKIPPED, 'o driver não marca qual app está na frente')
  if (!before || !after) return check('front', SKIPPED, 'nenhum app estava marcado como da frente')
  return sameApp(before, after)
    ? check('front', PASSED, 'o app da frente continuou o mesmo')
    : check('front', FAILED, 'o app da frente mudou durante a conta')
}

/** The permission the driver reports as denied, or null when none is. */
export function deniedPermission(data) {
  if (!data || typeof data !== 'object') return null
  return (
    PERMISSION_FIELDS.find((name) => data[name] === false || data[name]?.granted === false) ?? null
  )
}

/** The calculator's process and its first window from launch_app or list_windows. */
export function windowFrom(data, pid) {
  const windows = (Array.isArray(data?.windows) ? data.windows : []).filter(
    (window) =>
      window &&
      window.window_id !== undefined &&
      (pid === undefined || window.pid === undefined || window.pid === pid),
  )
  const visible = windows.find((window) => window.is_on_screen !== false) ?? windows[0]

  return visible ? visible.window_id : null
}

export function verdict(checks) {
  if (checks.some((item) => item.status === FAILED))
    return { verdict: FAILED, exitCode: EXIT_FAILED }
  return { verdict: PASSED, exitCode: EXIT_OK }
}

export function summary(checks) {
  const count = (status) => checks.filter((item) => item.status === status).length

  return { passed: count(PASSED), failed: count(FAILED), skipped: count(SKIPPED) }
}

const CHECK_NAMES = { result: 'resultado', pointer: 'cursor', front: 'app da frente' }

export function renderReport(report) {
  const lines = [
    'Bancada de prova do motor (12 × 7)',
    `Plataforma: ${report.platform.os} ${report.platform.arch}`,
    `Driver: ${report.driverVersion ?? 'desconhecido'}`,
    '',
  ]

  if (report.error) {
    lines.push(`NÃO RODOU: ${report.error}`, '', 'Saída: 2')
    return lines.join('\n')
  }
  for (const item of report.checks)
    lines.push(`[${LABEL[item.status]}] ${CHECK_NAMES[item.id] ?? item.id}: ${item.reason}`)
  lines.push('', 'Tempos (ms):')
  for (const timing of report.timings)
    lines.push(
      `  ${timing.action.padEnd(10)} ${String(timing.ms).padStart(6)}${timing.ok ? '' : '  (erro)'}`,
    )
  const { passed, failed, skipped } = report.summary

  lines.push(
    '',
    `Passaram ${String(passed)}, falharam ${String(failed)}, pularam ${String(skipped)}. Pulado não conta como aprovado.`,
    `Veredito: ${report.verdict === FAILED ? 'FALHOU' : 'SEM FALHAS'} (saída ${String(report.exitCode)})`,
  )
  return lines.join('\n')
}
