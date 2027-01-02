import { bool } from './env'

/** An approval its computer never got stays open after a crash, and its yes lets that same call run once (MEP-3160). */
const mexericaKeptYesEnabled = () => bool('MEXERICA_KEPT_APPROVALS', true)

/** An answer cut by a crash before its agent began any tool is asked for again by itself, once (MEP-3161). */
const mexericaAnswerAgainEnabled = () => bool('MEXERICA_ANSWER_AGAIN', true)

export const mexericaCrashRecovery = () => ({
  mexericaKeptApprovals: mexericaKeptYesEnabled(),
  mexericaAnswerAgain: mexericaAnswerAgainEnabled(),
})
