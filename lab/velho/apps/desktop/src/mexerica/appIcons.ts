// The app icons people pick in Settings > Appearance, the same set the earlier
// Mexerica app offered. Each id is the file name, without .png, of a 256 px image
// in brand/assets/logo/05-icone-app/opcoes/. `padrao` is the icon the app ships with.
export const APP_ICON_DEFAULT = 'padrao'

export const APP_ICONS = [
  'padrao',
  'icone-01-laranja-close',
  'icone-02-laranja-inteiro',
  'icone-03-laranja-degrade-feliz',
  'icone-04-verde-close',
  'icone-05-verde-piscando',
  'icone-06-creme-inteiro',
  'icone-07-branco-piscando',
  'icone-08-branco-close',
  'icone-09-escuro-inteiro',
  'icone-10-creme-close-feliz',
  'icone-11-gomo-laranja',
  'icone-12-gomo-creme',
  'icone-13-lima-close',
  'icone-14-limao-inteiro',
  'icone-15-toranja-close',
  'icone-16-designer',
  'icone-17-pesquisa',
  'icone-18-financeiro',
  'icone-19-berga',
] as const

export type AppIconId = (typeof APP_ICONS)[number]

export function isAppIcon(icon: unknown): icon is AppIconId {
  return typeof icon === 'string' && (APP_ICONS as readonly string[]).includes(icon)
}
