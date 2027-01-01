export const ISOLATED_DARK_ARG = '--mexerica-dark='
export const NATIVE_THEME_EVENT = 'app:nativeThemeUpdated'

export type IsolatedAppearance = {
  dark: boolean
  subscribe: (onDark: (dark: boolean) => void) => () => void
}
