// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure local voice control parser (pt-BR and en). Matches whole-sentence control commands only:
// substeps like "cancela o envio" return null so they route to the model instead of acting locally.

export type LocalVoiceControlAction = 'pause' | 'resume' | 'stop' | 'cancel' | 'clear'

const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** "Stop" said in the middle of the work halts it at once and can be continued. */
const PAUSE_SET = new Set([
  'pausa',
  'pausar',
  'pause',
  'para',
  'parar',
  'pare',
  'para tudo',
  'pare tudo',
  'stop',
  'stop everything',
])
const RESUME_SET = new Set([
  'continua',
  'continuar',
  'continue',
  'retoma',
  'retomar',
  'retome',
  'resume',
  'go on',
])
/** Ending throws the work away, so it takes a word that means nothing else. */
const STOP_SET = new Set([
  'encerra',
  'encerrar',
  'encerre',
  'encerra o skyberga',
  'encerrar o skyberga',
  'end session',
  'end the session',
  'end skyberga',
])
const CANCEL_SET = new Set(['cancela', 'cancelar', 'cancel'])
const CLEAR_SET = new Set([
  'limpa',
  'limpar',
  'limpa a tela',
  'limpar a tela',
  'limpa tela',
  'limpa isso',
  'limpar isso',
  'limpa desenhos',
  'limpar desenhos',
  'limpa os desenhos',
  'limpar os desenhos',
  'clear',
  'clear screen',
  'clear the screen',
  'clear drawings',
  'clear this',
])

function stripPolite(raw: string): string {
  let out = raw.trim()

  while (out.endsWith('.') || out.endsWith('!')) out = out.slice(0, -1).trimEnd()
  for (const prefix of ['por favor', 'pfv', 'please']) {
    const f = fold(out)

    if (f.startsWith(`${prefix} `) || f.startsWith(`${prefix},`)) {
      out = out.slice(prefix.length)
      while (out.startsWith(' ') || out.startsWith(',')) out = out.slice(1)
      break
    }
  }
  for (const suffix of ['por favor', 'pfv', 'please']) {
    const f = fold(out)

    if (f.endsWith(` ${suffix}`) || f.endsWith(`, ${suffix}`) || f.endsWith(`,${suffix}`)) {
      out = out.slice(0, out.length - suffix.length)
      while (out.endsWith(' ') || out.endsWith(',')) out = out.slice(0, -1)
      break
    }
  }

  return out.trim()
}

/** Matches local pause/resume/stop/cancel/clear voice commands only when they are the whole utterance. */
export function parseLocalVoiceControl(input: unknown): LocalVoiceControlAction | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()

  if (!trimmed || trimmed.length > 120 || trimmed.includes('?') || trimmed.includes(';'))
    return null
  const cleaned = stripPolite(trimmed)

  if (!cleaned || cleaned.includes(',')) return null
  const key = fold(cleaned)

  if (PAUSE_SET.has(key)) return 'pause'
  if (RESUME_SET.has(key)) return 'resume'
  if (STOP_SET.has(key)) return 'stop'
  if (CANCEL_SET.has(key)) return 'cancel'
  if (CLEAR_SET.has(key)) return 'clear'

  return null
}
