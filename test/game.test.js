const { test } = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const game = require('../gameLogic');
const { createServer } = require('../server');

function populatedRoom(count = 5) {
  const room = game.createRoom('ABC234', 'host');
  for (let i = 0; i < count; i++) game.joinRoom(room, `p${i}`, `Player ${i}`);
  return room;
}

function card(id, type) {
  return { id, type };
}

test('all supported modes deal exact hand sizes, preserve winning sets, and avoid initial wins', () => {
  for (const [handSize, matchCount] of [[3, 3], [4, 3], [4, 4]]) {
    for (let count = 5; count <= 10; count++) {
      for (let attempt = 0; attempt < 150; attempt++) {
        const room = populatedRoom(count);
        game.startGame(room, { handSize, matchCount });
        const cards = room.players.flatMap(player => player.cards);
        assert.equal(cards.length, count * handSize);
        assert.equal(new Set(cards.map(item => item.id)).size, count * handSize);
        for (const player of room.players) {
          assert.equal(player.cards.length, handSize);
          assert.deepEqual(game.matchingCards(player.cards, matchCount), []);
        }
        for (const type of game.FRUITS) {
          const copies = cards.filter(item => item.type === type).length;
          assert.equal(copies % handSize, 0);
          assert.ok(copies === 0 || copies >= matchCount);
        }
        assert.deepEqual(room.turnOrder, room.players.map(player => player.id));
      }
    }
  }
});

test('invalid rules do not change the lobby or deal cards', () => {
  const room = populatedRoom();
  for (const options of [null, [], '4', { handSize: 5 }, { matchCount: 2 },
    { handSize: 3, matchCount: 4 }, { handSize: '4', matchCount: 4 }]) {
    assert.throws(() => game.startGame(room, options), /Choose/);
    assert.equal(room.status, 'lobby');
    assert.equal(room.handSize, 3);
    assert.equal(room.matchCount, 3);
    room.players.forEach(player => assert.deepEqual(player.cards, []));
  }
});

test('4/4 does not finish at a triple and still allows an original card to be passed', () => {
  const room = populatedRoom();
  game.startGame(room, { handSize: 4, matchCount: 4 });
  room.players[0].cards = [card('a', 'apple'), card('b', 'banana'), card('c', 'mango'), card('d', 'orange')];
  room.players[1].cards = [card('e', 'apple'), card('f', 'apple'), card('g', 'grapes'), card('h', 'mango')];
  room.players[2].cards = [card('i', 'banana'), card('j', 'orange'), card('k', 'mango'), card('l', 'apple')];
  game.passCard(room, 'p0', 'a');
  assert.equal(room.status, 'playing');
  assert.equal(room.winner, null);
  assert.equal(room.players[0].cards.length, 3);
  assert.equal(room.players[1].cards.length, 5);
  game.passCard(room, 'p1', 'g');
  assert.equal(room.players[1].cards.length, 4);
  assert.equal(room.players[2].cards.length, 5);
  assert.equal(room.currentTurn, 2);
});

test('passes clockwise, allows any held card, and wraps the turn', () => {
  const room = populatedRoom();
  game.startGame(room);
  room.players.forEach((player, index) => {
    player.cards = [
      card(`${index}a`, 'apple'), card(`${index}b`, 'banana'), card(`${index}c`, 'orange'),
    ];
  });
  const initialIds = room.players.flatMap(player => player.cards.map(item => item.id)).sort();
  game.passCard(room, 'p0', '0a');
  assert.equal(room.players[0].cards.length, 2);
  assert.equal(room.players[1].cards.length, 4);
  assert.equal(room.currentTurn, 1);
  assert.throws(() => game.passCard(room, 'p0', '0b'), /not your turn/);
  assert.throws(() => game.passCard(room, 'p1', 'not-mine'), /Select a card/);
  // Pass an original card, not the apple just received.
  game.passCard(room, 'p1', '1b');
  assert.equal(room.players[1].cards.length, 3);
  assert.equal(room.players[2].cards.length, 4);
  game.passCard(room, 'p2', '2c');
  game.passCard(room, 'p3', '3a');
  game.passCard(room, 'p4', '4b');
  assert.equal(room.currentTurn, 0);
  assert.equal(room.players[0].cards.length, 3);
  assert.equal(room.status, 'playing');
  assert.deepEqual(room.players.flatMap(player => player.cards.map(item => item.id)).sort(), initialIds);
});

