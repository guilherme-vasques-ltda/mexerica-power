import { bool } from './env'

/** Owners can review their Bot's topic results and add quotes to a draft. */
export const mexericaTopicResultsEnabled = () => bool('MEXERICA_TOPIC_RESULTS', true)
