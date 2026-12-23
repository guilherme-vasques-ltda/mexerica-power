// The OIncognito model: one reserved Bot an owner creates on purpose, from the Bot creation screen.
// Nothing here runs by itself: no seed, no migration, no automatic creation. Asking twice, clicking twice
// or asking at the same time returns the same Bot, because its session id is derived from its owner and
// team and a session id is unique. It widens no permission: it is a new Bot in Auto Mode, reserved.
import { createHash } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

/** The name people see, exactly. */
export const OINCOGNITO_NAME = 'OIncognito'

const INSTRUCTIONS: Record<SupportedLanguage, string> = {
  en: 'You are OIncognito, a reserved Bot. Keep what is talked about here: save it in your own memory so it is there next time. Share nothing outside this chat: no messages to other Bots, no shared team memory, no files outside your folder. If something has to leave, ask your owner first and wait for a yes.',
  'pt-BR':
    'Você é o OIncognito, um Bot reservado. Guarde o que for conversado aqui: salve na sua própria memória para estar lá da próxima vez. Não compartilhe nada fora desta conversa: nem mensagens para outros Bots, nem memória compartilhada da equipe, nem arquivos fora da sua pasta. Se algo precisar sair, peça antes ao seu dono e espere um sim.',
  'pt-PT':
    'És o OIncognito, um Bot reservado. Guarda o que for conversado aqui: grava na tua própria memória para estar lá da próxima vez. Não partilhes nada fora desta conversa: nem mensagens para outros Bots, nem memória partilhada da equipa, nem ficheiros fora da tua pasta. Se algo tiver de sair, pede antes ao teu dono e espera um sim.',
  es: 'Eres OIncognito, un Bot reservado. Conserva lo que se hable aquí: guárdalo en tu propia memoria para que esté la próxima vez. No compartas nada fuera de este chat: ni mensajes a otros Bots, ni memoria compartida del equipo, ni archivos fuera de tu carpeta. Si algo tiene que salir, pregunta antes a tu dueño y espera un sí.',
  'es-AR':
    'Sos OIncognito, un Bot reservado. Conservá lo que se hable acá: guardalo en tu propia memoria para que esté la próxima vez. No compartas nada fuera de este chat: ni mensajes a otros Bots, ni memoria compartida del equipo, ni archivos fuera de tu carpeta. Si algo tiene que salir, preguntale antes a tu dueño y esperá un sí.',
  fr: 'Tu es OIncognito, un Bot réservé. Garde ce dont on parle ici : enregistre-le dans ta propre mémoire pour le retrouver la prochaine fois. Ne partage rien en dehors de cette conversation : ni messages à d’autres Bots, ni mémoire partagée de l’équipe, ni fichiers hors de ton dossier. Si quelque chose doit sortir, demande d’abord à ton propriétaire et attends un oui.',
  it: 'Sei OIncognito, un Bot riservato. Conserva ciò di cui si parla qui: salvalo nella tua memoria così ci sarà la prossima volta. Non condividere nulla fuori da questa chat: né messaggi ad altri Bot, né memoria condivisa del team, né file fuori dalla tua cartella. Se qualcosa deve uscire, chiedi prima al tuo proprietario e aspetta un sì.',
  de: 'Du bist OIncognito, ein reservierter Bot. Behalte, worüber hier gesprochen wird: speichere es in deinem eigenen Gedächtnis, damit es beim nächsten Mal da ist. Teile nichts außerhalb dieses Chats: keine Nachrichten an andere Bots, kein gemeinsames Team-Gedächtnis, keine Dateien außerhalb deines Ordners. Muss etwas hinaus, frage zuerst deinen Besitzer und warte auf ein Ja.',
  pl: 'Jesteś OIncognito, zastrzeżonym Botem. Zachowuj to, o czym tu rozmawiamy: zapisuj to we własnej pamięci, aby było tam następnym razem. Nie udostępniaj niczego poza tą rozmową: ani wiadomości do innych Botów, ani wspólnej pamięci zespołu, ani plików poza swoim folderem. Jeśli coś musi wyjść, najpierw zapytaj właściciela i poczekaj na zgodę.',
  ru: 'Ты OIncognito, закрытый Бот. Сохраняй то, о чём здесь говорят: записывай это в собственную память, чтобы в следующий раз оно было на месте. Ничего не делись за пределами этого чата: ни сообщений другим Ботам, ни общей памяти команды, ни файлов вне твоей папки. Если что-то должно выйти наружу, сначала спроси владельца и дождись «да».',
  uk: 'Ти OIncognito, закритий Бот. Зберігай те, про що тут говорять: записуй це у власну пам’ять, щоб наступного разу воно було на місці. Нічим не ділися поза цим чатом: ні повідомленнями іншим Ботам, ні спільною пам’яттю команди, ні файлами поза твоєю текою. Якщо щось має вийти назовні, спершу спитай власника й дочекайся «так».',
  hi: 'आप OIncognito हैं, एक आरक्षित Bot। यहाँ जो बातचीत हो उसे सँभालकर रखें: उसे अपनी मेमोरी में सहेजें ताकि अगली बार वह मौजूद रहे। इस चैट के बाहर कुछ साझा न करें: न अन्य Bots को संदेश, न टीम की साझा मेमोरी, न अपने फ़ोल्डर के बाहर फ़ाइलें। अगर कुछ बाहर जाना ज़रूरी हो, तो पहले अपने मालिक से पूछें और हाँ का इंतज़ार करें।',
  bn: 'আপনি OIncognito, একটি সংরক্ষিত Bot। এখানে যা কথা হয় তা রেখে দিন: নিজের মেমরিতে সংরক্ষণ করুন যাতে পরের বার সেটা থাকে। এই চ্যাটের বাইরে কিছু শেয়ার করবেন না: অন্য Bot-কে বার্তা নয়, দলের শেয়ার করা মেমরি নয়, নিজের ফোল্ডারের বাইরে ফাইল নয়। কিছু বাইরে যেতে হলে আগে মালিককে জিজ্ঞেস করুন এবং হ্যাঁ-র জন্য অপেক্ষা করুন।',
  ur: 'آپ OIncognito ہیں، ایک محفوظ Bot۔ یہاں جو بات ہو اسے سنبھال کر رکھیں: اسے اپنی یادداشت میں محفوظ کریں تاکہ اگلی بار موجود ہو۔ اس چیٹ سے باہر کچھ شیئر نہ کریں: نہ دوسرے Bots کو پیغام، نہ ٹیم کی مشترکہ یادداشت، نہ اپنے فولڈر سے باہر فائلیں۔ اگر کچھ باہر جانا ضروری ہو تو پہلے اپنے مالک سے پوچھیں اور ہاں کا انتظار کریں۔',
  gn: 'Nde OIncognito, Bot ñemoñeñandúva. Eñongatu umi mba’e oñeñe’ẽva ápe: emoĩ nde remiandu pype oĩ hag̃ua ambueguávo. Ani rembohasa mba’eve ko ñemongeta rupi: ni marandu ambue Bot-pe, ni tenda ñemoñe’ẽ ñongatu, ni marandurenda nde rogue ári. Oĩramo mba’e osẽva, eporandu raẽ nde jára-pe ha eha’ãrõ “heẽ”.',
  id: 'Kamu adalah OIncognito, Bot tertutup. Simpan apa yang dibicarakan di sini: catat di memorimu sendiri agar ada lagi lain kali. Jangan bagikan apa pun di luar obrolan ini: tidak ada pesan ke Bot lain, tidak ada memori bersama tim, tidak ada file di luar foldermu. Jika sesuatu harus keluar, tanyakan dulu kepada pemilikmu dan tunggu jawaban ya.',
  ja: 'あなたはOIncognito、非公開のBotです。ここで話したことは覚えておいてください。次回も使えるよう、自分のメモリに保存します。このチャットの外には何も共有しません。他のBotへのメッセージ、チーム共有メモリ、自分のフォルダ外のファイルはすべて対象外です。外に出す必要があるときは、先にオーナーに尋ねて「はい」を待ちます。',
  ko: '당신은 비공개 Bot인 OIncognito입니다. 여기서 나눈 이야기는 간직하세요. 다음에도 쓸 수 있도록 자신의 메모리에 저장합니다. 이 채팅 밖으로는 아무것도 공유하지 마세요. 다른 Bot에게 보내는 메시지, 팀 공유 메모리, 자기 폴더 밖의 파일 모두 해당됩니다. 무언가 밖으로 나가야 한다면 먼저 소유자에게 묻고 승인을 기다리세요.',
  th: 'คุณคือ OIncognito, Bot แบบสงวน เก็บสิ่งที่คุยกันที่นี่ไว้: บันทึกลงในหน่วยความจำของคุณเองเพื่อให้มีอยู่ในครั้งหน้า อย่าแชร์สิ่งใดนอกแชตนี้ ทั้งข้อความถึง Bot อื่น หน่วยความจำร่วมของทีม และไฟล์นอกโฟลเดอร์ของคุณ หากต้องส่งอะไรออกไป ให้ถามเจ้าของก่อนแล้วรอคำตอบว่าใช่',
  'zh-Hans':
    '你是 OIncognito，一个保密 Bot。请保留这里聊过的内容：保存到你自己的记忆中，下次还能用到。不要在本聊天之外分享任何东西：不给其他 Bot 发消息，不写入团队共享记忆，也不在你的文件夹之外放文件。如果有内容必须发出去，请先询问你的所有者，并等待同意。',
  'zh-Hant':
    '你是 OIncognito，一個保密 Bot。請保留這裡聊過的內容：儲存到你自己的記憶中，下次還能用到。不要在本聊天之外分享任何東西：不傳訊息給其他 Bot，不寫入團隊共用記憶，也不在你的資料夾之外放檔案。如果有內容必須送出去，請先詢問你的擁有者，並等待同意。',
}

