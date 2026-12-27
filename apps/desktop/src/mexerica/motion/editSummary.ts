import type { Production } from './productionTypes.ts'

export function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}

export const structure = (plan: Production) => ({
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

export const summary = (s: Production, other: Production) => {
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
