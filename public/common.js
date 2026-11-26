/* Shared presentation helpers; the server remains the source of game state. */
const fruitInfo = {
  apple: { emoji: '🍎', name: 'Apple' },
  banana: { emoji: '🍌', name: 'Banana' },
  orange: { emoji: '🍊', name: 'Orange' },
  mango: { emoji: '🥭', name: 'Mango' },
  grapes: { emoji: '🍇', name: 'Grapes' },
  watermelon: { emoji: '🍉', name: 'Watermelon' },
};
const socket = io({ reconnection: false });
const byId = id => document.getElementById(id);
let connected = false;
let celebratedWinner = null;
let audioContext = null;
let soundMuted = false;
let soundUnavailable = false;
const soundButton = document.createElement('button');
soundButton.className = 'button secondary';
soundButton.type = 'button';
soundButton.title = 'Sound is on by default. Your browser may require a click or key press before audio can play. Click here to mute or unmute this tab.';
document.querySelector('.page-heading').append(soundButton);

function updateSoundButton() {
  soundButton.textContent = soundUnavailable ? 'Sound unavailable' : soundMuted ? 'Sound: off' : 'Sound: on';
  soundButton.setAttribute('aria-label', soundMuted ? 'Enable game sounds' : 'Mute game sounds');
  soundButton.setAttribute('aria-pressed', String(!soundMuted && !soundUnavailable));
}

updateSoundButton();

async function enableSound() {
  if (soundMuted || soundUnavailable) return;
  try {
    if (!audioContext) audioContext = new window.AudioContext();
    if (audioContext.state === 'suspended') await audioContext.resume();
    updateSoundButton();
  } catch (error) {
    soundUnavailable = true;
    soundButton.disabled = true;
    updateSoundButton();
    console.error('Game audio could not be enabled:', error);
    showNotice('Game sounds are unavailable in this browser. You can still play normally.', true);
  }
}

// Browsers require a gesture in each tab before they allow audio.
document.addEventListener('pointerdown', event => {
  if (!soundButton.contains(event.target)) enableSound();
});
document.addEventListener('keydown', event => {
  if (!soundButton.contains(event.target)) enableSound();
});
soundButton.addEventListener('click', () => {
  soundMuted = !soundMuted;
  updateSoundButton();
  if (!soundMuted) enableSound();
});

function playSound(kind) {
  if (soundMuted || soundUnavailable || audioContext?.state !== 'running') return;
  const notes = kind === 'win' ? [523.25, 659.25, 783.99, 1046.5] : [600];
  const now = audioContext.currentTime;
  notes.forEach((frequency, index) => {
    const start = now + index * 0.14;
    const duration = kind === 'win' ? 0.3 : 0.12;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    if (kind === 'pass') oscillator.frequency.exponentialRampToValueAtTime(330, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.06, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
  });
}

function showNotice(message, isError = false) {
  const element = byId('notice');
  element.textContent = message;
  element.classList.toggle('error', isError);
  element.hidden = !message;
}

function renderPlayers(room) {
  byId('players').replaceChildren(...room.players.map((player, index) => {
    const item = document.createElement('li');
    item.className = 'player-seat';
    if (player.id === room.currentPlayerId) item.classList.add('active-seat');
    const number = document.createElement('span');
    number.className = 'seat-number';
    number.textContent = String(index + 1).padStart(2, '0');
    const name = document.createElement('span');
    name.textContent = player.name + (player.id === socket.id ? ' (you)' : '');
    item.append(number, name);
    if (player.id === room.currentPlayerId) {
      const turn = document.createElement('span');
      turn.className = 'turn-dot';
      turn.textContent = '● Turn';
      item.append(turn);
    }
    return item;
  }));
  const labels = { lobby: 'In the lobby', playing: 'In the loop', finished: 'We have a winner!', ended: 'Round ended', closed: 'Room closed' };
  byId('status').textContent = labels[room.status] || room.status;
}

function renderWinner(room) {
  const panel = byId('winner');
  if (!room.winner) {
    celebratedWinner = null;
    if (panel.open) panel.close();
    panel.replaceChildren();
    return;
  }
  if (celebratedWinner === room.winner.id) return;
  const title = document.createElement('h2');
  title.id = 'winner-title';
  title.textContent = `${room.winner.name} wins!`;
  const cards = document.createElement('div');
  cards.className = 'winning-fruit';
  cards.textContent = room.winner.cards.map(type => fruitInfo[type].emoji).join(' ');
  const description = document.createElement('p');
  description.id = 'winner-description';
  description.textContent = `${room.winner.cards.length} of a kind. All the bragging rights. The host can reset for another round.`;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'button primary winner-close';
  closeButton.textContent = 'Back to the table';
  closeButton.autofocus = true;
  closeButton.addEventListener('click', () => panel.close());
  panel.replaceChildren(title, cards, description, closeButton);
  celebratedWinner = room.winner.id;
  panel.showModal();
  playSound('win');
  confetti();
}

function confetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#e78d45', '#37634a', '#edbf47', '#be7d95', '#83af93'];
  const container = document.createElement('div');
  container.className = 'confetti';
  container.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 65; i++) {
    const piece = document.createElement('i');
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.8}s`;
    piece.style.animationDuration = `${2 + Math.random() * 1.5}s`;
    container.append(piece);
  }
  byId('winner').append(container);
  setTimeout(() => container.remove(), 4500);
}

socket.on('connect', () => { connected = true; });
socket.on('error-message', message => showNotice(message, true));
socket.on('connect_error', () => showNotice('Cannot reach the game server. Check your connection, then reload this page.', true));
socket.on('disconnect', () => {
  connected = false;
  document.querySelectorAll('button:not(.winner-close)').forEach(button => { button.disabled = true; });
  document.querySelectorAll('select').forEach(select => { select.disabled = true; });
  showNotice('Disconnected from the server. Reload to create or join a room again.', true);
});
