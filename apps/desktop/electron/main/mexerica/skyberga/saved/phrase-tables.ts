// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a person says to save, to name in advance and to erase a request, in the 21 languages. Each
// is the whole sentence, folded as `fold.ts` leaves it. NAME, ALL (the name and then what to do)
// and REST (what to do) stand for what was said there.
const group = (source: string) =>
  source
    .normalize('NFC')
    .replace('NAME', '(?<name>.+?)')
    .replace('ALL', '(?<all>.+)')
    .replace('REST', '(?<rest>.+)')
    .replace('SURE', '(?<sure>')
const whole = (list: string) =>
  list
    .trim()
    .split(/\n\s*/u)
    .map((source) => new RegExp(`^(?:${group(source)})$`, 'du'))

export const SAVE = whole(String.raw`
  (?:save|keep|remember) (?:this|that|it|this request) as NAME
  (?:salv[ae]r?|guard[ae]r?|grav[ae]r?) (?:isso|isto|esse pedido|este pedido) como NAME
  (?:guard[ae]r?|grab[ae]r?|salva) (?:esto|eso|este pedido) como NAME
  (?:guardalo|guardelo|guardala) como NAME
  (?:enregistre[rz]?|sauvegarde[rz]?|garde[rz]?) (?:ca|ceci|cela|cette demande) (?:comme|sous le nom(?: de)?) NAME
  (?:enregistre[rz]?|sauvegarde[rz]?)-le (?:comme|sous le nom(?: de)?) NAME
  (?:salva|salvi|salvare|memorizza) (?:questo|cio|questa richiesta) come NAME
  salvalo come NAME
  (?:speicher[en]?|speichern sie|sicher[en]?|merk dir) (?:das|dies|es)(?: bitte)? (?:als|unter(?: dem namen)?) NAME
  (?:zapisz|zapisac|zapamietaj)(?: prosze)? (?:to|te prosbe) (?:jako|pod nazwa) NAME
  (?:сохрани(?:те|ть)?|запомни(?:те|ть)?) (?:это|этот запрос) (?:как|под именем) NAME
  (?:збережи|збережіть|зберегти|запам'ятай(?:те)?) (?:це|цей запит) (?:як|під назвою|під іменем) NAME
  (?:simpan|simpanlah) (?:ini|itu|permintaan ini) (?:sebagai|dengan nama) NAME
  (?:これ|それ|今の|この操作|この依頼)を、?NAME(?:という名前で|として|って名前で)(?:保存|登録)(?:して|する|してください|しておいて|しといて)?
  (?:이거|이것|이걸|이것을|이 요청|방금 한 거)(?:을|를)? ?NAME(?:이라는 이름으로|라는 이름으로|이라고|라고|으로|로) ?저장(?:해|해 ?줘|하기|해 ?주세요)?
  (?:请|請)?(?:把|将|將)?(?:这个|这|這個|這|此)(?:请求|請求|操作)?(?:保存|存|儲存|储存)(?:为|為|成|叫) ?NAME
  (?:บันทึก|เซฟ)(?:สิ่งนี้|อันนี้|นี้|คำขอนี้)?(?:เป็น|ในชื่อ|ว่า) ?NAME
  (?:इसे|इसको|इस अनुरोध को) NAME (?:के नाम से|नाम से|के रूप में) (?:सहेजें|सहेजो|सहेज लो|सेव करें|सेव करो|सेव कर दो)
  (?:এটা|এটি|এটাকে|এই অনুরোধ) NAME (?:নামে|হিসেবে|হিসাবে) (?:সংরক্ষণ করুন|সংরক্ষণ করো|সেভ করুন|সেভ করো|সেভ কর)
  (?:اسے|اس کو|یہ) NAME (?:کے نام سے|نام سے|کے طور پر) (?:محفوظ کریں|محفوظ کرو|محفوظ کر دو|سیو کریں|سیو کرو)
  enongatu (?:kova|ko'a|upeva|pe) NAME (?:ramo|herava)
`)

