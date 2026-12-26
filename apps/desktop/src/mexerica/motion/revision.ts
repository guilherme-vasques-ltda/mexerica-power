import { fixedTemplate, compactLaunch, copyLimits, launchPlan, locationReply } from './launch.ts'
import { materials, parseProduction } from './production.ts'

import type { LaunchEvent } from './launch.ts'
import type { Production, Project, readProduction } from './production.ts'

export type WorkingCut = Project & { levels?: Map<string, number> }
export type Offer = NonNullable<ReturnType<typeof readProduction>>

export function moveReply(text: string, from: string, to: string) {
  if (!from || !text.includes(from)) return text
  const label = text.replace(from, () => to)

  return text === locationReply(from) ||
    text === `Na ${from}!` ||
    text === `No ${from}!` ||
    label.length > copyLimits.resposta
    ? locationReply(to)
    : label
}

export function reuse(plan: Production, prior?: WorkingCut): WorkingCut {
  const files = new Map<string, Blob>()
  const levels = new Map<string, number>()

  if (prior && prior.plan.estilo === plan.estilo) {
    for (const a of materials(plan)) {
      const prev = prior.plan.ativos.find((p) => p.id === a.id)
      const file = prior.files.get(a.id)

      if (prev?.tipo !== a.tipo) continue
      if (file) files.set(a.id, file)
      const gain = prior.levels?.get(a.id)

      if (gain !== undefined) levels.set(a.id, gain)
    }
  }

  return { plan, files, levels }
}

type Change = {
  id: string
  from: string
  to: string
  suggested: boolean
  title?: string
  apply: (p: Production) => void
}
function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}

const structure = (plan: Production) => ({
  ativos: plan.ativos,
  faixas: plan.faixas,
  timeline: plan.cenas.map(({ inicio, fim, ativos, midia, corte }) => ({
    inicio,
    fim,
    ativos,
    midia,
    corte,
  })),
})

const summary = (s: Production, other: Production) => {
  const { ativos, faixas, timeline } = structure(s)
  const compared = structure(other)

  return [
    `${s.segundos} s`,
    ...ativos
      .filter((a, i) => !same(a, compared.ativos[i]))
      .map((a) =>
        [a.id, a.tipo, a.descricao, a.modelo, a.modo, a.duracao, a.custo?.valor, a.custo?.unidade]
          .filter((v) => v != null && v !== '')
          .join(' '),
      ),
    ...timeline.flatMap((shot, i) =>
      same(shot, compared.timeline[i])
        ? []
        : [
            `${s.cenas[i].id} ${shot.inicio}–${shot.fim} s · ${
              shot.midia ?? shot.ativos.join(', ')
            } +${shot.corte} s`,
          ],
    ),
    ...faixas
      .filter((c, i) => !same(c, compared.faixas[i]))
      .map(
        (c) =>
          `${c.id} ${c.inicio}–${c.inicio + c.duracao} s · ×${c.ganho} · ${[
            c.corte,
            c.ataque,
            c.cauda,
            c.pan,
            c.reverso ? '↶' : '→',
          ].join(' / ')}`,
      ),
  ].join(' · ')
}

