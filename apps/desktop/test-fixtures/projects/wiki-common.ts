const params = new URLSearchParams(location.search)

export const estado = params.get('estado') ?? 'cheio'
export const view = params.get('view')
export const pageParam = params.get('page')
export const P = '11111111-1111-4111-8111-111111111111'
export const TEAM = 'demo'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.toggle('light', !params.has('dark'))
if (params.has('classico')) document.documentElement.setAttribute('data-mexerica-style', 'classic')

const now = new Date()

export const at = (daysAgo: number, hour: number, minute = 0) => {
  const date = new Date(now)

  date.setDate(date.getDate() - daysAgo)
  date.setHours(hour, minute, 0, 0)

  return date.toISOString()
}
export const writtenAt = at(11, 12)
export const updatedAt = at(0, 15, 20)
