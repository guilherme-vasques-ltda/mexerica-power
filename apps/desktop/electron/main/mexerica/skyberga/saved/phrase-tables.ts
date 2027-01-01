// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How people ask to save, teach and delete a request, in every language at once. One line or two
// per language. "Save as X" with no "this" is Save As in an app, so it is not here.
import { template } from './match.ts'

export const SAVE = [
  // en
  '(save|keep) (this|that|it|this request|that request) as {name}',
  // pt-BR, pt-PT
  '(salve|salva|salvar|guarde|guarda|guardar|grave|grava|gravar) (isso|isto|este pedido|esse pedido) como {name}',
  // es, es-AR
  '(guarda|guardá|guarde|guardar|guardame) (esto|eso|este pedido|ese pedido) como {name}',
  '(guárdalo|guárdelo|guardalo) como {name}',
  // fr
  '(enregistre|enregistrez|enregistrer|sauvegarde|sauvegardez|garde|gardez) (ça|cela|ceci|cette demande) (comme|sous) {name}',
  // de
  '(speichere|speicher|speichern sie|merk dir|merken sie sich) (das|dies|diese anfrage|diesen befehl) als {name}',
  '(das|dies|diese anfrage|diesen befehl) als {name} speichern',
  // it
  '(salva|salvi|salvare|memorizza) (questo|ciò|questa richiesta) come {name}',
  // pl
  '(zapisz|zapamiętaj|proszę zapisać) (to|tę prośbę|to polecenie) jako {name}',
  // ru
  '(сохрани|сохраните|сохранить|запомни|запомните) (это|этот запрос) как {name}',
  // uk
  "(збережи|збережіть|зберегти|запам'ятай|запам'ятайте) (це|цей запит) як {name}",
  // id
  '(simpan|simpankan) (ini|itu|permintaan ini) (sebagai|dengan nama) {name}',
  // gn
  "(eñongatu|peñongatu) (kóva|ko mba'e|ko mba'ejerure) (héra {name}|{other} ramo)",
  // hi
  '(इसे|इसको|यह अनुरोध) {name} (के नाम से|नाम से|के रूप में) (सेव करो|सेव करें|सेव कीजिए|सहेजो|सहेजें)',
  // bn
  '(এটা|এটি|এই অনুরোধটি) {name} (নামে|হিসেবে|হিসাবে) (সেভ করো|সেভ করুন|সংরক্ষণ করো|সংরক্ষণ করুন|রাখো|রাখুন)',
  // ur
  '(اسے|اس کو|یہ درخواست) {name} (کے نام سے|کے طور پر) (محفوظ کرو|محفوظ کریں|سیو کرو|سیو کریں)',
  // zh-CN, zh-TW
  '(请|請)?(把)? ?(这个|这些|它|这个请求|這個|這些|它|這個請求) ?(保存|儲存|储存|存) ?(为|為|成) ?{name}',
  // ja
  '(これ|それ|この依頼|このリクエスト)を{name}(として|という名前で)(保存(して|してください|する)?|覚えて(ください)?)',
  // ko
  '(이거|이것|이걸|이것을|이 요청|이 요청을)(을|를)? {name}(으로|로) 저장(해| 해|해줘|해 줘|해주세요|해 주세요)?',
  // th
  '(บันทึก|เซฟ) ?(สิ่งนี้|อันนี้|คำขอนี้) ?(เป็น|ในชื่อ|ว่า) ?{name}',
].map(template)

