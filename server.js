const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });
const PORT = Number(process.env.PORT || 3000);
const DISCONNECT_GRACE_MS = Math.max(15000, Number(process.env.DISCONNECT_GRACE_MS || 120000));
app.use(express.static('public'));

const BUILTIN_WORDS = {
  Animais: ['Girafa','Pinguim','Tubarão','Capivara','Coruja','Golfinho','Canguru','Polvo','Lobo','Tartaruga'],
  Comidas: ['Pizza','Sushi','Feijoada','Pipoca','Lasanha','Açaí','Panqueca','Brigadeiro','Pastel','Coxinha'],
  Objetos: ['Guarda-chuva','Relógio','Escova de dentes','Mochila','Lanterna','Travesseiro','Controle remoto','Óculos','Chave','Ventilador'],
  Lugares: ['Praia','Aeroporto','Biblioteca','Hospital','Parque','Cinema','Museu','Shopping','Escola','Restaurante'],
  Profissões: ['Bombeiro','Astronauta','Professor','Chef','Detetive','Piloto','Veterinário','Médico','Advogado','Jardineiro']
};
BUILTIN_WORDS.Aleatório = Object.values(BUILTIN_WORDS).flat();
const rooms = new Map();
const socketsByPlayer = new Map();
const makeId = () => crypto.randomBytes(24).toString('hex');
const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();
const cleanName = v => String(v || '').trim().replace(/[<>]/g, '').slice(0, 18);
const cleanWords = v => [...new Set(String(v || '').split(/[\n,;]+/).map(x => x.trim().replace(/[<>]/g, '').slice(0, 40)).filter(x => x.length >= 2))].slice(0, 100);

function publicRoom(room) {
  const now = Date.now();
  return {
    code: room.code, hostId: room.hostId, phase: room.phase, category: room.category,
    impostorCount: room.impostorCount, timerSeconds: room.timerSeconds,
    deadline: room.deadline, remainingSeconds: room.deadline ? Math.max(0, Math.ceil((room.deadline-now)/1000)) : 0,
    customWordCount: room.customWords.length, customWords: room.customWords, round: room.round, result: room.result,
    scores: [...room.players.values()].map(p => ({ id:p.id, name:p.name, score:p.score })),
    players: [...room.players.values()].map(p => ({ id:p.id, name:p.name, score:p.score, connected:p.connected, ready:p.ready, hasVoted:Object.hasOwn(room.votes,p.id) })),
    voteCount: Object.keys(room.votes).length
  };
}
function emitRoom(room) { io.to(room.code).emit('room:update', publicRoom(room)); }
function fail(socket, message) { socket.emit('game:error', message); }
function attachPlayer(socket, room, player) {
  player.connected = true; player.disconnectAt = null;
  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  player.disconnectTimer = null; player.socketId = socket.id;
  socketsByPlayer.set(player.id, socket.id);
  socket.data.playerId = player.id; socket.data.roomCode = room.code; socket.join(room.code);
}
function getContext(socket) {
  const room = rooms.get(socket.data.roomCode);
  const player = room?.players.get(socket.data.playerId);
  return room && player ? {room,player} : null;
}
function isHost(socket, room) { return !!room && room.hostId === socket.data.playerId; }
function emitSecret(room, player) {
  const role = room.roles[player.id]; if (!role) return;
  const socketId = socketsByPlayer.get(player.id); if (!socketId) return;
  io.to(socketId).emit('game:secret', { role, word:role==='impostor'?null:room.word, category:room.category, round:room.round });
}
function assignHost(room) { room.hostId = [...room.players.values()].find(p=>p.connected)?.id || null; }
function finishVoting(room) {
  const active = [...room.players.values()].filter(p=>p.connected && room.roles[p.id]);
  if (!active.length || !active.every(p=>Object.hasOwn(room.votes,p.id))) return false;
  const counts = {};
  Object.values(room.votes).forEach(id=>counts[id]=(counts[id]||0)+1);
  const max = Math.max(0,...Object.values(counts));
  const winners = Object.entries(counts).filter(([,n])=>n===max).map(([id])=>id);
  const tied = winners.length!==1;
  const expelledId = tied?null:winners[0];
  const expelledWasImpostor = !!expelledId && room.roles[expelledId]==='impostor';
  const impostorIds = Object.entries(room.roles).filter(([,r])=>r==='impostor').map(([id])=>id);
  // Pontuação individual: civil que vota em impostor +1; impostor que escapa +2.
  for (const [voter,target] of Object.entries(room.votes)) {
    const p=room.players.get(voter); if (p && room.roles[voter]==='civil' && room.roles[target]==='impostor') p.score += 1;
  }
  if (!expelledWasImpostor) for (const id of impostorIds) { const p=room.players.get(id); if(p) p.score += 2; }
  room.result = {
    tied, expelledId,
    expelledName: expelledId ? room.players.get(expelledId)?.name || 'Jogador desconectado' : null,
    expelledWasImpostor,
    impostors: impostorIds.map(id=>room.players.get(id)?.name || 'Jogador desconectado'),
    word:room.word, winner:expelledWasImpostor?'civil':'impostor',
    scoreChanges: [...room.players.values()].map(p=>({id:p.id,name:p.name,score:p.score}))
  };
  room.phase='result'; clearInterval(room.timerInterval); room.timerInterval=null; room.deadline=null;
  emitRoom(room); return true;
}
function removePlayer(room, playerId) {
  const p=room.players.get(playerId); if(!p) return;
  if(p.disconnectTimer) clearTimeout(p.disconnectTimer);
  const sid=socketsByPlayer.get(playerId); const s=sid && io.sockets.sockets.get(sid);
  if(s){s.leave(room.code);s.data.roomCode=null;s.data.playerId=null;}
  socketsByPlayer.delete(playerId); room.players.delete(playerId); delete room.roles[playerId]; delete room.votes[playerId];
  for(const [voter,target] of Object.entries(room.votes)) if(target===playerId) delete room.votes[voter];
  if(room.hostId===playerId) assignHost(room);
  if(!room.players.size){clearInterval(room.timerInterval);rooms.delete(room.code);return;}
  if(room.phase==='playing') finishVoting(room);
  emitRoom(room);
}
function stopTimer(room){ if(room.timerInterval) clearInterval(room.timerInterval); room.timerInterval=null; room.deadline=null; }
function startTimer(room){
  stopTimer(room); if(!room.timerSeconds) return;
  room.deadline=Date.now()+room.timerSeconds*1000;
  room.timerInterval=setInterval(()=>{
    const left=Math.max(0,Math.ceil((room.deadline-Date.now())/1000));
    io.to(room.code).emit('timer:tick',{remainingSeconds:left});
    if(left<=0){stopTimer(room);io.to(room.code).emit('timer:ended');emitRoom(room);}
  },1000);
  room.timerInterval.unref?.();
}
function resetRound(room){stopTimer(room);room.phase='lobby';room.word=null;room.roles={};room.votes={};room.result=null;for(const p of room.players.values())p.ready=false;}

