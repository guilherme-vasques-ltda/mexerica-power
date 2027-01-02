import { MEXERIQUINHA_ROLES } from './mexeriquinhas.ts'

import type { MexeriquinhaRole } from './mexeriquinhas.ts'

/** Lower case without accents, so "Finanças" and "financas" meet. */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

/** Roles matching `query` by name, role text, category text or alias; all of them for ''. */
export function searchRoles(
  query: string,
  text: { role: Record<string, string>; category: Record<string, string> },
): readonly MexeriquinhaRole[] {
  const wanted = fold(query)

  if (!wanted) return MEXERIQUINHA_ROLES

  return MEXERIQUINHA_ROLES.filter((role) =>
    [
      role.name,
      text.role[role.id] ?? role.en,
      text.category[role.category] ?? '',
      ...(role.aliases ?? []),
    ].some((field) => fold(field).includes(wanted)),
  )
}