export const WHEN = whole(String.raw`
  (?:when|whenever|every time) i say ALL
  (?:quando|sempre que|toda vez que) eu (?:disser|falar|escrever|digitar) ALL
  (?:cuando|siempre que|cada vez que) (?:yo )?diga ALL
  (?:quand|des que|chaque fois que|a chaque fois que) je (?:dis|dirai) ALL
  (?:quando|ogni volta che) (?:io )?dico ALL
  (?:immer )?wenn ich NAME sage,? REST
  (?:kiedy|gdy|jak) (?:powiem|mowie) ALL
  (?:когда|каждый раз,? когда) я (?:скажу|говорю) ALL
  (?:коли|щоразу,? коли) я (?:скажу|кажу) ALL
  (?:ketika|kalau|saat|jika|setiap kali) (?:saya|aku) (?:bilang|mengatakan|berkata|ngomong) ALL
  (?:私が)?NAME(?:と|って)(?:言|い)(?:ったら|うと|えば)[、,]? ?REST
  (?:내가 )?NAME ?(?:이라고|라고|하고) ?(?:말하면|하면),? ?REST
  (?:当|當|每当|每當|每次)?我(?:说|說)NAME(?:的时候|的時候|时|時)?[，,] ?REST
  (?:เมื่อ|พอ|ถ้า|เวลา)(?:ฉัน|ผม|เรา)?(?:พูดว่า|บอกว่า) ?ALL
  जब (?:भी )?मैं NAME (?:कहूँ|कहूं|बोलूँ|बोलूं)(?: तो)?,? REST
  (?:যখন আমি|আমি যখন|আমি) NAME (?:বলব|বলবো|বলি|বললে),? REST
  جب (?:بھی )?میں NAME (?:کہوں|بولوں)(?: تو)?[،,]? REST
  (?:ha'e jave|jave ha'e|ha'ero) ALL
`)

/** `SURE`: said in so many words that it is a saved one. Without it, only a name that exists counts. */
export const ERASE = whole(String.raw`
  (?:delete|remove|erase|forget) (?:the |my )?SUREsaved )?request (?:called |named )?NAME
  (?:apag[ae]r?|apague|exclu(?:a|i|ir)|remov[ae]r?|delet[ae]r?) o (?:meu )?pedido SUREsalvo |guardado )?(?:chamado )?NAME
  (?:borr[ae]r?|elimin[ae]r?) (?:el |mi )?pedido SUREguardado )?(?:llamado )?NAME
  (?:supprime[rz]?|efface[rz]?) (?:la |ma )?demande SUREenregistree )?(?:appelee )?NAME
  (?:elimina|cancella|rimuovi) la (?:mia )?richiesta SUREsalvata )?(?:chiamata )?NAME
  (?:losche?|loschen sie) (?:die |meine )?SUREgespeicherte )?anfrage NAME
  (?:usun|skasuj) SUREzapisana )?prosbe NAME
  (?:удали(?:те|ть)?|сотри(?:те)?) SUREсохран[её]нный )?запрос NAME
  (?:видали(?:ти)?|видаліть|зітри) SUREзбережений )?запит NAME
  hapus permintaan SUREtersimpan )?NAME
  SURE保存した)?(?:依頼|リクエスト)の?NAMEを?(?:削除|消)(?:して|す|してください)?
  SURE저장한 )?요청 NAME(?:을|를)? ?(?:삭제|지워)(?:해| ?줘|해 ?줘)?
  (?:删除|删掉|刪除|刪掉)SURE已?保存的|已?儲存的)?(?:请求|請求) ?NAME
  ลบคำขอSUREที่บันทึกไว้)? ?NAME
  SUREसहेजा हुआ |सहेजे गए )?अनुरोध NAME (?:को )?(?:हटाओ|हटाएँ|हटाएं|मिटाओ|मिटाएँ)
  SUREসংরক্ষিত )?অনুরোধ NAME (?:মুছুন|মুছে দাও|মুছে ফেলো)
  SUREمحفوظ )?درخواست NAME (?:کو )?(?:حذف کریں|حذف کرو|مٹا دو|ہٹا دو)
  embogue (?:pe )?mba'ejerure SUREnongatupyre )?NAME
`)
