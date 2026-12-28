import { useEffect, useMemo, useState } from 'react'

import { wordsOf } from './phrasing'
import type { Direction } from './phrasing'
import { moveReply } from './revision'

import type { ShotBoard } from './shotBoard'
import type { WorkingCut } from './revision'

export function useCutEdits(project: WorkingCut, sync: (snapshot: WorkingCut) => void) {
  const [levels, adjust] = useState(() => project.levels ?? new Map<string, number>())
  const [boards, setBoards] = useState(() => new Map<string, ShotBoard | undefined>())
  const [timing, setTiming] = useState(() => new Map<string, Direction>())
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
          ...timing.get(c.id),
          ficha: boards.has(c.id) ? boards.get(c.id) : c.ficha,
          valor: values.get(c.id) ?? c.valor,
          texto,
          visual: launch ? texto : c.visual,
        }
      }),
      faixas: project.plan.faixas.map((c) => ({ ...c, ganho: c.ganho * (levels.get(c.id) ?? 1) })),
    }),
    [project, edits, boards, timing, levels, values, formato, evento, marca, replyLocation, launch],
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
    const cues = new Map(timing)

    for (const s of plan.cenas) {
      if (!next.has(s.id) && edits.has(s.id)) {
        cues.delete(s.id)
      } else if (s.ritmo && wordsOf(next.get(s.id) ?? s.texto).length !== s.ritmo.length) {
        cues.set(s.id, { ponte: s.ponte, ritmo: undefined })
      }
    }
    setTiming(cues)
    update(next)
  }

  return {
    levels,
    adjust,
    values,
    setValues,
    timing,
    boards,
    board: (id: string, value: ShotBoard) => {
      const card = Object.values(value).some((v: unknown) => v !== undefined) ? value : undefined

      setBoards(new Map(boards).set(id, card))
    },
    resetScene: (id: string) => {
      const next = new Map(edits)
      const cues = new Map(timing)
      const previous = new Map(values)

      next.delete(id)
      previous.delete(id)
      const shots = new Map(boards)

      shots.delete(id)
      setBoards(shots)
      cues.delete(id)
      setValues(previous)
      setEdits(next)
      setTiming(cues)
    },
    direct: (id: string, value?: Direction) => {
      const next = new Map(timing)

      if (value) next.set(id, value)
      else next.delete(id)
      setTiming(next)
    },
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
