import { useEffect, useMemo, useState } from 'react'

import { moveReply } from './revision'

import type { WorkingCut } from './revision'

export function useCutEdits(project: WorkingCut, sync: (snapshot: WorkingCut) => void) {
  const [levels, adjust] = useState(() => project.levels ?? new Map<string, number>())
  const [values, setValues] = useState(() => new Map<string, number>())
  const [edits, update] = useState(() => new Map<string, string>())
  const [formato, orient] = useState(project.plan.formato)
  const [evento, setEvent] = useState(project.plan.evento)
  const [replyLocation, link] = useState(project.plan.evento?.local)
  const [marca, setBrand] = useState(project.plan.marca)
  const launch = project.plan.estilo === 'lancamento'
  const plan = useMemo(
    () => ({
      ...project.plan,
      formato,
      evento,
      marca,
      cenas: project.plan.cenas.map((c) => {
        const text = edits.get(c.id) ?? c.texto
        const origin = edits.has(c.id) ? replyLocation : project.plan.evento?.local
        const texto =
          c.id === 'resposta' && evento && origin && evento.local !== origin
            ? moveReply(text, origin, evento.local)
            : text

        return {
          ...c,
          valor: values.get(c.id) ?? c.valor,
          texto,
          visual: launch ? texto : c.visual,
        }
      }),
      faixas: project.plan.faixas.map((c) => ({ ...c, ganho: c.ganho * (levels.get(c.id) ?? 1) })),
    }),
    [project, edits, levels, values, formato, evento, marca, replyLocation, launch],
  )
  const invalid =
    launch &&
    (Object.values(evento ?? {}).some((v) => !v.trim()) || plan.cenas.some((s) => !s.texto.trim()))

  useEffect(() => {
    if (!invalid)
      sync({ files: project.files, levels, plan: { ...plan, faixas: project.plan.faixas } })
  }, [sync, project, levels, plan, invalid])

  function setEdits(next: Map<string, string>) {
    if (next.get('resposta') !== edits.get('resposta')) link(evento?.local)
    update(next)
  }

  return {
    levels,
    adjust,
    values,
    setValues,
    edits,
    setEdits,
    formato,
    orient,
    evento,
    setEvent,
    marca,
    setBrand,
    plan,
    invalid,
    launch,
  }
}
