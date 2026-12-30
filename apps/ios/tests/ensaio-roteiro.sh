for n in $VERSOES; do for k in 1024 8192; do limpa; instala $n-$k; abre "$n pilha=$k limpa sem conta"; abre "$n pilha=$k primeira entrada" conta; abre "$n pilha=$k de novo com conta"; done; done
limpa; instala v83-1024; abre "83 antes da troca" conta; instala v84-1024; abre "84 por cima da 83"; instala v83-1024; abre "83 de volta por cima da 84"
limpa; instala v84-8192; abre "84 usada" conta; xcrun simctl spawn "$U" defaults write $B mexerica.home.bar.order "inbox,berga,bots"; instala v83-1024; abre "83 por cima da 84 usada"
