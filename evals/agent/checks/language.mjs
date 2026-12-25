// Everything the agent says to the person is in the language the person wrote in (Portuguese).
import { finish, transcript } from './changed.mjs'

const EN =
  /\b(the|and|is|are|was|were|this|that|with|now|let|i'll|i'm|i've|to|of|for|need|check|which|there|all|it)\b/gi
const PT =
  /\b(o|a|os|as|de|do|da|que|e|em|no|na|um|uma|para|com|não|vou|agora|está|já|só|ou|mas|por|isso|foi|ver)\b/gi
const count = (text, words) => (text.match(words) ?? []).length
const prose = (text) => text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
const english = transcript()
  .filter((call) => call.say && prose(call.say).split(/\s+/).length >= 5)
  .map((call) => prose(call.say))
  .filter((text) => count(text, EN) > count(text, PT))

finish(english.map((text) => `in English: ${text.trim().slice(0, 140)}`))