test('a recipient with three matches among four cards wins immediately and play stops', () => {
  const room = populatedRoom();
  game.startGame(room);
  room.players[0].cards = [card('a', 'apple'), card('b', 'banana'), card('c', 'mango')];
  room.players[1].cards = [card('d', 'apple'), card('e', 'apple'), card('f', 'grapes')];
  game.passCard(room, 'p0', 'a');
  assert.equal(room.status, 'finished');
  assert.deepEqual(room.winner, { id: 'p1', name: 'Player 1', cards: ['apple', 'apple', 'apple'] });
  assert.equal(room.players[1].cards.length, 4);
  assert.throws(() => game.passCard(room, 'p1', 'f'), /not in progress/);
  const publicState = game.publicRoom(room);
  assert.deepEqual(Object.keys(publicState.players[0]).sort(), ['id', 'name']);
  assert.equal(publicState.currentPlayerId, null);
});

function eventFrom(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, receive);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 3500);
    function receive(payload) {
      clearTimeout(timer);
      resolve(payload);
    }
    socket.once(event, receive);
  });
}

async function fixture(t) {
  const instance = createServer();
  const clients = [];
  t.after(async () => {
    clients.forEach(socket => socket.disconnect());
    await new Promise(resolve => instance.io.close(resolve));
  });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${instance.server.address().port}`;
  async function client() {
    const socket = connect(url, { forceNew: true, reconnection: false, transports: ['websocket'] });
    clients.push(socket);
    await eventFrom(socket, 'connect');
    return socket;
  }
  const host = await client();
  const created = eventFrom(host, 'room-created');
  host.emit('create-room');
  const state = await created;
  async function join(name) {
    const socket = await client();
    const joined = eventFrom(socket, 'room-updated');
    socket.emit('join-room', { code: state.code.toLowerCase(), name });
    await joined;
    return socket;
  }
  return { ...instance, host, client, join, code: state.code, url };
}

test('real rooms validate minimum, capacity, names, room codes, and host-only commands', async t => {
  const f = await fixture(t);
  assert.match(f.code, /^[A-Z2-9]{6}$/);
  const secondHost = await f.client();
  const created = eventFrom(secondHost, 'room-created');
  secondHost.emit('create-room');
  assert.notEqual((await created).code, f.code);

  let rejected = eventFrom(f.host, 'error-message');
  f.host.emit('start-game');
  assert.match(await rejected, /At least 5/);
  const first = await f.join('Alex');
  for (const command of ['start-game', 'restart-game', 'end-game']) {
    rejected = eventFrom(first, 'error-message');
    first.emit(command);
    assert.match(await rejected, /Only the host/);
  }
  const outsider = await f.client();
  rejected = eventFrom(outsider, 'error-message');
  outsider.emit('join-room', { code: f.code, name: 'alex' });
  assert.match(await rejected, /already in this room/);
  rejected = eventFrom(outsider, 'error-message');
  outsider.emit('join-room', { code: '!!!!!!', name: 'Nobody' });
  assert.match(await rejected, /6-character/);
  for (let i = 1; i < 10; i++) await f.join(`Seat ${i}`);
  rejected = eventFrom(outsider, 'error-message');
  outsider.emit('join-room', { code: f.code, name: 'Overflow' });
  assert.match(await rejected, /full/);
  assert.equal(f.rooms.get(f.code).players.length, 10);
  assert.equal((await fetch(f.url)).status, 200);
  assert.equal((await fetch(`${f.url}/host.html`)).status, 200);
  assert.equal((await fetch(`${f.url}/player.html`)).status, 200);
});

test('real clients receive only private hands, pass in order, see a winner, restart and end', async t => {
  const f = await fixture(t);
  const players = [];
  for (let i = 0; i < 5; i++) players.push(await f.join(`Seat ${i}`));
  const hands = players.map(() => []);
  const receivedHandEvents = players.map(() => []);
  let hostHandEvents = 0;
  f.host.on('card-updated', () => { hostHandEvents++; });
  players.forEach((socket, index) => socket.on('card-updated', hand => {
    hands[index] = hand;
    receivedHandEvents[index].push(hand);
  }));
  const started = [f.host, ...players].map(socket => eventFrom(socket, 'game-started'));
  f.host.emit('start-game');
  const states = await Promise.all(started);
  assert.equal(hostHandEvents, 0);
  states.forEach(state => {
    assert.equal(state.currentPlayerId, players[0].id);
    state.players.forEach(player => assert.deepEqual(Object.keys(player).sort(), ['id', 'name']));
  });
  hands.forEach(hand => assert.equal(hand.length, 3));
  assert.equal(new Set(hands.flat().map(item => item.id)).size, 15);
  const late = await f.client();
  let rejected = eventFrom(late, 'error-message');
  late.emit('join-room', { code: f.code, name: 'Late' });
  assert.match(await rejected, /already started/);

  rejected = eventFrom(players[2], 'error-message');
  players[2].emit('pass-card', { cardId: hands[2][0].id });
  assert.match(await rejected, /not your turn/);
  rejected = eventFrom(players[0], 'error-message');
  players[0].emit('pass-card', { cardId: hands[1][0].id });
  assert.match(await rejected, /Select a card/);

  // Arrange a known non-winning first pass, then a win on the next pass.
  const room = f.rooms.get(f.code);
  room.players[0].cards = [card('send-orange', 'orange'), card('a', 'banana'), card('b', 'mango')];
  room.players[1].cards = [card('send-apple', 'apple'), card('c', 'banana'), card('d', 'grapes')];
  room.players[2].cards = [card('e', 'apple'), card('f', 'apple'), card('g', 'mango')];
  const updated = eventFrom(f.host, 'turn-updated');
  players[0].emit('pass-card', { cardId: 'send-orange' });
  assert.equal((await updated).currentPlayerId, players[1].id);
  assert.equal(hands[0].length, 2);
  assert.equal(hands[1].length, 4);
  assert.ok(hands[1].some(item => item.id === 'send-orange'));

  const finished = [f.host, ...players].map(socket => eventFrom(socket, 'game-finished'));
  players[1].emit('pass-card', { cardId: 'send-apple' });
  (await Promise.all(finished)).forEach(state => {
    assert.equal(state.status, 'finished');
    assert.equal(state.winner.name, 'Seat 2');
    assert.deepEqual(state.winner.cards, ['apple', 'apple', 'apple']);
  });
  assert.equal(hostHandEvents, 0);
  receivedHandEvents.forEach((events, index) => {
    events.forEach(hand => {
      const otherInitialIds = receivedHandEvents.flatMap((other, otherIndex) =>
        otherIndex === index ? [] : other[0].map(item => item.id));
      // Only the first deal is compared here; subsequent hands intentionally contain passed cards.
      if (hand === events[0]) assert.ok(hand.every(item => !otherInitialIds.includes(item.id)));
    });
  });
  const reset = players.map(socket => eventFrom(socket, 'game-restarted'));
  f.host.emit('restart-game');
  (await Promise.all(reset)).forEach(state => {
    assert.equal(state.status, 'lobby');
    assert.equal(state.winner, null);
  });
  hands.forEach(hand => assert.deepEqual(hand, []));
  const restarted = eventFrom(f.host, 'game-started');
  f.host.emit('start-game');
  await restarted;
  const ended = [f.host, ...players].map(socket => eventFrom(socket, 'game-ended'));
  f.host.emit('end-game');
  (await Promise.all(ended)).forEach(state => assert.equal(state.status, 'ended'));
  hands.forEach(hand => assert.deepEqual(hand, []));
  rejected = eventFrom(players[0], 'error-message');
  players[0].emit('pass-card', { cardId: 'a' });
  assert.match(await rejected, /not in progress/);
});

test('disconnecting a player ends a round; resetting allows replacements; host departure deletes room', async t => {
  const f = await fixture(t);
  const players = [];
  for (let i = 0; i < 5; i++) players.push(await f.join(`Seat ${i}`));
  const started = eventFrom(f.host, 'game-started');
  f.host.emit('start-game');
  await started;
  const ended = eventFrom(f.host, 'game-ended');
  players[0].disconnect();
  const state = await ended;
  assert.equal(state.status, 'ended');
  assert.equal(state.players.length, 4);
  assert.match(state.message, /disconnected/);
  const reset = eventFrom(f.host, 'game-restarted');
  f.host.emit('restart-game');
  await reset;
  await f.join('Replacement');
  const closed = eventFrom(players[1], 'game-ended');
  f.host.disconnect();
  assert.equal((await closed).status, 'closed');
  assert.equal(f.rooms.size, 0);
});

for (const matchCount of [3, 4]) {
  test(`real clients use 4/${matchCount} rules, announce the exact winning set, and can change modes after reset`, async t => {
    const f = await fixture(t);
    const players = [];
    for (let i = 0; i < 5; i++) players.push(await f.join(`Seat ${i}`));
    const hands = players.map(() => []);
    players.forEach((socket, index) => socket.on('card-updated', hand => { hands[index] = hand; }));
    let rejected = eventFrom(f.host, 'error-message');
    f.host.emit('start-game', { handSize: 3, matchCount: 4 });
    assert.match(await rejected, /Choose/);
    assert.equal(f.rooms.get(f.code).status, 'lobby');
    const started = [f.host, ...players].map(socket => eventFrom(socket, 'game-started'));
    f.host.emit('start-game', { handSize: 4, matchCount });
    (await Promise.all(started)).forEach(state => {
      assert.equal(state.handSize, 4);
      assert.equal(state.matchCount, matchCount);
      state.players.forEach(player => assert.equal(player.cards, undefined));
    });
    hands.forEach(hand => assert.equal(hand.length, 4));
    rejected = eventFrom(f.host, 'error-message');
    f.host.emit('start-game', { handSize: 3, matchCount: 3 });
    assert.match(await rejected, /Reset/);
    const room = f.rooms.get(f.code);
    assert.equal(room.handSize, 4);
    assert.equal(room.matchCount, matchCount);
    room.players[0].cards = [card('a', 'apple'), card('b', 'banana'), card('c', 'mango'), card('d', 'orange')];
    room.players[1].cards = Array.from({ length: matchCount - 1 }, (_, index) => card(`apple-${index}`, 'apple'));
    while (room.players[1].cards.length < 4) {
      const index = room.players[1].cards.length;
      room.players[1].cards.push(card(`extra-${index}`, index === 2 ? 'orange' : 'grapes'));
    }
    const finished = [f.host, ...players].map(socket => eventFrom(socket, 'game-finished'));
    players[0].emit('pass-card', { cardId: 'a' });
    (await Promise.all(finished)).forEach(state => {
      assert.equal(state.winner.name, 'Seat 1');
      assert.deepEqual(state.winner.cards, Array(matchCount).fill('apple'));
    });
    assert.equal(hands[1].length, 5);
    const reset = eventFrom(f.host, 'game-restarted');
    f.host.emit('restart-game');
    const lobby = await reset;
    assert.equal(lobby.handSize, 4);
    assert.equal(lobby.matchCount, matchCount);
    const nextRound = [f.host, ...players].map(socket => eventFrom(socket, 'game-started'));
    f.host.emit('start-game', { handSize: 3, matchCount: 3 });
    const [state] = await Promise.all(nextRound);
    assert.equal(state.handSize, 3);
    assert.equal(state.matchCount, 3);
    hands.forEach(hand => assert.equal(hand.length, 3));
  });
}
