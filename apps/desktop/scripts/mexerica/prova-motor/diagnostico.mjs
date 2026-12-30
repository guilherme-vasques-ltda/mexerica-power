const classes = [
  [
    'invalid arguments',
    /invalid (?:args|arguments|params|request)|missing required|unknown field/i,
  ],
  ['unknown tool', /unknown tool|not a registered tool|tool not found/i],
  ['permission', /permission|access denied|not authorized/i],
  ['snapshot', /snapshot|screenshot|stored frame/i],
  ['focus', /focus|foreground|occlud/i],
  ['deadline', /timeout|timed out|deadline/i],
  ['target', /window.+(?:not found|mismatch|no longer|unavailable)|target.+(?:changed|not found)/i],
]

export function medicaoSegura({ dados, texto, erro }) {
  const elementos = Array.isArray(dados.elements) ? dados.elements : null
  const rows = elementos?.length ?? null
  const tokens = elementos?.filter((node) => typeof node?.element_token === 'string').length ?? null
  const motivo = erro ? (classes.find(([, pattern]) => pattern.test(texto))?.[0] ?? 'other') : 'ok'

  return { motivo, rows, tokens, janela: Number.isSafeInteger(dados.window_id) }
}
