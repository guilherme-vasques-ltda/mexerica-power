import { bool } from './env'

/**
 * Emergency switch (MEP-825): a Bot keeps dated numbers for its owner on the owner's computer.
 * False takes the tool away; what is already kept stays on the computer, seen and deleted there.
 */
export const mexericaBotDataEnabled = () => bool('MEXERICA_BOT_DATA', true)
