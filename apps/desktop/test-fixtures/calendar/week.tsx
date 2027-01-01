// Made-up tasks for `?week`: long titles, clashing times and all-day items on every day.
const sunday = new Date()

sunday.setDate(sunday.getDate() - sunday.getDay())
const at = (day: number, hour: number, minute = 0) =>
  new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + day, hour, minute)
const titles = [
  'Revisar proposta da Loja Central',
  'Ligar para a transportadora',
  'Conferir notas do fornecedor',
  'Preparar reunião de planejamento',
  'Atualizar o catálogo de inverno',
  'Responder pedidos atrasados',
  'Fechar o caixa da semana',
]
const task = (id: string, title: string, date?: Date) => ({
  id,
  title,
  due: date
    ? { date: `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
    : null,
  completedAt: null,
  archivedAt: null,
})
const pad = (value: number) => String(value).padStart(2, '0')

export const weekTasks = {
  apiUrlSync: () => 'https://example.test',
  mexericaPersonalTasks: async (_scope: unknown, operation: { kind: string }) => ({
    ok: true,
    value:
      operation.kind === 'capability'
        ? { personalTasks: true, version: 1, features: ['blocks'] }
        : {
            items: [
              ...titles.map((title, index) => task(`t${String(index)}`, title)),
              task('a1', 'Enviar relatório mensal', at(1, 0)),
              task('a2', 'Renovar o seguro da loja', at(3, 0)),
              task('a3', 'Entregar documentos', at(6, 0)),
            ],
            blocks: titles.flatMap((_, day) =>
              [
                [day, 9, 0],
                [(day + 1) % 7, 9, 0],
                [(day + 3) % 7, 11, 30],
              ].map(([index, hour, minute], slot) => ({
                id: `b${String(day)}-${String(slot)}`,
                taskId: `t${String(index)}`,
                instant: at(day, hour, minute).toISOString(),
                minutes: 30,
              })),
            ),
          },
  }),
}
