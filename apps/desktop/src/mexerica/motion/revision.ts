import { same, structure, summary } from './editSummary.ts'
import { wordsOf } from './phrasing.ts'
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

    if (next.ficha) {
      const incoming = next.ficha

      for (const key of Object.keys(incoming) as (keyof typeof incoming)[]) {
        const label = (s: typeof shot) => JSON.stringify(s.ficha?.[key])

        add(
          'board:' + shot.id + ':' + key,
          label(shot),
          label(next),
          old && label(old),
          (out) => {
            out.cenas[i].ficha = { ...out.cenas[i].ficha, [key]: incoming[key] }
          },
          title,
        )
      }
    }
    const hasText = fixed
      ? Object.hasOwn(input.textos ?? {}, shot.id)
      : Object.hasOwn(input.cenas?.[i] ?? {}, 'texto')
    const text = hasText ? next.texto : shot.texto
    const ritmo =
      next.ritmo ?? (shot.ritmo?.length === wordsOf(text).length ? shot.ritmo : undefined)
    const updated = { ...next, texto: text, ritmo, ponte: next.ponte ?? shot.ponte }

    if (fixed) {
      if (!hasText && !next.ritmo && !next.ponte) return
      if (
        shot.id === 'resposta' &&
        input.evento?.local &&
        p.evento?.local !== q.evento?.local &&
        q.evento &&
        next.texto === locationReply(q.evento.local)
      )
        return
      const label = (s: typeof shot) =>
        [s.texto, s.ritmo?.map((n) => `${Number(n.toFixed(3))} s`).join(' '), s.ponte]
          .filter(Boolean)
          .join(' · ')

      add(
        `scene:${shot.id}`,
        label(shot),
        label(updated),
        old && label(old),
        (out) => {
          Object.assign(out.cenas[i], { texto: text, ritmo, ponte: updated.ponte })
        },
        title,
      )
    } else {
      // Keep omitted copy and separate stale fields from fresh changes within
      // one scene (a revised voice line must not reset a manually edited title).
      const fields = (
        [
          'objetivo',
          'visual',
          'texto',
          'fala',
          'valor',
          'prova',
          'transicao',
          'ritmo',
          'ponte',
        ] as const
      ).filter(
        (key) =>
          (Object.hasOwn(input.cenas?.[i] ?? {}, key) || key === 'ritmo') &&
          !same(shot[key], updated[key]),
      )

      for (const suggested of [true, false]) {
        const keys = fields.filter((key) => {
          const check = key === 'ritmo' && fields.includes('texto') ? 'texto' : key

          return suggested === (!old || !same(updated[check], old[check]))
        })

        if (!keys.length) continue
        const desc = (s: typeof shot) => keys.map((key) => s[key] ?? '–').join(' · ')

        changes.push({
          id: `scene:${shot.id}${suggested ? '' : ':previous'}`,
          title,
          from: desc(shot),
          to: desc(updated),
          suggested,
          apply(out) {
            for (const key of keys) Object.assign(out.cenas[i], { [key]: updated[key] })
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
