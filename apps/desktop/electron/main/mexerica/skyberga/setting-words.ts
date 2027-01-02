// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// "Dark mode", "hide the Dock", "volume to 30": whole sentences only, in Portuguese and English.
import { readMacSetting } from './mac-settings.ts'

import type { MacSetting, MacSettingStep } from './mac-settings.ts'

const words = (setting: MacSetting, value: string, phrases: string) =>
  phrases.split('|').map((phrase) => [phrase.trim(), [setting, value]] as const)

const PHRASES = new Map([
  ...words(
    'dark_mode',
    'on',
    'modo escuro|ativa o modo escuro|ativar o modo escuro|liga o modo escuro|ligar o modo escuro|' +
      'muda para o modo escuro|mudar para o modo escuro|coloca no modo escuro|tema escuro|' +
      'desliga o modo claro|dark mode|turn on dark mode|switch to dark mode|enable dark mode|' +
      'turn dark mode on',
  ),
  ...words(
    'dark_mode',
    'off',
    'modo claro|ativa o modo claro|ativar o modo claro|liga o modo claro|ligar o modo claro|' +
      'muda para o modo claro|mudar para o modo claro|coloca no modo claro|tema claro|' +
      'desliga o modo escuro|desligar o modo escuro|desativa o modo escuro|light mode|' +
      'turn on light mode|switch to light mode|turn off dark mode|disable dark mode|' +
      'turn dark mode off',
  ),
  ...words(
    'dock_hidden',
    'on',
    'esconde o dock|esconder o dock|oculta o dock|ocultar o dock|hide the dock|hide dock',
  ),
  ...words(
    'dock_hidden',
    'off',
    'mostra o dock|mostrar o dock|volta o dock|show the dock|show dock|unhide the dock',
  ),
])

const ASKS = /^(?:coloca|colocar|bota|poe|deixa|deixar|muda|mudar|set|put|turn) /u
const LEVEL =
  /^(?:(?:o|the) )?(?:volume|som|sound) (?:em|no|para|pra|a|to|at) (\d{1,3})(?: ?%| por cento| percent)?$/u

/** `folded`: in lower case, with no accents. */
export function parseSetting(folded: string): MacSettingStep | null {
  const [setting, value] = PHRASES.get(folded) ?? [
    'volume',
    LEVEL.exec(folded.replace(ASKS, ''))?.[1],
  ]

  return readMacSetting({ action: 'mac_setting', setting, value })
}
