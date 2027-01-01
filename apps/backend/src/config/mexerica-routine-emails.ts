import { bool } from './env'

/** The email that tells the owner a private routine is done. False stops it and leaves sign-in codes alone. */
export const mexericaRoutineEmailsEnabled = () => bool('MEXERICA_ROUTINE_EMAILS', true)
