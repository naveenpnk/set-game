const express = require('express');
const http = require('node:http');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const { Server } = require('socket.io');
const game = require('./gameLogic');

function createServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);
  const rooms = new Map();
  app.use(express.static(path.join(__dirname, 'public')));

  function newCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code;
    do {
      code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  function broadcast(room, event = 'room-updated', extra = {}) {
    io.to(room.code).emit(event, { ...game.publicRoom(room), ...extra });
  }

  function sendHands(room) {
    room.players.forEach(player => io.to(player.id).emit('card-updated', player.cards));
  }

  io.on('connection', socket => {
    function handle(event, action) {
      socket.on(event, (payload = {}) => {
        try {
          action(payload);
        } catch (error) {
          if (!(error instanceof Error)) {
            console.error('Unexpected game error:', error);
            socket.emit('error-message', 'Something went wrong. Please try again.');
            return;
          }
          if (error.constructor !== Error) console.error('Unexpected game error:', error);
          socket.emit('error-message', error.constructor === Error ? error.message : 'Something went wrong. Please try again.');
        }
      });
    }

    function getRoom(hostOnly = false) {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new Error('Room not found. Please create or join a room.');
      if (hostOnly && room.hostId !== socket.id) throw new Error('Only the host can do that.');
      return room;
    }

    function requireNewSession() {
      if (socket.data.roomCode) throw new Error('You have already joined a room in this tab.');
    }

    handle('create-room', () => {
      requireNewSession();
      const room = game.createRoom(newCode(), socket.id);
      rooms.set(room.code, room);
      socket.data.roomCode = room.code;
      socket.join(room.code);
      socket.emit('room-created', game.publicRoom(room));
    });

    handle('join-room', payload => {
      requireNewSession();
      if (!payload || typeof payload.code !== 'string' || typeof payload.name !== 'string') {
        throw new Error('Enter your name and a valid room code.');
      }
      const code = payload.code.trim().toUpperCase();
      const name = payload.name.trim();
      if (!/^[A-Z2-9]{6}$/.test(code) || name.length < 1 || name.length > 24) {
        throw new Error('Use a 6-character room code and a name of 1–24 characters.');
      }
      const room = rooms.get(code);
      if (!room) throw new Error('Room not found. Check the code with your host.');
      game.joinRoom(room, socket.id, name);
      socket.data.roomCode = room.code;
      socket.join(room.code);
      broadcast(room);
    });

    handle('start-game', payload => {
      const room = getRoom(true);
      game.startGame(room, payload);
      sendHands(room);
      broadcast(room, 'game-started');
    });

    handle('pass-card', payload => {
      const room = getRoom();
      if (!payload || typeof payload.cardId !== 'string') throw new Error('Select a card to pass.');
      game.passCard(room, socket.id, payload.cardId);
      sendHands(room);
      broadcast(room, room.status === 'finished' ? 'game-finished' : 'turn-updated');
    });

    handle('restart-game', () => {
      const room = getRoom(true);
      game.resetGame(room);
      sendHands(room);
      broadcast(room, 'game-restarted');
    });

    handle('end-game', () => {
      const room = getRoom(true);
      game.resetGame(room, 'ended');
      sendHands(room);
      broadcast(room, 'game-ended', { message: 'The host ended the game. Thanks for playing!' });
    });

    socket.on('disconnect', () => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return;
      if (room.hostId === socket.id) {
        game.resetGame(room, 'closed');
        sendHands(room);
        broadcast(room, 'game-ended', { message: 'The host disconnected. Join a new room to play again.' });
        io.in(room.code).socketsLeave(room.code);
        room.players.forEach(player => {
          const peer = io.sockets.sockets.get(player.id);
          if (peer) delete peer.data.roomCode;
        });
        rooms.delete(room.code);
        return;
      }
      const player = room.players.find(candidate => candidate.id === socket.id);
      room.players = room.players.filter(candidate => candidate.id !== socket.id);
      if (room.status === 'playing') {
        game.resetGame(room, 'ended');
        sendHands(room);
        broadcast(room, 'game-ended', {
          message: `${player.name} disconnected, so this round ended. The host can reset the lobby.`,
        });
      } else {
        broadcast(room);
      }
    });
  });

  return { app, server, io, rooms };
}

if (require.main === module) {
  const { server } = createServer();
  const port = process.env.PORT || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Fruit Loop is ready at http://localhost:${port}`);
    console.log('For colleagues, share this computer’s LAN address and allow the port through your firewall.');
  });
}

module.exports = { createServer };
