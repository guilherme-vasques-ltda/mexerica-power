import { t } from '../../i18n/index.ts'

export { approvalMarks } from './approval-marks.ts'

const REASONS = {
  override: () => t('Asks the Bot to ignore its instructions or to hide something from you'),
  fake_role: () => t('Tries to give the Bot another role'),
  secret_request: () => t("Asks for passwords, keys or the Bot's private instructions"),
  fake_markup: () => t('Imitates internal messages of the app'),
  hidden_text: () => t('Has text that people cannot see'),
  model_check: () => t('An AI you turned on read it as an order'),
}

/** Why a text from outside looks like it carries an order for the Bot; the server decides. */
export type OutsideSignal = keyof typeof REASONS

const ORDER = Object.keys(REASONS) as OutsideSignal[]

export function outsideSignalReason(signal: OutsideSignal): string {
  return REASONS[signal]()
}

/** The field of a tool result: absent when empty, malformed or only holding unknown reasons. */
export function outsideSignalsField(value: unknown): { outsideSignals?: OutsideSignal[] } {
  if (!Array.isArray(value)) return {}
  const outsideSignals = ORDER.filter((signal) => value.includes(signal))

  return outsideSignals.length > 0 ? { outsideSignals } : {}
}
