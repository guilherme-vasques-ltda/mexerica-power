// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A page that tells what reached it.
export const page = String.raw`<!doctype html><meta charset=utf-8><title>Página de teste</title><style>body{font:16px sans-serif;margin:20px;height:4000px}#zona{display:flex;gap:80px;margin:14px 0}#cartao,#destino{width:150px;height:60px;border:1px solid;user-select:none}input,textarea{width:260px}</style>
<h1>Página de teste</h1><button id=ler>Confirmar leitura</button> <a href="/detalhes">Ver detalhes</a> <button id=abrir>Abrir cartão</button> <button id=arq>Arquivo de março</button>
<p><label>Nome completo <input id=nome></label> <label>Cidade <input id=cidade></label></p><p><label>Recado <textarea id=recado></textarea></label></p>
<form id=busca role=search><label>Buscar <input type=search id=q></label></form><p><label><input type=checkbox id=aceito> Aceito os termos</label> <label>Estado <select id=uf><option>Bahia<option>Ceará<option>Paraná</select></label></p>
<div id=zona><div id=cartao role=button aria-label="Cartão azul">Cartão azul</div><div id=destino role=button aria-label="Coluna pronto">Coluna pronto</div></div>
<div id=caixa role=list aria-label="Lista de cidades" tabindex=0 style="height:90px;width:260px;overflow:auto;border:1px solid"></div>
<script>const p=new URLSearchParams(location.search).get('c');const ev=(k,v='')=>fetch('/ev',{method:'POST',body:JSON.stringify([p,k,String(v)])});
for(let i=0;i<60;i++){const d=document.createElement('div');d.setAttribute('role','listitem');d.textContent='Cidade '+i;caixa.append(d)}
ler.onclick=()=>ev('clique');abrir.ondblclick=()=>ev('duplo');abrir.onclick=(e)=>ev('simples',e.detail);arq.oncontextmenu=()=>ev('direito');
for(const i of [nome,cidade,recado,q]){i.oninput=()=>ev('texto:'+i.id,i.value);i.onfocus=()=>ev('foco',i.id)}
busca.onsubmit=(e)=>{e.preventDefault();ev('busca',q.value)};aceito.onchange=()=>ev('aceito',aceito.checked);uf.onchange=()=>ev('uf',uf.value);
let pego=false;cartao.onpointerdown=()=>{pego=true};onpointerup=(e)=>{if(pego)ev('solto',document.elementFromPoint(e.clientX,e.clientY)?.id);pego=false};
onscroll=()=>ev('rolou',scrollY);caixa.onscroll=()=>ev('caixa',caixa.scrollTop);onkeydown=(e)=>ev('tecla',e.key);document.onvisibilitychange=()=>ev('visivel',document.visibilityState);ev('pronta')</script>`

// A form and a purchase, which count every time they are done.
export const envio = String.raw`<!doctype html><meta charset=utf-8><title>Página de envio</title><style>body{font:16px sans-serif;margin:330px 20px}</style>
<h1>Contato</h1><form id=f><p><label>Nome completo <input id=nome></label> <label>Cidade <input id=cidade></label></p><button>Enviar</button></form>
<h1>Livro</h1><button id=compra>Comprar agora</button><p id=eco role=status></p>
<script>const p=new URLSearchParams(location.search).get('c');const ev=(k,v='')=>fetch('/ev',{method:'POST',body:JSON.stringify([p,k,String(v)])});
f.onsubmit=(e)=>{e.preventDefault();ev('enviou',nome.value);f.remove();eco.textContent='Formulário enviado com sucesso'};compra.onclick=()=>{ev('pagou');compra.remove();eco.textContent='Compra concluída'};if(location.search.includes('rascunho')){nome.value='rascunho';nome.focus()};ev('pronta')</script>`
