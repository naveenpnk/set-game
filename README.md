# Fruit Loop

A lightweight card-swapping game for 5–10 colleagues, plus a non-playing host.
Built with HTML, CSS, vanilla JavaScript, Express, Socket.IO, and in-memory state.

## Run locally

Install Node.js 20 or later, then run in this folder:

```sh
npm install
npm start
```

Open **http://localhost:3000**. Create a game, share its six-character room code,
and have players join from the home page. Keep the host tab open.

### Play across laptops

1. Connect the laptops to the same reachable network.
2. On the host computer, run `ipconfig` in PowerShell and find the active network
   adapter's IPv4 address (for example, `192.168.1.25`).
3. If prompted, allow Node.js through Windows Firewall on your trusted private network.
4. Share **http://192.168.1.25:3000** (using your actual IP) and the room code in Teams.
   Players must use that address, not `localhost`.

Guest Wi-Fi, VPNs, or corporate networks may block direct laptop connections.
In that case use an approved reachable Node.js hosting service. One Node process
must serve all players; there is no shared storage between server instances.
Use your organization's deployment and network policies rather than disabling a firewall.

The server listens on all interfaces. To change the port in PowerShell:

```powershell
$env:PORT=4000
npm start
```

## How to play

- The host is not a player. Open another tab and join by name if you also want to play.
- Players join in clockwise seat order. Names must be unique within the room.
- The host starts with 5–10 players. Nobody can join a running or completed round.
- Before starting, the host chooses **Cards per player** (3 or 4) and **Matching cards
  to win** (3 or 4, no more than the starting hand size). Supported modes are **3/3**,
  **4/3**, and **4/4**; the default is 3/3.
- Each player gets exactly the selected number of private cards. Initial winning
  hands are avoided. Rules are locked during play and shown on player screens.
- The first seat passes any one card to the next seat. Only the current seat can pass.
- The recipient checks for the chosen matching count immediately, then gets the next turn.
  They can pass any card, including a card they already held.
- **Hand sizes follow the requested passing sequence:** with a starting hand of N cards,
  the first player has N−1 after passing; the recipient temporarily has N+1.
  After a full lap, the first player receives their Nth card and passes again.
  For example, 4-card modes temporarily give the next player five cards.
- The first recipient with the target number of matching cards wins, even with an
  extra non-matching card. All screens see their name and the winning 3 or 4 fruits
  in a centered popup, but never anyone else's complete hand.
  Dismiss it with **Back to the table** or Escape. Resetting or ending the round
  also closes the popup automatically.
- **Reset / Restart** stops the round, clears hands, and returns everyone to the lobby.
  Players can join again; the host may change the rules and clicks **Start Game**
  for a fresh deal. Previously selected rules are retained until changed.
- **End Game** stops play. The host can reset afterward.
- Sound is **on by default** in every game tab; there is no separate enable step.
  Browsers may require your first click or key press before audio can play.
  A successful pass plays a soft swoosh in the passing player's
  tab; a win plays a short chime on every sound-enabled host/player screen.
  A winning pass plays the victory chime instead of the swoosh.
  Use **Sound: on / off** to mute or unmute each tab independently.
  Browser autoplay rules may keep untouched or suspended tabs silent.

The deck contains one starting-hand-sized fruit set per player, distributed across the six fruit
types, then shuffled. For five players, five randomly selected fruit types are used;
with six or more, all six types appear. Every included type has enough copies for
the selected matching target, including four-of-a-kind in 4/4 mode.
Seat order is retained across resets.

## Disconnects and limitations

- A player leaving the lobby is removed. A player disconnecting during a round ends
  that round, so the host can reset with the remaining players or invite replacements.
- If the host closes or refreshes their tab, the room closes and is deleted.
- There is no reconnect identity or automatic hand recovery. Reloading a player tab
  leaves the old seat; join again from the home page when the room is in the lobby.
- Server restarts erase every room. There is no database or login.
- Clipboard access can be blocked on plain HTTP LAN addresses; manually copy the
  selectable room code if needed.
- The interface uses optional Google Fonts with system-font fallbacks. Game functionality
  needs no external services and works without internet access on the local network.
- This is a friendly-team activity, not a public competitive service. Room codes are
  invitations, not passwords. The server still validates host permissions, turn ownership,
  room capacity, and card ownership.

## Files and modification

- `server.js`: Express server, Socket.IO events, room membership and disconnects.
- `gameLogic.js`: dealing, turn order, matching, state resets, public room projection.
- `public/index.html`: create/join landing page.
- `public/host.html`, `public/host.js`: host dashboard and controls.
- `public/player.html`, `public/player.js`: private hand and card passing.
- `public/common.js`: shared display helpers and connection notifications.
- `public/style.css`: responsive layout, fruit cards, and confetti.
- `test/`: rule tests and real Socket.IO integration tests.

Client events: `create-room`, `join-room`, `start-game`, `pass-card`, `restart-game`,
`end-game`. Server events: `room-created`, `room-updated`, `game-started`,
`turn-updated`, `card-updated`, `game-finished`, `game-restarted`, `game-ended`,
`error-message`.

The host sends `{ handSize, matchCount }` with `start-game`. The server validates
the rules and includes them in public room updates; only the host can start a round.

## Tests

```sh
npm test
```

Tests use Node's built-in test runner and actual Socket.IO clients on an ephemeral
local port. For a manual team test, open a host tab and five player tabs, start,
pass a card around the circle, then try resetting and ending the round.