export const REMOVE = [
  '(delete|remove|erase) (the|my) request {name}',
  '(delete|remove|erase) (the|my) {name} request',
  '(apague|apaga|apagar|exclua|excluir|exclui|delete|deletar|remova|remove|remover|elimine|elimina|eliminar) o pedido {name}',
  '(borra|borrá|borre|borrar|elimina|eliminá|elimine|eliminar) (el pedido|la solicitud|la petición) {name}',
  '(supprime|supprimez|supprimer|efface|effacez|effacer) la demande {name}',
  '(lösche|löschen sie|entferne|entfernen sie) (die anfrage|den befehl) {name}',
  '(die anfrage|den befehl) {name} löschen',
  '(elimina|eliminare|cancella|cancellare|rimuovi) la richiesta {name}',
  '(usuń|skasuj|proszę usunąć) (prośbę|polecenie) {name}',
  '(удали|удалите|удалить) (запрос|команду) {name}',
  '(видали|видаліть|видалити|вилучи) (запит|команду) {name}',
  '(hapus|hapuslah) permintaan {name}',
  "(embogue|pembogue) (mba'ejerure|jerure) {name}",
  '{name} (अनुरोध|रिक्वेस्ट) (को )?(हटाओ|हटाएँ|हटाएं|हटा दो|मिटाओ|डिलीट करो|डिलीट करें)',
  '{name} (অনুরোধটি|অনুরোধ) (মুছুন|মুছে দাও|মুছে ফেলুন|ডিলিট করো|ডিলিট করুন)',
  '{name} (درخواست|ریکویسٹ) (کو )?(حذف کرو|حذف کریں|مٹاؤ|ڈیلیٹ کرو|ڈیلیٹ کریں)',
  '(请|請)?(删除|删掉|移除|刪除|刪掉) ?(请求|指令|請求) ?{name}',
  '(依頼|リクエスト){name}を(削除(して|してください|する)?|消して(ください)?)',
  '{name}(の)?(依頼|リクエスト)を(削除(して|してください|する)?|消して(ください)?)',
  '{name} 요청(을)? ?(삭제|삭제해|삭제해줘|삭제해 줘|삭제해 주세요|지워|지워줘|지워 줘)',
  'ลบคำขอ ?{name}',
].map(template)

/** The name ends where a comma or a word of the sentence says so. */
export const TEACH_MARKED = [
  'wenn ich {name} (sage|schreibe|tippe),? {steps}',
  'जब (मैं )?{name} (कहूँ|कहूं|बोलूँ|बोलूं|लिखूँ|लिखूं),? (तो )?{steps}',
  '(আমি যখন|যখন আমি|যখন) {name} (বলব|বলবো|বলি|লিখব|লিখবো|লিখি),? (তখন )?{steps}',
  'جب (میں )?{name} (کہوں|بولوں|لکھوں)،?,? (تو )?{steps}',
  '(当|當|每当|每當)?我(说|說|输入|輸入) ?{name}(的时候,?|的時候,?|时,?|時,?|,) ?{steps}',
  '(私が)?{name}と(言ったら|入力したら|言うと)[、,]? ?{steps}',
  '(내가 )?{name}(라고|이라고) (말하면|입력하면|하면),? {steps}',
  '(เมื่อ|เวลาที่|ถ้า) ?(ฉัน|ผม|เรา)? ?(พูดว่า|พิมพ์ว่า|พูด|พิมพ์) ?{name}(,| ให้|ให้) ?{steps}',
].map(template)

/** "When I say" and then the name and the steps, with or without a comma between them. */
export const TEACH_OPEN = [
  'when i (say|type|write) {rest}',
  'quando eu (disser|falar|escrever|digitar) {rest}',
  'cuando (yo )?(diga|escriba|digo|escribo) {rest}',
  '(quand|lorsque) je (dis|dirai|tape|écris) {rest}',
  'quando (dico|scrivo) {rest}',
  '(kiedy|gdy|jak) (powiem|napiszę|mówię) {rest}',
  'когда (я )?(скажу|напишу|говорю) {rest}',
  'коли (я )?(скажу|напишу|кажу) {rest}',
  '(kalau|ketika|saat|jika) (saya|aku) (bilang|mengatakan|ucapkan|mengucapkan|ketik|mengetik) {rest}',
  "(che )?(ha'éramo|ha'e vove|ahai vove) {rest}",
].map(template)
