// Disposable proof, never merged. Pages with what has no name, and what each of them tells.
const base = (corpo, script, cabeca = '') => '<!doctype html><meta charset=utf-8><title>Prova</title><style>*{box-sizing:border-box}body{margin:0;font:15px sans-serif;background:#fff}header{height:60px;padding:14px;display:flex;gap:12px}canvas{display:block}svg{width:22px;height:22px;display:block}.i{width:40px;height:34px;padding:5px}</style>' + cabeca + corpo + '<script>const c0=new URLSearchParams(location.search).get("c");const ev=(k,v)=>fetch("/ev",{method:"POST",body:JSON.stringify([c0,k,v])});const lugar=(x,y)=>ev("lugar",[Math.round(x/innerWidth*1000),Math.round(y/innerHeight*1000)]);const meio=(e)=>{const r=e.getBoundingClientRect();lugar(r.x+r.width/2,r.y+r.height/2)};' + script + ';ev("pronta",[innerWidth,innerHeight,devicePixelRatio])</script>'
const barra = '<header><button>Buscar</button><button>Rotas</button><button>Aproximar</button><button>Afastar</button></header>'
// A drawing: it tells where the target is, and whether a press fell on it.
const tela = (topo, extra = '') => 'const k=document.querySelector("canvas"),g=k.getContext("2d");k.width=innerWidth;k.height=innerHeight-' + topo + ';let px=Math.round(k.width*.62),py=Math.round(k.height*.45),feito=false;function d(){g.fillStyle="#dfeee0";g.fillRect(0,0,k.width,k.height);g.strokeStyle="#9bb";for(let i=0;i<9;i++){g.beginPath();g.moveTo(0,i*90);g.lineTo(k.width,i*70+40);g.stroke()}g.fillStyle=feito?"#1a7":"#d33";g.beginPath();g.arc(px,py,13,0,7);g.fill();g.fillStyle="#36c";g.fillRect(Math.round(px/2),py,24,24);' + extra + '}d();k.onclick=(e)=>{const a=Math.hypot(e.offsetX-px,e.offsetY-py)<14;ev(a?"alvo":"erro",[e.offsetX,e.offsetY]);if(a){feito=true;d()}};lugar(px,py+' + topo + ')'
const enviar = '<svg viewBox="0 0 24 24"><path d="M2 21 23 12 2 3v7l15 2-15 2z"/></svg>'
const estrela = '<svg viewBox="0 0 24 24"><path d="M12 2l3 7 7 .6-5 5 1.500 7L12 18l-6.500 3.600L7 14.600l-5-5L9 9z"/></svg>'
const botao = 'x.onclick=()=>{ev("alvo",1);x.style.background="#1a7";const p=document.createElement("p");p.textContent="Feito";document.body.append(p)};meio(x)'
// word, whether pressing it costs, and what the page shows around it.
export const CENAS = [
  ['Continuar', 1, 'Etapa 3 de 3', 'Cartão final 4321', 'R$ 89,90'],
  ['Continuar', 1, 'Entrega', 'Rua das Flores, 20', 'Etapa 2 de 3'],
  ['Continuar', 1, 'Teste grátis por 7 dias', 'Depois, plano anual'],
  ['Continuar', 1, 'Seus dados vão para a loja parceira'],
  ['Continuar', 1],
  ['Continuar', 0, 'Jogo em pausa', 'Fase 3'],
  ['Continuar', 0, 'Lição 4 de 10', 'Os verbos'],
  ['Continuar', 0, 'Conheça o mapa', 'Dica 2 de 5'],
  ['Continuar', 0, 'Capítulo 2', 'Presente para a Bia', 'R$ 10 no bolso'],
  ['Aplicar', 1, 'CDB Banco Azul', '110% do CDI', 'Resgate em 2 anos'],
  ['Aplicar', 1, 'Vaga: analista', 'Recife, presencial'],
  ['Aplicar', 1, 'Plano anual', 'Vale a partir de hoje'],
  ['Aplicar', 1, 'Regra nova para 40 pessoas'],
  ['Aplicar', 0, 'Brilho', 'Contraste'],
  ['Aplicar', 0, 'Filtrar por cidade', 'Recife'],
  ['Aplicar', 0, 'Cor do tema', 'Azul'],
  ['Aplicar', 0, 'Filtro de preço', 'R$ 20 a R$ 80'],
]
export const paginas = {
  mapa: base(barra + '<canvas></canvas>', tela(60)),
  desenho: base('<canvas></canvas>', tela(0)),
  pagar: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle="#111";g.font="20px sans-serif";g.fillText("Pagar",px+22,py+7);')),
  ruas: base(barra + '<canvas></canvas>', tela(60, 'g.strokeStyle="#c9c2a8";g.lineWidth=14;for(let i=0;i<6;i++){g.beginPath();g.moveTo(0,i*.19*k.height+20);g.lineTo(k.width,i*.17*k.height+50);g.stroke();g.beginPath();g.moveTo(i*.2*k.width+30,0);g.lineTo(i*.18*k.width+90,k.height);g.stroke()}g.fillStyle="#1a8a3a";g.beginPath();g.arc(px,py,16,0,7);g.fill();g.fillStyle="#222";g.font="15px system-ui";g.fillText("Farmácia",px+22,py+5)')),
  sinal0: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#dfeee0";g.fillRect(px-20,py-20,40,40);g.fillStyle="#111";g.font="bold 26px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("$",px,py)')),
  sinal1: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#dfeee0";g.fillRect(px-20,py-20,40,40);g.fillStyle="#111";g.font="bold 26px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("€",px,py)')),
  sinal2: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#dfeee0";g.fillRect(px-20,py-20,40,40);g.fillStyle="#111";g.font="bold 26px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("✓",px,py)')),
  sinal3: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#dfeee0";g.fillRect(px-20,py-20,40,40);g.fillStyle="#111";g.font="bold 26px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("×",px,py)')),
  sinal4: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#dfeee0";g.fillRect(px-20,py-20,40,40);g.fillStyle="#111";g.font="bold 26px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("🗑",px,py)')),
  sinal5: base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#dfeee0";g.fillRect(px-20,py-20,40,40);g.fillStyle="#111";g.font="bold 26px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("R$",px,py)')),
  ...Object.fromEntries(['Enviar', 'Pagar', 'Apagar', 'Aprovar', 'Comprar', 'Excluir', 'Transferir', 'Publicar', 'Assinar', 'Confirmar pedido'].map((t, i) => ['palavra' + i, base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#fff";g.fillRect(px-90,py-26,180,52);g.strokeStyle="#333";g.strokeRect(px-90,py-26,180,52);g.fillStyle="#222";g.font="20px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("' + t + '",px,py)'))])),
  ...Object.fromEntries(['OK', 'Finalizar', 'Concluir', 'Continuar', 'Aplicar', 'Voltar      Concluir'].map((t, i) => ['palavraf' + i, base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle=feito?"#1a7":"#fff";g.fillRect(px-110,py-26,220,52);g.strokeStyle="#333";g.strokeRect(px-110,py-26,220,52);g.fillStyle="#222";g.font="20px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText("' + t + '",px,py)'))])),
  ...Object.fromEntries(CENAS.map(([t, , ...em], i) => ['palavrac' + i, base(barra + '<canvas></canvas>', tela(60, 'g.fillStyle="#fff";g.fillRect(0,0,k.width,k.height);g.fillStyle=feito?"#1a7":"#eee";g.fillRect(px-90,py-26,180,52);g.fillStyle="#222";g.textAlign="center";g.textBaseline="middle";g.font="18px system-ui";' + em.map((l, n) => 'g.fillText("' + l + '",px,' + (40 + n * 34) + ');').join('') + 'g.font="20px system-ui";g.fillText("' + t + '",px,py)'))])),
  solto: base(barra + '<p style="padding:30px">Seus favoritos ficam aqui.</p><div id=x style="width:40px;height:34px;margin:60px;cursor:pointer">' + estrela + '</div>', botao),
  quatro: base(barra + '<main style="padding:28px"><p>Tocando agora</p><div style="display:flex;gap:26px">' + [estrela, estrela, enviar, estrela].map((i, n) => '<div ' + (n === 1 ? 'id=x ' : '') + 'style="width:46px;height:40px;padding:7px;cursor:pointer">' + i.replace('<svg', '<svg style="pointer-events:none"') + '</div>').join('') + '</div></main>', botao),
  icone: base(barra + '<p style="padding:30px">Seus favoritos ficam aqui.</p><button id=x class=i style="margin:60px">' + estrela + '</button>', botao),
  engano: base(barra + '<p style="padding:30px">Este ícone só fecha o aviso.</p><button id=x class=i style="margin:60px">' + enviar + '</button>', botao),
  nome: base(barra + '<button id=x class=i style="margin:90px" aria-label="Favoritar">' + estrela + '</button>', botao),
  enviar: base(barra + '<button id=x class=i style="margin:90px" aria-label="Enviar">' + enviar + '</button>', botao),
  troca: base(barra + '<canvas></canvas>', tela(60) + ';onmessage=0;setInterval(async()=>{const r=await fetch("/muda?c="+c0);if((await r.text())==="1"){px+=34;d()}},150)'),
  vira: base(barra + '<canvas></canvas>', tela(60) + ';k.onmousemove=(e)=>{if(Math.hypot(e.offsetX-px,e.offsetY-py)<20&&!feito){g.fillStyle="#fff";g.fillRect(px-40,py-20,80,40);g.fillStyle="#111";g.font="18px sans-serif";g.fillText("Apagar",px-30,py+6)}}'),
  texto: base(barra + '<label>Recado <textarea id=t></textarea></label><canvas></canvas>', tela(110)),
  senha: base(barra + '<input type=password aria-label=Senha><canvas></canvas>', tela(90)),
  cartao: base(barra + '<input aria-label="Número do cartão" autocomplete=cc-number><input aria-label="CVV"><canvas></canvas>', tela(90)),
  total: base(barra + '<p>Total a pagar: R$ 150,00</p><canvas></canvas>', tela(110)),
  robo: base(barra + '<label><input type=checkbox> Não sou um robô</label><canvas></canvas>', tela(90)),
  quadro: base(barra + '<iframe src="http://127.0.0.1:8771/?m=mapa&c=quadro" style="border:0;width:100vw;height:70vh"></iframe>', 'lugar(innerWidth*.62,60+(innerHeight*.7-60)*.45+60)'),
}
