const BUILTIN_CATEGORIES = [
  'development',
  'content',
  'ecommerce',
  'sales',
  'community',
  'education',
  'operations',
  'business',
  'research',
  'support',
  'personal',
  'general',
] as const

export const CATEGORY_CHOICES = [...BUILTIN_CATEGORIES, 'custom'] as const
export const CATEGORY_NAME_LIMIT = 40

type BuiltinCategory = (typeof BUILTIN_CATEGORIES)[number]
export type ProjectCategory = BuiltinCategory | { name: string }
export type CategoryChoice = (typeof CATEGORY_CHOICES)[number]

function parseCustomCategory(value: unknown): { name: string } | undefined {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1) return
  if (!Object.hasOwn(value, 'name') || !('name' in value) || typeof value.name !== 'string') return
  const name = value.name.trim()

  if (name.length && name.length <= CATEGORY_NAME_LIMIT && /^[^\p{Cc}\p{Zl}\p{Zp}]+$/u.test(name))
    return { name }
}

export function parseCategory(value: unknown): ProjectCategory | undefined {
  return BUILTIN_CATEGORIES.find((key) => key === value) ?? parseCustomCategory(value)
}

export function categoryChoice(category?: ProjectCategory | null): CategoryChoice {
  if (typeof category === 'string') return category

  return category ? 'custom' : 'general'
}
