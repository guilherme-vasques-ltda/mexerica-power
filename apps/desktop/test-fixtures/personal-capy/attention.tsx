// Who has to act: ?state=needs (the Captains and two tasks), resolved (one answered), crew.
const asked = (text?: string) => ({ kind: 'conversation', ...(text && { text }) })

export function waitingOn(state: string, id: string) {
  if (!['needs', 'resolved', 'crew'].includes(state)) return {}
  if (id === 'jam_fiction_1')
    return state === 'crew'
      ? { needsYou: false }
      : { needsYou: true, ask: asked('Posso publicar o catálogo de verão hoje?') }
  if (id !== 'jam_fiction_3') return { needsYou: false }

  return {
    needsYou: false,
    crewNeedsYou: state === 'needs' ? 2 : state === 'resolved' ? 1 : 0,
  }
}

export function crewOf(state: string) {
  const needs = (on: boolean, text?: string) =>
    ['needs', 'resolved', 'crew'].includes(state) && {
      needsYou: on,
      ...(on && { ask: asked(text) }),
    }

  return [
    {
      id: 'front1',
      title: 'Catálogo de verão',
      status: 'working',
      ...needs(state === 'needs', 'Qual foto vai na capa: a da feira ou a da horta?'),
    },
    {
      id: 'front2',
      title: 'Separação de pedidos',
      status: 'waiting',
      ...needs(state === 'needs' || state === 'resolved'),
    },
  ]
}