io.on('connection', socket=>{
  socket.on('session:resume',({token,code}={})=>{
    token=String(token||'');code=String(code||'').trim().toUpperCase();
    if(!/^[a-f0-9]{48}$/.test(token)) return fail(socket,'Sessão inválida. Entre novamente na sala.');
    const room=rooms.get(code), player=room?.players.get(token);
    if(!room||!player) return socket.emit('session:missing');
    if(socket.data.roomCode && (socket.data.roomCode!==code || socket.data.playerId!==player.id)) return fail(socket,'Saia da sala atual antes de recuperar outra sessão.');
    const oldId=socketsByPlayer.get(player.id);
    if(oldId&&oldId!==socket.id){const old=io.sockets.sockets.get(oldId);if(old){old.data.roomCode=null;old.data.playerId=null;old.leave(code);}}
    attachPlayer(socket,room,player);socket.emit('session:resumed',{code,playerId:player.id});
    if(room.phase==='playing')emitSecret(room,player);emitRoom(room);
  });
  socket.on('room:create',({name,category='Aleatório',impostorCount=1,timerSeconds=90,customWords=''}={})=>{
    name=cleanName(name);if(!name)return fail(socket,'Digite um apelido.');if(socket.data.roomCode)return fail(socket,'Você já está em uma sala.');
    let code;do{code=makeCode();}while(rooms.has(code));const token=makeId();
    const player={id:token,name,connected:true,ready:false,score:0,socketId:socket.id,disconnectTimer:null};
    const room={code,hostId:token,players:new Map([[token,player]]),phase:'lobby',category:BUILTIN_WORDS[category]?category:'Aleatório',impostorCount:Math.max(1,Math.min(5,Number(impostorCount)||1)),timerSeconds:[0,60,90,120,180,300].includes(Number(timerSeconds))?Number(timerSeconds):90,customWords:cleanWords(customWords),word:null,roles:{},votes:{},result:null,round:0,deadline:null,timerInterval:null};
    rooms.set(code,room);attachPlayer(socket,room,player);socket.emit('room:joined',{code,playerId:token,token});emitRoom(room);
  });
  socket.on('room:join',({code,name}={})=>{
    code=String(code||'').trim().toUpperCase();name=cleanName(name);const room=rooms.get(code);
    if(!name)return fail(socket,'Digite um apelido.');if(!room)return fail(socket,'Sala não encontrada.');
    if(room.phase!=='lobby')return fail(socket,'A partida já começou. Aguarde a próxima rodada.');
    if(room.players.size>=20)return fail(socket,'A sala está cheia (máximo de 20 jogadores).');
    if([...room.players.values()].some(p=>p.name.toLowerCase()===name.toLowerCase()))return fail(socket,'Esse apelido já está em uso na sala.');
    if(socket.data.roomCode)return fail(socket,'Você já está em uma sala.');
    const token=makeId(),player={id:token,name,connected:true,ready:false,score:0,socketId:socket.id,disconnectTimer:null};
    room.players.set(token,player);attachPlayer(socket,room,player);socket.emit('room:joined',{code,playerId:token,token});emitRoom(room);
  });
  socket.on('room:settings',({category,impostorCount,timerSeconds,customWords}={})=>{
    const ctx=getContext(socket);if(!ctx)return;const {room}=ctx;if(!isHost(socket,room)||room.phase!=='lobby')return;
    if(BUILTIN_WORDS[category])room.category=category;
    if(impostorCount!==undefined)room.impostorCount=Math.max(1,Math.min(5,Number(impostorCount)||1));
    if(timerSeconds!==undefined&&[0,60,90,120,180,300].includes(Number(timerSeconds)))room.timerSeconds=Number(timerSeconds);
    if(customWords!==undefined)room.customWords=cleanWords(customWords);
    emitRoom(room);
  });
  socket.on('player:ready',ready=>{const c=getContext(socket);if(c&&c.room.phase==='lobby'){c.player.ready=!!ready;emitRoom(c.room);}});
  socket.on('game:start',()=>{
    const c=getContext(socket);if(!c)return;const {room}=c;if(!isHost(socket,room)||room.phase!=='lobby')return;
    const players=[...room.players.values()].filter(p=>p.connected);
    if(players.length<3)return fail(socket,'São necessários pelo menos 3 jogadores.');
    if(room.impostorCount>=players.length)return fail(socket,'A quantidade de impostores precisa ser menor que a de jogadores.');
    const pool=room.customWords.length?room.customWords:(room.category==='Personalizada'?[]:BUILTIN_WORDS[room.category]);
    if(!pool?.length)return fail(socket,'Adicione pelo menos uma palavra personalizada ou escolha outra categoria.');
    const shuffled=[...players];for(let i=shuffled.length-1;i>0;i--){const j=crypto.randomInt(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
    room.word=pool[crypto.randomInt(pool.length)];room.roles={};shuffled.forEach((p,i)=>room.roles[p.id]=i<room.impostorCount?'impostor':'civil');
    room.phase='playing';room.round++;room.votes={};room.result=null;players.forEach(p=>emitSecret(room,p));startTimer(room);emitRoom(room);
  });
  socket.on('game:vote',targetId=>{
    const c=getContext(socket);if(!c)return;const {room,player}=c;
    if(room.phase!=='playing')return;if(!room.players.has(targetId)||targetId===player.id||!room.roles[targetId])return;
    if(Object.hasOwn(room.votes,player.id))return fail(socket,'Seu voto já foi registrado.');
    room.votes[player.id]=targetId;finishVoting(room);emitRoom(room);
  });
  socket.on('player:kick',targetId=>{
    const c=getContext(socket);if(!c)return;const {room,player}=c;
    if(!isHost(socket,room)||room.phase!=='lobby')return fail(socket,'Só o anfitrião pode expulsar jogadores no lobby.');
    if(!room.players.has(targetId)||targetId===player.id)return;
    const target=room.players.get(targetId),sid=socketsByPlayer.get(targetId),s=sid&&io.sockets.sockets.get(sid);
    if(s){s.emit('room:kicked');s.leave(room.code);s.data.roomCode=null;s.data.playerId=null;}
    removePlayer(room,targetId);emitRoom(room);
  });
  socket.on('game:next',()=>{const c=getContext(socket);if(!c)return;const {room}=c;if(!isHost(socket,room)||room.phase!=='result')return;resetRound(room);emitRoom(room);});
  socket.on('room:leave',()=>{const c=getContext(socket);if(!c)return;removePlayer(c.room,c.player.id);socket.data.roomCode=null;socket.data.playerId=null;});
  socket.on('disconnect',()=>{
    const c=getContext(socket);if(!c)return;const {room,player}=c;
    if(socketsByPlayer.get(player.id)!==socket.id)return;
    player.connected=false;player.socketId=null;socketsByPlayer.delete(player.id);if(room.hostId===player.id)assignHost(room);
    player.disconnectAt=Date.now();player.disconnectTimer=setTimeout(()=>{const current=rooms.get(room.code);if(current?.players.get(player.id)?.connected===false)removePlayer(current,player.id);},DISCONNECT_GRACE_MS);player.disconnectTimer.unref?.();
    if(room.phase==='playing')finishVoting(room);emitRoom(room);
  });
});
server.listen(PORT,'0.0.0.0',()=>console.log(`Impostor Online rodando na porta ${PORT}`));
