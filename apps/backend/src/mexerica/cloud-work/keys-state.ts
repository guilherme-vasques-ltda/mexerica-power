import type { CloudMachine } from '../box-drivers/machines'

/** Waiting for its person to answer about the keys, when nothing needs the computer on. */
export const waitsForKeys = ({ keys }: Pick<CloudMachine, 'keys'>) => keys?.state === 'asked'
