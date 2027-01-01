export const ISOLATED_DARK_ARG = '--mexerica-dark='
export type IsolatedAppearance = {
  dark: boolean
  subscribe: (onDark: (dark: boolean) => void) => () => void
}
