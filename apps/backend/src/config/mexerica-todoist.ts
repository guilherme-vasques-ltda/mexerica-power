import { optional } from './env'

/** Native Todoist (MEP-1975): on unless `MEXERICA_TODOIST` is 0, false, no or off. Read each time. */
export function mexericaTodoistConfig() {
  return {
    get draftAccess() {
      return !/^(?:0|false|no|off)$/iu.test(optional('MEXERICA_TODOIST_DRAFT_ACCESS') ?? '')
    },
    get enabled() {
      return !/^(?:0|false|no|off)$/iu.test(optional('MEXERICA_TODOIST') ?? '')
    },
  }
}
