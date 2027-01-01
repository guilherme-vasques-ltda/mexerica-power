// Copyright Guilherme Vasques Ltda. See NOTICE.
export const SCENARIOS = {
  'approval-waiting': 'Aprovação · Aguardando resposta',
  'approval-error': 'Aprovação · Falha ao responder',
  'approval-expired': 'Aprovação · Prazo vencido',
  'queue-waiting': 'Fila · Aguardando a rodada anterior',
  'queue-offline': 'Fila · Computador sem conexão',
  'queue-error': 'Fila · Falha no envio',
  'queue-expired': 'Fila · Prazo vencido',
} as const

export type Scenario = keyof typeof SCENARIOS

export type GalleryAddress = {
  scenario: Scenario
  theme: 'light' | 'dark'
  width: 360 | 720
}

function isScenario(value: string | null): value is Scenario {
  return value !== null && Object.hasOwn(SCENARIOS, value)
}

export function parseAddress(search: string): GalleryAddress {
  const params = new URLSearchParams(search)
  const scenario = params.get('scenario')

  return {
    scenario: isScenario(scenario) ? scenario : 'approval-expired',
    theme: params.get('theme') === 'light' ? 'light' : 'dark',
    width: params.get('width') === '720' ? 720 : 360,
  }
}

export function galleryUrl({ scenario, theme, width }: GalleryAddress): string {
  const params = new URLSearchParams({ scenario, theme, width: String(width) })

  return `/?${params.toString()}`
}
