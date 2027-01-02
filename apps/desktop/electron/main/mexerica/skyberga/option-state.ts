// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether an option of a window is chosen. Follows `selected_state` of Cua Driver (MIT License,
// Copyright (c) 2025 Cua AI, Inc.).
const OPTION = /^AX(?:CheckBox|RadioButton|Switch|Toggle)$/u

/** Its value wins: a page says that an option is not "selected" while it is on. */
export function isOn(role: string, raw: Record<string, unknown>): boolean | undefined {
  if (!OPTION.test(role)) return
  if (typeof raw.checked === 'boolean') return raw.checked
  const value = typeof raw.value === 'string' ? raw.value.trim().toLowerCase() : ''

  if (['1', 'true', 'on', 'checked'].includes(value)) return true
  if (['0', 'false', 'off', 'unchecked'].includes(value)) return false

  return typeof raw.selected === 'boolean' ? raw.selected : undefined
}
