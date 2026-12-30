D() { xcrun simctl spawn "$U" defaults "$@"; }
monta v83; monta v84
limpa; instala v83-1024; abre "83 antes da troca" conta; instala v84-1024; abre "84 por cima da 83"; instala v83-1024; abre "83 de volta por cima da 84"
limpa; instala v84-8192; abre "84 usada" conta; D write $B mexerica.home.bar.order "inbox,berga,bots"; instala v83-1024; abre "83 por cima da 84 usada"; abre "83 por cima da 84 usada, de novo"
