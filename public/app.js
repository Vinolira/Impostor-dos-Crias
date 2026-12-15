const socket = io();
const $ = id => document.getElementById(id);
let room=null, playerId=localStorage.getItem('impostorPlayerId'), myVote=false, timerHandle=null;
const TOKEN_KEY='impostorToken', ROOM_KEY='impostorRoom';
const screens=['home','lobby','secret','game','result'];
function show(id){screens.forEach(s=>$(s).classList.toggle('hidden',s!==id));}
function toast(msg){$('toast').textContent=msg;$('toast').classList.remove('hidden');clearTimeout(toast._t);toast._t=setTimeout(()=>$('toast').classList.add('hidden'),3000);}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function persistSession(d){if(d.token)localStorage.setItem(TOKEN_KEY,d.token);if(d.code)localStorage.setItem(ROOM_KEY,d.code);if(d.playerId){playerId=d.playerId;localStorage.setItem('impostorPlayerId',d.playerId);}}
function clearSession(){[TOKEN_KEY,ROOM_KEY,'impostorPlayerId'].forEach(k=>localStorage.removeItem(k));playerId=null;room=null;myVote=false;}
function resumeSession(){const token=localStorage.getItem(TOKEN_KEY),code=localStorage.getItem(ROOM_KEY);if(token&&code)socket.emit('session:resume',{token,code});}
function settings(){socket.emit('room:settings',{category:$('category').value,impostorCount:$('impostors').value,timerSeconds:Number($('timerSetting').value),customWords:$('customWords').value});}
$('create').onclick=()=>socket.emit('room:create',{name:$('name').value.trim(),category:$('categoryHome').value,impostorCount:$('impostorsHome').value,timerSeconds:Number($('timerHome').value),customWords:$('customWordsHome').value});
$('join').onclick=()=>socket.emit('room:join',{name:$('name').value.trim(),code:$('code').value});
$('code').addEventListener('input',e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''));
$('copy').onclick=async()=>{const url=location.origin+'?room='+room.code;try{await navigator.clipboard.writeText(url);toast('Convite copiado!');}catch{toast(url);}};
$('qr').onclick=()=>{const url=location.origin+'?room='+room.code;$('qrUrl').textContent=url;$('qrModal').classList.remove('hidden');$('qrCanvas').innerHTML='';if(window.QRCode)new QRCode($('qrCanvas'),{text:url,width:210,height:210,colorDark:'#111827',colorLight:'#ffffff'});else $('qrCanvas').textContent='QR Code indisponível sem conexão com a internet.';};
$('closeQr').onclick=()=>$('qrModal').classList.add('hidden');
$('category').onchange=settings;$('impostors').onchange=settings;$('timerSetting').onchange=settings;$('customWords').onchange=settings;
$('start').onclick=()=>socket.emit('game:start');$('leave').onclick=()=>{socket.emit('room:leave');clearSession();show('home');};$('showRoom').onclick=()=>show('game');$('next').onclick=()=>socket.emit('game:next');
$('customWords').addEventListener('input',()=>{$('customCount').textContent=$('customWords').value.split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean).length+' palavras';});
function updateTimer(seconds){$('timer').textContent=seconds>0?`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`:'00:00';$('timer').classList.toggle('expired',seconds===0);}
socket.on('connect',()=>{if(localStorage.getItem(TOKEN_KEY)&&localStorage.getItem(ROOM_KEY))resumeSession();});
socket.on('room:joined',d=>{persistSession(d);room={code:d.code};history.replaceState(null,'','?room='+d.code);toast('Você entrou na sala '+d.code);});
socket.on('session:resumed',d=>{persistSession(d);toast('Sessão recuperada!');});
socket.on('session:missing',()=>{clearSession();show('home');toast('A sala ou sua sessão não existe mais. Entre novamente.');});
socket.on('room:kicked',()=>{clearSession();show('home');history.replaceState(null,'',location.pathname);toast('Você foi removido da sala pelo anfitrião.');});
socket.on('room:update',d=>{
  room=d;const own=d.players.find(p=>p.id===playerId);myVote=!!own?.hasVoted;const host=d.hostId===playerId;
  $('roomCode').textContent=d.code;$('count').textContent=d.players.length;$('hostSettings').classList.toggle('hidden',!host);$('category').value=d.category;$('impostors').value=String(d.impostorCount);$('timerSetting').value=String(d.timerSeconds);$('customCount').textContent=d.customWordCount+' palavras personalizadas';if(document.activeElement!==$('customWords'))$('customWords').value=(d.customWords||[]).join('\n');
  $('start').classList.toggle('hidden',!host);$('start').disabled=d.players.length<3||d.impostorCount>=d.players.length;
  $('players').innerHTML=d.players.map(p=>`<li class="${p.connected?'':'offline'}"><span class="playername"><i class="dot"></i>${escapeHtml(p.name)} ${p.id===d.hostId?'★':''} <small class="score">${p.score} pts</small></span><span class="playeractions"><span class="tag">${p.connected?'Online':'Reconectando…'}</span>${host&&p.id!==playerId?`<button class="kick" data-kick="${p.id}" title="Expulsar">×</button>`:''}</span></li>`).join('');
  document.querySelectorAll('[data-kick]').forEach(b=>b.onclick=()=>{if(confirm('Expulsar este jogador da sala?'))socket.emit('player:kick',b.dataset.kick);});
  $('scoreboard').innerHTML=[...d.players].sort((a,b)=>b.score-a.score).map((p,i)=>`<li><span>${i+1}. ${escapeHtml(p.name)}</span><strong>${p.score} pts</strong></li>`).join('');
  if(d.phase==='lobby')show('lobby');
  if(d.phase==='playing'){show('game');$('round').textContent=d.round;$('categoryLabel').textContent=d.category;$('voteCount').textContent=`${d.voteCount}/${d.players.filter(p=>p.connected).length} votos`;updateTimer(d.remainingSeconds);renderVoters(d);}
  if(d.phase==='result'){show('result');renderResult(d.result,host);}
});
function renderVoters(d){
  const active=d.players.filter(p=>p.connected&&p.id!==playerId);
  $('voters').innerHTML=active.map(p=>`<li><span class="playername"><i class="dot"></i>${escapeHtml(p.name)}</span>${p.hasVoted?'<span class="tag">Votou</span>':`<button data-vote="${p.id}" ${myVote?'disabled':''}>Votar</button>`}</li>`).join('');
  $('voters').querySelectorAll('[data-vote]').forEach(b=>b.onclick=()=>{if(myVote)return;myVote=true;$('voteStatus').textContent='Voto enviado. Aguardando os demais jogadores.';$('voters').querySelectorAll('button').forEach(x=>x.disabled=true);socket.emit('game:vote',b.dataset.vote);});
  $('voteStatus').textContent=myVote?'Seu voto já foi registrado. Aguardando os demais jogadores.':'Escolha uma pessoa para votar. Seu voto é definitivo.';
}
function renderResult(r,isHost){myVote=false;$('resultTitle').textContent=r.tied?'Empate!':r.expelledWasImpostor?'Impostor descoberto!':'O impostor escapou!';$('resultText').textContent=r.tied?'A votação terminou empatada. Ninguém foi eliminado.':`${r.expelledName} recebeu mais votos e ${r.expelledWasImpostor?'era':'não era'} impostor.`;$('resultWord').textContent=r.word;$('impostorNames').textContent='Impostor(es): '+r.impostors.join(', ');$('next').classList.toggle('hidden',!isHost);$('roundScores').innerHTML=(r.scoreChanges||[]).sort((a,b)=>b.score-a.score).map(p=>`<li><span>${escapeHtml(p.name)}</span><strong>${p.score} pts</strong></li>`).join('');}
socket.on('game:secret',d=>{myVote=false;$('roleIcon').textContent=d.role==='impostor'?'🕵️':'🧑';$('roleTitle').textContent=d.role==='impostor'?'Você é o IMPOSTOR':'Você é inocente';$('roleText').textContent=d.role==='impostor'?'Descubra a palavra sem deixar os outros perceberem que você não sabe qual é.':`Memorize sua palavra da categoria ${d.category}. Dê pistas sem falar a palavra diretamente.`;$('wordBox').classList.toggle('hidden',d.role==='impostor');$('word').textContent=d.word||'';show('secret');});
socket.on('timer:tick',d=>updateTimer(d.remainingSeconds));socket.on('timer:ended',()=>toast('Tempo de discussão encerrado! Finalizem a votação.'));
socket.on('game:error',toast);
const params=new URLSearchParams(location.search);if(params.get('room'))$('code').value=params.get('room').toUpperCase();
