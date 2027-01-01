// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Words that already mean something to Skyberga, so no saved request may take them: stop, pause,
// continue, cancel, undo, back, clear, again, close, yes, no, send, don't send, save, delete, help.
const LISTS = [
  // en
  "skyberga|stop|pause|continue|cancel|undo|back|clear|again|close|yes|no|send|don't send|do not send|save|delete|help|ok|okay",
  // pt-BR, pt-PT
  'parar|para|pare|pausar|pausa|continuar|continua|cancelar|cancela|desfazer|desfaz|voltar|volta|limpar|limpa|de novo|outra vez|fechar|fecha|sim|não|enviar|envia|envie|manda|não enviar|não envie|não envia|salvar|salva|guardar|apagar|apaga|excluir|eliminar|ajuda',
  // es, es-AR
  'detener|detén|pará|pausa|continuar|seguir|sigue|cancelar|deshacer|atrás|volver|limpiar|otra vez|de nuevo|cerrar|sí|no|enviar|envía|enviá|no enviar|no envíes|guardar|borrar|eliminar|ayuda',
  // fr
  'arrête|arrêter|stop|pause|continuer|continue|reprendre|annuler|annule|retour|revenir|effacer|encore|fermer|ferme|oui|non|envoyer|envoie|ne pas envoyer|enregistrer|supprimer|aide',
  // de
  'stopp|anhalten|pause|weiter|fortfahren|abbrechen|rückgängig|zurück|löschen|leeren|nochmal|schließen|ja|nein|senden|nicht senden|speichern|hilfe',
  // it
  'ferma|fermati|pausa|continua|riprendi|annulla|indietro|pulisci|ancora|di nuovo|chiudi|sì|no|invia|non inviare|salva|elimina|cancella|aiuto',
  // pl
  'zatrzymaj|stój|pauza|kontynuuj|dalej|anuluj|cofnij|wstecz|wyczyść|jeszcze raz|zamknij|tak|nie|wyślij|nie wysyłaj|zapisz|usuń|pomoc',
  // ru
  'стоп|остановись|пауза|продолжай|продолжить|отмена|отменить|назад|очистить|ещё раз|закрыть|да|нет|отправить|отправь|не отправляй|не отправлять|сохранить|удалить|помощь',
  // uk
  'стоп|зупинись|пауза|продовжуй|продовжити|скасувати|назад|очистити|ще раз|закрити|так|ні|надіслати|надішли|не надсилай|зберегти|видалити|допомога',
  // id
  'berhenti|jeda|lanjutkan|lanjut|batal|batalkan|urungkan|kembali|bersihkan|lagi|tutup|ya|tidak|kirim|jangan kirim|simpan|hapus|bantuan',
  // gn
  "pyta|epyta|pytu'u|eku'ejey|heja rei|tapykue|emopotĩ|jey|emboty|héẽ|nahániri|emondo|ani emondo|eñongatu|embogue|pytyvõ",
  // hi
  'रुको|रुकें|रोको|विराम|जारी रखें|रद्द करें|रद्द करो|पूर्ववत|पीछे|साफ़ करें|फिर से|बंद करें|हाँ|नहीं|भेजें|भेजो|मत भेजो|न भेजें|सेव करें|हटाएँ|मदद',
  // bn
  'থামো|থামুন|বিরতি|চালিয়ে যান|বাতিল|পূর্বাবস্থা|পিছনে|পরিষ্কার|আবার|বন্ধ করুন|হ্যাঁ|না|পাঠান|পাঠাও|পাঠাবেন না|পাঠিও না|সেভ|মুছুন|সাহায্য',
  // ur
  'رکو|رکیں|وقفہ|جاری رکھیں|منسوخ|منسوخ کریں|واپس|پیچھے|صاف کریں|دوبارہ|بند کریں|ہاں|نہیں|بھیجیں|بھیجو|مت بھیجو|محفوظ کریں|حذف کریں|مدد',
  // zh-CN, zh-TW
  '停|停止|暂停|暫停|继续|繼續|取消|撤销|復原|返回|清除|再来一次|再來一次|关闭|關閉|好|是|对|不|否|发送|傳送|送出|不要发送|不要傳送|保存|儲存|删除|刪除|帮助|說明|幫助',
  // ja
  '止まれ|停止|一時停止|続けて|続行|キャンセル|元に戻す|戻る|消去|もう一度|閉じる|はい|いいえ|送信|送る|送らない|送信しない|保存|削除|ヘルプ',
  // ko
  '멈춰|정지|일시정지|계속|취소|실행 취소|뒤로|지우기|다시|닫기|네|예|아니|아니요|보내|보내기|보내지 마|저장|삭제|도움말',
  // th
  'หยุด|พัก|ทำต่อ|ต่อ|ยกเลิก|เลิกทำ|กลับ|ล้าง|อีกครั้ง|ปิด|ใช่|ไม่|ส่ง|ไม่ส่ง|อย่าส่ง|บันทึก|ลบ|ช่วยเหลือ|ช่วยด้วย',
]

export const RESERVED_WORDS = LISTS.flatMap((list) => list.split('|'))
