const params = new URLSearchParams(location.search);
const playerName = (params.get('name') || '').trim();
const roomCode = (params.get('code') || '').trim().toUpperCase();
let room = null;
let cards = [];
let selectedId = null;
let pendingPass = false;

byId('player-name').textContent = playerName || 'teammate';
byId('room-code').textContent = roomCode || '------';

function isMyTurn() {
  return connected && room?.status === 'playing' && room.currentPlayerId === socket.id && !pendingPass;
}

function renderHand() {
  const myTurn = isMyTurn();
  byId('hand').replaceChildren(...cards.map(card => {
    const fruit = fruitInfo[card.type];
    const button = document.createElement('button');
    button.className = `fruit-card ${card.type}`;
    button.disabled = !myTurn;
    button.setAttribute('aria-label', fruit.name);
    button.setAttribute('aria-pressed', String(selectedId === card.id));
    button.classList.toggle('selected', selectedId === card.id);
    const corner = document.createElement('span');
    corner.className = 'card-corner';
    corner.textContent = fruit.name[0];
    const emoji = document.createElement('strong');
    emoji.textContent = fruit.emoji;
    const name = document.createElement('span');
    name.className = 'fruit-name';
    name.textContent = fruit.name;
    button.append(corner, emoji, name);
    button.addEventListener('click', () => {
      selectedId = card.id;
      renderHand();
    });
    return button;
  }));
  byId('pass-card').disabled = !myTurn || !selectedId;
  byId('pass-card').textContent = pendingPass ? 'Passing...' : 'Pass Card →';
}

function renderPlayer(nextRoom) {
  room = nextRoom;
  byId('round-rules').textContent = room.status === 'lobby'
    ? 'Your host chooses the round rules before starting.'
    : `${room.handSize} cards each · Match ${room.matchCount} to win`;
  byId('match-instructions').textContent = room.status === 'lobby'
    ? 'Keep your favorites. Pass any one card.'
    : `Keep your favorites. Pass any one card. Match ${room.matchCount} to win.`;
  selectedId = null;
  pendingPass = false;
  renderPlayers(room);
  renderWinner(room);
  const myTurn = isMyTurn();
  const current = room.players.find(player => player.id === room.currentPlayerId);
  const messages = {
    lobby: 'Waiting for Host to start the game...',
    playing: myTurn ? 'Your turn! Pick a card to pass →' : `${current?.name || 'A teammate'}'s turn. Hang tight!`,
    finished: 'That’s a match! A little applause for the winner.',
    ended: room.message || 'The game has ended. The host can reset the lobby.',
    closed: room.message || 'The host has left. Join a new room to play again.',
  };
  byId('turn-banner').textContent = messages[room.status];
  byId('turn-banner').classList.toggle('your-turn', myTurn);
  const index = room.players.findIndex(player => player.id === socket.id);
  byId('neighbors').hidden = room.status !== 'playing' || index < 0;
  if (index >= 0 && room.players.length > 1) {
    byId('previous-player').textContent = room.players[(index - 1 + room.players.length) % room.players.length].name;
    byId('next-player').textContent = room.players[(index + 1) % room.players.length].name;
  }
  byId('hand-help').textContent = room.status === 'playing'
    ? (myTurn ? 'Choose any card — it doesn’t have to be the one you just received.' : 'Your cards are safe. You can select one when it’s your turn.')
    : 'The host will take it from here.';
  if (['lobby', 'ended', 'closed'].includes(room.status)) cards = [];
  renderHand();
}

socket.on('connect', () => {
  if (!playerName || !/^[A-Z2-9]{6}$/.test(roomCode)) {
    showNotice('Enter your name and room code on the home page to join.', true);
    return;
  }
  socket.emit('join-room', { name: playerName, code: roomCode });
});
['room-updated', 'game-started', 'turn-updated', 'game-finished', 'game-restarted', 'game-ended'].forEach(event => {
  socket.on(event, state => {
    if (event === 'turn-updated' && pendingPass) playSound('pass');
    showNotice(state.message || '');
    renderPlayer(state);
  });
});
socket.on('card-updated', hand => {
  cards = hand;
  selectedId = null;
  renderHand();
});
socket.on('error-message', () => {
  pendingPass = false;
  renderHand();
});
byId('pass-card').addEventListener('click', () => {
  if (!isMyTurn() || !selectedId) return;
  const cardId = selectedId;
  pendingPass = true;
  renderHand();
  socket.emit('pass-card', { cardId });
});
