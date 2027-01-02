type Command =
  | { kind: 'open'; url: string }
  | { kind: 'link' | 'check'; label: string; group?: string }
  | { kind: 'fill'; label: string; value: string }
  | { kind: 'send'; label: string }
  | { kind: 'read' | 'clear' | 'handoff' | 'unsupported' }

export function cornerCommand(text: string, confirmSend = false): Command | null {
  const separator = text.indexOf(':')

  if (separator < 0) return null
  const name = text.slice(0, separator).trim().toLowerCase()

  if (name !== 'navegador no canto' && name !== 'corner browser') return null
  const rest = text.slice(separator + 1).trim()

  if (rest.length > 800) return { kind: 'unsupported' }
  if (/^(?:ler|read)$/iu.test(rest)) return { kind: 'read' }
  if (/^(?:apagar os dados|clear data)$/iu.test(rest)) return { kind: 'clear' }
  const send = confirmSend ? /^(?:enviar|send)(?:\s+"([^"]{1,100})")?$/iu.exec(rest) : null

  if (send) return { kind: 'send', label: send[1] ?? '' }
  if (/^(?:enviar|send|apagar|delete|pagar|pay)(?:\s|$)/iu.test(rest)) return { kind: 'handoff' }
  const open = /^(?:abrir|open)\s+(https:\/\/\S+)$/iu.exec(rest)

  if (open?.[1]) return { kind: 'open', url: open[1] }
  const target =
    /^(clicar|click|marcar|check) {1,8}"([^"]{1,100})"(?: {1,8}(?:em|in) {1,8}"([^"]{1,100})")?$/iu.exec(
      rest,
    )

  if (target?.[2])
    return {
      kind: /^(?:clicar|click)$/iu.test(target[1] ?? '') ? 'link' : 'check',
      label: target[2],
      ...(target[3] ? { group: target[3] } : {}),
    }
  const fill = /^(?:preencher|fill)\s+"([^"]{1,100})"\s*=\s*"([^"]{1,300})"$/iu.exec(rest)

  if (fill?.[1] && fill[2]) return { kind: 'fill', label: fill[1], value: fill[2] }

  return { kind: 'unsupported' }
}
