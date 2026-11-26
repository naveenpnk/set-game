let room = null;

function updateRuleOptions() {
  const handSize = Number(byId('hand-size').value);
  byId('match-count').querySelector('[value="4"]').disabled = handSize < 4;
  if (Number(byId('match-count').value) > handSize) byId('match-count').value = '3';
  byId('rules-summary').textContent = `${handSize} cards each · Match ${byId('match-count').value} to win`;
}

function renderHost(nextRoom) {
  const previousStatus = room?.status;
  room = nextRoom;
  if (previousStatus !== 'lobby' || room.status !== 'lobby') {
    byId('hand-size').value = String(room.handSize);
    byId('match-count').value = String(room.matchCount);
  }
  byId('hand-size').disabled = !connected || room.status !== 'lobby';
  byId('match-count').disabled = !connected || room.status !== 'lobby';
  updateRuleOptions();
  byId('room-code').textContent = room.code;
  byId('copy-code').disabled = !connected;
  byId('player-count').textContent = `${room.players.length} / 10 players`;
  byId('empty-players').hidden = room.players.length > 0;
  renderPlayers(room);
  renderWinner(room);
  const current = room.players.find(player => player.id === room.currentPlayerId);
  const headings = {
    lobby: room.players.length >= 5 ? 'Everyone in? Let’s play.' : `${Math.max(0, 5 - room.players.length)} more to get this party started`,
    playing: `${current?.name || 'Your teammate'}'s turn`,
    finished: `${room.winner?.name || 'A teammate'} made a match!`,
    ended: 'That’s a wrap. Another round?',
    closed: 'This room is closed.',
  };
  byId('turn-label').textContent = headings[room.status];
  byId('host-help').textContent = room.status === 'lobby'
    ? 'Start with 5–10 players. You can sit back and watch the swaps.'
    : 'Reset / Restart returns everyone to the lobby with fresh hands on the next start.';
  byId('start-game').disabled = !connected || room.status !== 'lobby' || room.players.length < 5;
  byId('restart-game').disabled = !connected || room.status === 'closed';
  byId('end-game').disabled = !connected || ['ended', 'closed'].includes(room.status);
}

socket.on('connect', () => socket.emit('create-room'));
['room-created', 'room-updated', 'game-started', 'turn-updated', 'game-finished', 'game-restarted', 'game-ended'].forEach(event => {
  socket.on(event, state => {
    renderHost(state);
    if (state.message) showNotice(state.message);
    else showNotice('');
  });
});

byId('hand-size').addEventListener('change', updateRuleOptions);
byId('match-count').addEventListener('change', updateRuleOptions);
byId('start-game').addEventListener('click', () => socket.emit('start-game', {
  handSize: Number(byId('hand-size').value),
  matchCount: Number(byId('match-count').value),
}));
byId('restart-game').addEventListener('click', () => {
  if (room.status !== 'playing' || window.confirm('Stop this round and return everyone to the lobby?')) {
    socket.emit('restart-game');
  }
});
byId('end-game').addEventListener('click', () => {
  if (window.confirm('End this game for everyone?')) socket.emit('end-game');
});
byId('copy-code').addEventListener('click', async () => {
  try {
    if (!navigator.clipboard) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(room.code);
    showNotice('Room code copied. Drop it in your team chat!');
  } catch {
    showNotice(`Clipboard access is unavailable here. Select and copy the code manually: ${room.code}`, true);
  }
});
