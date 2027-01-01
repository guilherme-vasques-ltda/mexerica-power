const headers = [
  'Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho.',
  'Review requests before sending. This only approves assigning the work.',
]

export function distributionDraft(value: unknown) {
  if (typeof value !== 'string' || value.length > 4000) return null
  const [intro, ...parts] = value.split('\n\n')

  if (!headers.includes(intro.split('\n')[0]) || !parts.length) return null
  const requests: { title: string; prompt: string }[] = []

  for (const [index, part] of parts.entries()) {
    const [title, ...lines] = part.split('\n')
    const prompts = lines.filter((line) => line.startsWith('"') && line.endsWith('"'))

    if (!title.startsWith(String(index + 1) + '. "') || prompts.length !== 1) return null
    try {
      const prompt: unknown = JSON.parse(prompts[0])

      if (typeof prompt !== 'string' || !prompt.trim()) return null
      requests.push({ title, prompt })
    } catch {
      return null
    }
  }

  return { requests, portuguese: intro.startsWith(headers[0]) }
}