// The parser fills defaults for a standalone project. An edit, on the other hand,
// must only touch fields actually present in the Bot's block.
export function reviewChanges(current: WorkingCut, offer: Offer, previous?: Production) {
  const p = current.plan
  const q = offer.plan
  const input = offer.input as Partial<Production> & { textos?: Record<string, string> }
  const launch = p.estilo === 'lancamento'
  const fixed = fixedTemplate(p.estilo)
  const changes: Change[] = []
  const compatible =
    p.estilo === q.estilo &&
    p.cenas.length === q.cenas.length &&
    p.cenas.every((s, i) => q.cenas[i].id === s.id)

  if (!compatible) return null

  let base = previous?.estilo === p.estilo ? previous : undefined

  if (!base && launch) base = launchPlan()

  function add(
    id: string,
    from: string | undefined,
    to: string | undefined,
    old: string | undefined,
    apply: Change['apply'],
    title?: string,
  ) {
    if (same(from, to)) return
    changes.push({
      id,
      from: from ?? '',
      to: to ?? '',
      suggested: !same(to, old),
      apply,
      title,
    })
  }
  if (!launch || Object.hasOwn(input, 'formato'))
    add('formato', p.formato, q.formato, base?.formato, (out) => {
      out.formato = q.formato
    })

  if (launch && p.evento && q.evento) {
    for (const key of Object.keys(input.evento ?? {}) as (keyof LaunchEvent)[]) {
      const next = q.evento[key]

      add(key, p.evento[key], next, base?.evento?.[key], (out) => {
        if (!out.evento) return
        const prior = out.evento.local

        out.evento[key] = next
        if (key === 'local') {
          const reply = out.cenas.find((c) => c.id === 'resposta')

          if (reply) reply.texto = moveReply(reply.texto, prior, next)
        }
      })
    }
  }
  if (!fixed) {
    if (!same(structure(p), structure(q))) {
      changes.push({
        id: 'media',
        from: summary(p, q),
        to: summary(q, p),
        suggested: false,
        apply(out) {
          out.ativos = q.ativos
          out.faixas = q.faixas
          out.segundos = q.segundos
          out.cenas = out.cenas.map((c, i) => {
            const { inicio, fim, ativos, midia, corte } = q.cenas[i]

            return { ...c, inicio, fim, ativos, midia, corte }
          })
        },
      })
    }
    if (q.marca && p.marca) {
      for (const key of ['nome', 'papel', 'tinta', 'destaque', 'fonte'] as const) {
        const next = q.marca[key]

        add('marca:' + key, p.marca[key], next, base?.marca?.[key], (out) => {
          if (out.marca) Object.assign(out.marca, { [key]: next })
        })
      }
    } else if (q.marca) {
      changes.push({
        id: 'marca',
        from: Object.values(p.marca ?? {}).join(' · '),
        to: Object.values(q.marca).join(' · '),
        suggested: !same(q.marca, base?.marca),
        apply(out) {
          out.marca = q.marca
        },
      })
    }
    for (const key of ['objetivo', 'direcao', 'publico', 'acao'] as const) {
      const next = q[key]

      if (next !== undefined && Object.hasOwn(input, key))
        add(key, p[key], next, base?.[key], (out) => {
          out[key] = next
        })
    }
  }
  p.cenas.forEach((shot, i) => {
    const next = q.cenas[i]
    const old = base?.cenas.find((c) => c.id === shot.id)
    const title = `${i + 1}. ${shot.objetivo}`

    if (fixed) {
      if (!Object.hasOwn(input.textos ?? {}, shot.id)) return
      if (
        shot.id === 'resposta' &&
        input.evento?.local &&
        p.evento?.local !== q.evento?.local &&
        q.evento &&
        next.texto === locationReply(q.evento.local)
      )
        return
      add(
        `scene:${shot.id}`,
        shot.texto,
        next.texto,
        old?.texto,
        (out) => {
          out.cenas[i].texto = next.texto
        },
        title,
      )
    } else {
      // Keep omitted copy and separate stale fields from fresh changes within
      // one scene (a revised voice line must not reset a manually edited title).
      const fields = (
        ['objetivo', 'visual', 'texto', 'fala', 'valor', 'prova', 'transicao'] as const
      ).filter((key) => Object.hasOwn(input.cenas?.[i] ?? {}, key) && shot[key] !== next[key])

      for (const suggested of [true, false]) {
        const keys = fields.filter((key) => suggested === (!old || next[key] !== old[key]))

        if (!keys.length) continue
        const desc = (s: typeof shot) => keys.map((key) => s[key] ?? '–').join(' · ')

        changes.push({
          id: `scene:${shot.id}${suggested ? '' : ':previous'}`,
          title,
          from: desc(shot),
          to: desc(next),
          suggested,
          apply(out) {
            for (const key of keys) Object.assign(out.cenas[i], { [key]: next[key] })
          },
        })
      }
    }
  })

  return changes
}

export function applyChanges(current: WorkingCut, selected: Change[]) {
  const out = structuredClone(current.plan)

  for (const item of selected) item.apply(out)
  const plan = fixedTemplate(out.estilo)
    ? { ...parseProduction(compactLaunch(out)), faixas: out.faixas }
    : parseProduction(out)

  return reuse(plan, current)
}
