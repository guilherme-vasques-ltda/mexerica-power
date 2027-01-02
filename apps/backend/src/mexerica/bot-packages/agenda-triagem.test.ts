import { describe, expect, test } from 'bun:test'

import { conferirAgenda } from './agenda'
import { installPackage } from './install'
import { fakePackageDeps, OWNER, packageArchive } from './test-support'
import { botPackageToolModule } from './tools'
import { conferirTriagem } from './triagem'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const local = (time: string) => `2026-10-01T${time}:00-03:00`
const utc = (time: string) => `2026-10-01T${time}:00.000Z`
const window = { inicio: local('09:00'), fim: local('13:00'), duracaoMin: 30 }
const meeting = { inicio: local('10:00'), fim: local('11:00'), estado: 'confirmado' }
const offer = { inicio: utc('13:15'), fim: utc('13:45'), estado: 'pendente' }
const newsletter = {
  tipo: 'newsletter',
  pendencia: 'nenhuma',
  repetitiva: true,
  protegida: false,
}

describe('conferir_agenda', () => {
  test('clips to the window, compares instants, respects margins and nested tentative events', () => {
    const eventos = [
      offer,
      { ...meeting, antesMin: 15, depoisMin: 10 },
      { ...meeting, inicio: local('11:00'), fim: local('11:30') },
      { ...meeting, inicio: local('12:00'), fim: local('14:00') },
      { ...meeting, estado: 'cancelado' },
      { ...meeting, estado: 'livre' },
      { ...meeting, inicio: local('07:30'), fim: local('08:00') },
    ]

    expect(conferirAgenda({ ...window, eventos }).structuredContent).toEqual({
      conflitos: [
        { eventos: [2, 1], pendente: true },
        { eventos: [2, 3], pendente: false },
      ],
      totalConflitos: 2,
      livres: [
        { inicio: utc('12:00'), fim: utc('12:45') },
        { inicio: utc('14:30'), fim: utc('15:00') },
      ],
    })
  })

  test('a shared endpoint is free of conflicts and a short gap is not offered', () => {
    const eventos = [
      { ...meeting, inicio: local('08:00'), fim: local('10:00') },
      meeting,
      { ...meeting, inicio: local('11:29'), fim: local('14:00') },
    ]

    expect(conferirAgenda({ ...window, eventos }).structuredContent).toEqual({
      conflitos: [],
      totalConflitos: 0,
      livres: [],
    })
  })

  test('handles a clock change and bounds highly overlapping responses', () => {
    const spring = {
      inicio: '2026-03-08T01:30:00-05:00',
      fim: '2026-03-08T03:30:00-04:00',
      eventos: [],
    }

    expect(conferirAgenda({ ...spring, duracaoMin: 61 }).structuredContent).toMatchObject({
      livres: [],
    })
    const busy = conferirAgenda({ ...window, eventos: Array.from({ length: 100 }, () => meeting) })

    expect(busy.structuredContent).toMatchObject({ totalConflitos: 4950 })
    expect((busy.structuredContent as { conflitos: unknown[] }).conflitos).toHaveLength(100)
  })
})

test('conferir_triagem keeps pending, sensitive and ambiguous threads out of cleanup', () => {
  const conversas = [
    { ...newsletter, tipo: 'pessoal', pendencia: 'hoje' },
    newsletter,
    { ...newsletter, tipo: 'promocao', repetitiva: false },
    { ...newsletter, tipo: 'recibo' },
    { ...newsletter, tipo: 'cobranca' },
    { ...newsletter, tipo: 'seguranca' },
    { ...newsletter, tipo: 'incerto' },
    { ...newsletter, tipo: 'convite', pendencia: 'resolvida' },
    { ...newsletter, pendencia: 'minha' },
    { ...newsletter, pendencia: 'terceiro' },
    { ...newsletter, pendencia: 'incerta' },
    { ...newsletter, protegida: true },
    { ...newsletter, tipo: 'notificacao' },
  ]

  expect(conferirTriagem({ conversas }).structuredContent).toEqual({
    responderHoje: [1],
    acompanhar: [5, 6, 7, 9, 10, 11, 12],
    lerDepois: [3, 4, 8],
    previaLimpeza: [2, 13],
  })
})

test('malformed or identifying input is refused without echoing it', () => {
  for (const result of [
    conferirAgenda({ ...window, eventos: [{ ...meeting, titulo: 'private' }] }),
    conferirAgenda({ ...window, eventos: [{ ...meeting, antesMin: -1 }] }),
    conferirAgenda({ ...window, eventos: [{ ...meeting, inicio: meeting.fim }] }),
    conferirAgenda({ ...window, eventos: [], fim: '2026-10-01T12:00:00' }),
    conferirAgenda({ ...window, eventos: [], fim: local('08:00') }),
    conferirTriagem({ conversas: [{ ...newsletter, de: 'private' }] }),
    conferirTriagem({ conversas: [{ ...newsletter, protegida: undefined }] }),
    conferirTriagem({ conversas: [{ ...newsletter, tipo: 'private' }] }),
  ]) {
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).not.toContain('private')
  }
})

for (const [packageId, name, args] of [
  ['agenda', 'conferir_agenda', { ...window, eventos: [meeting] }],
  ['triagem-email', 'conferir_triagem', { conversas: [newsletter] }],
] as const) {
  test(`${name} belongs only to its package and needs no connection`, async () => {
    const deps = fakePackageDeps()
    const archive = packageArchive()
    const source = { application: 'mexerica-package' as const, packageId, version: '1.0.0' }

    await installPackage(OWNER, { ...archive, manifest: { ...archive.manifest, source } }, deps)
    const ctx = {
      sessionId: OWNER.botId,
      teamId: OWNER.teamId,
      userId: OWNER.ownerId,
    } as PreviewToolContext
    const module = await botPackageToolModule(ctx, deps)

    expect(module.definitions).toMatchObject([
      { name: 'read_bot_package' },
      { name },
      { name: 'preparar_leitura_spark' },
    ])
    const result = await module.handlers(ctx)[name]?.(args)

    expect(result?.structuredContent).toBeDefined()
    const other = await botPackageToolModule({ ...ctx, teamId: 'unrelated' }, deps)

    expect(other.handlers(ctx)).not.toHaveProperty(name)
    expect(deps.reads()).toBe(0)
  })
}
