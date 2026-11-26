const { randomInt, randomUUID } = require('node:crypto');

const MIN_PLAYERS = 5;
const MAX_PLAYERS = 10;
const FRUITS = ['apple', 'banana', 'orange', 'mango', 'grapes', 'watermelon'];

function createRoom(code, hostId) {
  return {
    code, hostId, players: [], turnOrder: [], currentTurn: 0,
    status: 'lobby', winner: null, handSize: 3, matchCount: 3,
  };
}

function joinRoom(room, id, name) {
  if (room.status !== 'lobby') throw new Error('This game has already started. Wait for the host to reset it.');
  if (room.players.length >= MAX_PLAYERS) throw new Error('This room is full (10 players maximum).');
  if (room.players.some(player => player.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('That name is already in this room. Please choose another.');
  }
  room.players.push({ id, name, cards: [] });
}

function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function matchingCards(cards, matchCount = 3) {
  for (const type of FRUITS) {
    const matching = cards.filter(card => card.type === type);
    if (matching.length >= matchCount) return matching.slice(0, matchCount);
  }
  return [];
}

function distributeCards(room, handSize = room.handSize, matchCount = room.matchCount) {
  // Whole sets guarantee enough copies of each included fruit for the chosen target.
  const types = shuffle([...FRUITS]);
  const deck = room.players.flatMap((_, index) =>
    Array.from({ length: handSize }, () => ({ id: randomUUID(), type: types[index % types.length] }))
  );
  // Each swap breaks up an initial match without creating one in the receiving hand.
  shuffle(deck);
  for (let i = 0; i < deck.length; i += handSize) {
    let matching = matchingCards(deck.slice(i, i + handSize), matchCount);
    while (matching.length) {
      const type = matching[0].type;
      const source = deck.findIndex((card, index) => index >= i && index < i + handSize && card.type === type);
      const j = deck.findIndex((card, index) =>
        card.type !== type &&
        deck.slice(Math.floor(index / handSize) * handSize, Math.floor(index / handSize) * handSize + handSize)
          .filter(other => other.type === type).length < matchCount - 1
      );
      if (j === -1) throw new Error('Could not deal the cards. Please start again.');
      [deck[source], deck[j]] = [deck[j], deck[source]];
      matching = matchingCards(deck.slice(i, i + handSize), matchCount);
    }
  }
  room.players.forEach((player, index) => {
    player.cards = deck.slice(index * handSize, index * handSize + handSize);
  });
}

function startGame(room, options = {}) {
  if (room.status !== 'lobby') throw new Error('Reset the game before starting a new round.');
  if (room.players.length < MIN_PLAYERS) throw new Error('At least 5 players are needed to start.');
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('Choose valid round rules.');
  }
  const { handSize = room.handSize, matchCount = room.matchCount } = options;
  if (![3, 4].includes(handSize) || ![3, 4].includes(matchCount) || matchCount > handSize) {
    throw new Error('Choose 3 or 4 cards per player, and 3 or 4 to win (no more than the starting hand).');
  }
  distributeCards(room, handSize, matchCount);
  room.handSize = handSize;
  room.matchCount = matchCount;
  room.turnOrder = room.players.map(player => player.id);
  room.currentTurn = 0;
  room.winner = null;
  room.status = 'playing';
}

function passCard(room, playerId, cardId) {
  if (room.status !== 'playing') throw new Error('The game is not in progress.');
  if (room.turnOrder[room.currentTurn] !== playerId) throw new Error('It is not your turn.');
  const player = room.players.find(candidate => candidate.id === playerId);
  const index = player.cards.findIndex(card => card.id === cardId);
  if (index === -1) throw new Error('Select a card from your hand.');
  const nextTurn = (room.currentTurn + 1) % room.turnOrder.length;
  const receiver = room.players.find(candidate => candidate.id === room.turnOrder[nextTurn]);
  const [card] = player.cards.splice(index, 1);
  receiver.cards.push(card);
  room.currentTurn = nextTurn;
  const matching = matchingCards(receiver.cards, room.matchCount);
  if (matching.length) {
    room.status = 'finished';
    room.winner = { id: receiver.id, name: receiver.name, cards: matching.map(item => item.type) };
  }
}

function resetGame(room, status = 'lobby') {
  room.status = status;
  room.winner = null;
  room.currentTurn = 0;
  room.turnOrder = [];
  room.players.forEach(player => { player.cards = []; });
}

function publicRoom(room) {
  return {
    code: room.code,
    players: room.players.map(({ id, name }) => ({ id, name })),
    turnOrder: room.turnOrder,
    currentPlayerId: room.status === 'playing' ? room.turnOrder[room.currentTurn] : null,
    status: room.status,
    winner: room.winner,
    handSize: room.handSize,
    matchCount: room.matchCount,
  };
}

module.exports = {
  MIN_PLAYERS, MAX_PLAYERS, FRUITS, createRoom, joinRoom, distributeCards,
  matchingCards, startGame, passCard, resetGame, publicRoom,
};
