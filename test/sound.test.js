const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

function soundPage() {
  const tones = [];
  function element() {
    return {
      textContent: '', hidden: false, disabled: false, listeners: {}, attributes: {},
      open: false, children: [], showCount: 0,
      classList: { toggle() {} },
      append() {},
      replaceChildren(...children) { this.children = children; },
      showModal() { this.open = true; this.showCount++; },
      close() { this.open = false; },
      contains(target) { return target === this; },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, listener) { this.listeners[name] = listener; },
    };
  }
  const elements = new Map();
  const events = {};
  const context = vm.createContext({
    io: () => ({ on() {} }),
    console,
    document: {
      createElement: element,
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
      },
      querySelector: () => ({ append(button) { elements.set('sound', button); } }),
      addEventListener(name, listener) { events[name] = listener; },
    },
    window: {
      matchMedia: () => ({ matches: true }),
      AudioContext: class {
        state = 'suspended';
        currentTime = 0;
        destination = {};
        async resume() { this.state = 'running'; }
        createOscillator() {
          const tone = { start: null, stop: null };
          tones.push(tone);
          return {
            frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
            connect() {}, disconnect() {},
            start(time) { tone.start = time; },
            stop(time) { tone.stop = time; },
          };
        }
        createGain() {
          return {
            gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
            connect() {}, disconnect() {},
          };
        }
      },
    },
  });
  vm.runInContext(readFileSync(join(__dirname, '..', 'public', 'common.js'), 'utf8'), context);
  return {
    tones, elements, events,
    run: source => vm.runInContext(source, context),
  };
}

test('sounds require activation, play briefly, and respect the tab mute toggle', async () => {
  const page = soundPage();
  page.run("playSound('pass')");
  assert.equal(page.tones.length, 0);
  await page.run('enableSound()');
  assert.equal(page.elements.get('sound').textContent, 'Sound: on');
  page.run("playSound('pass')");
  assert.equal(page.tones.length, 1);
  assert.ok(page.tones[0].stop > page.tones[0].start);
  assert.ok(page.tones[0].stop - page.tones[0].start < 0.2);
  page.elements.get('sound').listeners.click();
  page.run("playSound('pass'); playSound('win')");
  assert.equal(page.tones.length, 1);
  assert.equal(page.elements.get('sound').attributes['aria-pressed'], 'false');
  page.elements.get('sound').listeners.click();
  page.run("playSound('win')");
  assert.equal(page.tones.length, 5);
  assert.ok(page.tones[4].start > page.tones[1].start);
});

test('sound defaults to on and normal interaction unlocks it without enabling it separately', async () => {
  const page = soundPage();
  const button = page.elements.get('sound');
  assert.equal(button.textContent, 'Sound: on');
  assert.equal(button.attributes['aria-pressed'], 'true');
  await page.events.pointerdown({ target: {} });
  page.run("playSound('pass')");
  assert.equal(page.tones.length, 1);
});

test('muting before the first interaction stays muted until explicitly unmuted', async () => {
  const page = soundPage();
  const button = page.elements.get('sound');
  button.listeners.click();
  assert.equal(button.textContent, 'Sound: off');
  await page.events.pointerdown({ target: {} });
  await page.events.keydown({ target: {} });
  assert.equal(page.run('audioContext'), null);
  page.run("playSound('pass')");
  assert.equal(page.tones.length, 0);
  button.listeners.click();
  await Promise.resolve();
  page.run("playSound('pass')");
  assert.equal(page.tones.length, 1);
  assert.equal(button.textContent, 'Sound: on');
});

test('winner popup opens once, stays dismissed on updates, and resets for the next round', async () => {
  const page = soundPage();
  await page.run('enableSound()');
  const winner = "{ winner: { id: 'p1', name: 'Alex', cards: ['apple','apple','apple'] } }";
  page.run(`renderWinner(${winner}); renderWinner(${winner})`);
  assert.equal(page.tones.length, 4);
  const popup = page.elements.get('winner');
  assert.equal(popup.open, true);
  assert.equal(popup.showCount, 1);
  assert.equal(popup.children[0].textContent, 'Alex wins!');
  popup.children[3].listeners.click();
  assert.equal(popup.open, false);
  page.run(`renderWinner(${winner})`);
  assert.equal(popup.open, false);
  assert.equal(page.tones.length, 4);
  page.run(`renderWinner({winner:null}); renderWinner(${winner})`);
  assert.equal(page.tones.length, 8);
  assert.equal(popup.open, true);
  assert.equal(popup.showCount, 2);
  page.run('renderWinner({winner:null})');
  assert.equal(popup.open, false);
  assert.equal(popup.children.length, 0);
  page.run("renderWinner({winner:{id:'p2',name:'Taylor',cards:['mango','mango','mango','mango']}})");
  assert.equal(popup.children[1].textContent, '🥭 🥭 🥭 🥭');
  assert.match(popup.children[2].textContent, /^4 of a kind\./);
});
