/**
 * The platform catalog: `?catalog=list|suspended|empty|error|slow`; absent means a server without it.
 * E-mail is in `list` and `suspended`: `?mail=off|error` changes its state, `?mail=none|reconnect` its accounts.
 */
export function catalogApi(mode: string | null) {
  const base = { version: '1.0.0', origin: 'builtin' as const, kind: ['connector'] }
  const mail = {
    ...base,
    id: 'mexerica.gmail',
    name: 'Gmail',
    description: 'Gives a bot access to the Gmail accounts its owner allows.',
  }
  const agenda = {
    ...base,
    id: 'acme.agenda',
    name: 'Agenda da equipe',
    description: 'Mostra os compromissos da equipe no chat.',
    origin: 'remote' as const,
  }

  const own = new URLSearchParams(location.search).get('mail')
  const email = {
    ...base,
    id: 'mexerica.mail',
    name: 'E-mail',
    description: '',
    kind: ['page'],
    state: own === 'off' ? 'unavailable' : own === 'error' ? 'error' : 'available',
  }

  return async (_team: string) => {
    if (!mode) return { available: false }
    if (mode === 'error') throw new Error('offline')
    if (mode === 'slow') await new Promise((done) => setTimeout(done, 60_000))
    const plugins =
      mode === 'empty'
        ? []
        : mode === 'suspended'
          ? [email, { ...mail, state: 'unavailable' }, { ...agenda, state: 'error' }]
          : [email, { ...mail, state: 'available' }, { ...agenda, state: 'available' }]

    return { available: true, plugins }
  }
}

export const mailAccountsApi = () => async () => ({
  accounts:
    new URLSearchParams(location.search).get('mail') === 'none'
      ? []
      : [
          {
            id: 'ana',
            provider: 'imap',
            address: 'ana@example.com',
            status:
              new URLSearchParams(location.search).get('mail') === 'reconnect'
                ? 'reconnect'
                : 'connected',
          },
        ],
})
