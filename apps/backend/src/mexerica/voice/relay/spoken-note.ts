import { voiceOriginOf } from './voice-mark'

const SPOKEN = [
  'The person said this message in a live voice call that is still open or just ended; it is their own request, exactly as if they had typed it. Your reply is read aloud to them:',
  'start with the answer in one to three short sentences made for the ear, without tables, links, code or ids, and put any detail after that, for the chat.',
  'If you need something from the person, also ask it in the reply itself, with the choices in words, since they answer by voice. Never ask them to say a password or key aloud: point to the secure card in the app.',
].join(' ')

/** A turn's lead, with how to answer a request said in a live call when one of its inputs was. */
export const withSpokenRequest = (
  lead: string | undefined,
  inputs: readonly { metadata?: unknown }[],
) =>
  inputs.some((input) => voiceOriginOf(input.metadata))
    ? [SPOKEN, lead].filter(Boolean).join('\n\n')
    : lead
