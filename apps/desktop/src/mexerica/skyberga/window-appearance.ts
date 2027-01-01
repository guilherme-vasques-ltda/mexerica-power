import type { IsolatedAppearance } from '../../../shared/mexerica/isolated-appearance.ts'

export function skybergaAppearance(): IsolatedAppearance | undefined {
  if (typeof window === 'undefined') return undefined

  return (window as Window & { mexericaSkybergaAppearance?: IsolatedAppearance })
    .mexericaSkybergaAppearance
}
