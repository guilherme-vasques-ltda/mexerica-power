// A skill's test in the preview: ?trial=new|running|stopped|marking|finished.
const params = new URLSearchParams(location.search)
const state = params.get('trial')
const prompts = [
  'Resuma a reunião de segunda em 5 linhas',
  'Liste quem ficou de fazer o quê',
  'Escreva o e-mail para quem faltou',
]
const helped =
  'Decidimos abrir aos domingos.\n\nQuem faz o quê:\n• Ana: falar com a equipe até quinta\n• Beto: trocar a placa até sexta'
const alone =
  'A reunião foi sobre o horário da padaria. Todos gostaram da ideia de abrir aos domingos.'
const finished = state === 'finished'
const item = {
  id: 'trial',
  ai: 'Claude Code',
  status: state ?? 'new',
  ...(state === 'stopped' && { failure: 'offline' }),
  done: state === 'running' || state === 'stopped' ? 3 : 6,
  total: 6,
  cases: prompts.map((prompt, index) => ({
    prompt,
    answers: { a: index === 1 ? alone : helped, b: index === 1 ? helped : alone },
    right: finished ? { a: index !== 1 || false, b: index < 2 } : {},
    ...(finished && { withSide: index === 1 ? 'b' : 'a' }),
  })) as { prompt: string; right: Record<string, boolean>; withSide?: string }[],
  ...(finished && {
    score: { with: 3, without: 1 },
    spent:
      params.get('spent') === 'none'
        ? []
        : [
            { id: '5h', label: '5-hour', from: 12, to: 14 },
            { id: 'week', label: 'Weekly', from: 31, to: 31.3 },
          ],
  }),
  createdAt: new Date().toISOString(),
}

export const trying = {
  mexericaSkillTrialOffered: () => state !== null,
  mexericaSkillTrialOffer: () => ({
    ais:
      params.get('ais') === 'none'
        ? []
        : [
            { runtimeId: 'claude', label: 'Claude Code', provider: 'claude-code' },
            { runtimeId: 'pi', label: 'Pi', provider: 'pi' },
          ],
    otherFiles: 3,
    changed: false,
    ...(state !== 'new' && { item }),
  }),
  mexericaSkillTrial: () => item,
  mexericaSkillTrialMark: (_t: unknown, _s: unknown, mark: unknown) => {
    const { index, side, right } = mark as { index: number; side: string; right: boolean }

    item.cases[index]!.right = { ...item.cases[index]!.right, [side]: right }

    return { ...item }
  },
}