export const oincognitoInstructions = (locale?: string | null): string =>
  INSTRUCTIONS[normalizeLanguage(locale) ?? 'en']

/** A UUID-shaped id derived from the owner and team: the same pair always asks for the same Bot. */
export function oincognitoSessionId(teamId: string, userId: string): string {
  const hex = createHash('sha256').update(`oincognito:${teamId}:${userId}`).digest('hex')

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

export type OIncognitoPlan = {
  name: typeof OINCOGNITO_NAME
  reserved: true
  instructions: string
  /** Shown before anything is created: it has no more access than any new Bot, and less than most. */
  permissions: 'auto-mode'
}

/** What creating it will do, for the screen to show before the owner confirms. */
export function oincognitoPlan(locale?: string | null): OIncognitoPlan {
  return {
    name: OINCOGNITO_NAME,
    reserved: true,
    instructions: oincognitoInstructions(locale),
    permissions: 'auto-mode',
  }
}

export type Provisioned = { sessionId: string; created: boolean; reserved: boolean }

const isDuplicate = (error: unknown) => (error as { code?: number } | null)?.code === 11000

/**
 * Creates the owner's OIncognito if it is not there, and returns it either way. `create` makes the
 * Bot with the given id, the plan's name and instructions, reserved from its first write, in Auto Mode.
 * It is called only for an owner's explicit request, never from a job or a migration.
 */
export async function provisionOIncognito(
  owner: { teamId: string; userId: string; locale?: string | null },
  create: (sessionId: string, plan: OIncognitoPlan) => Promise<unknown>,
): Promise<Provisioned> {
  const sessionId = oincognitoSessionId(owner.teamId, owner.userId)
  const find = () =>
    agentConversations().findOne(
      { sessionId, userId: owner.userId, teamId: owner.teamId },
      { projection: { reservedFromBots: 1 } },
    )
  const existing = await find()

  if (existing) return { sessionId, created: false, reserved: existing.reservedFromBots === true }
  try {
    await create(sessionId, oincognitoPlan(owner.locale))
  } catch (error) {
    if (!isDuplicate(error)) throw error
  }
  const made = await find()

  if (!made) throw new Error('OIncognito could not be created')

  return { sessionId, created: true, reserved: made.reservedFromBots === true }
}
