// The keyboard: which keys there are, where they sit, and how they look from above at an angle.
// Distances are in key widths. x runs along a row, y from the back row to the front, z upwards.

// Each row lists [KeyboardEvent.code, width]; the width defaults to 1.
const ROWS = [
  ['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'PrintScreen', 'Insert', 'Delete'],
  ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', ['Backspace', 2], 'Home'],
  [['Tab', 1.5], 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', ['Backslash', 1.5], 'PageUp'],
  [['CapsLock', 1.75], 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote', ['Enter', 2.25], 'PageDown'],
  [['ShiftLeft', 2.25], 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', ['ShiftRight', 1.75], 'ArrowUp', 'End'],
  [['ControlLeft', 1.25], ['AltLeft', 1.25], ['MetaLeft', 1.25], ['Space', 6.25], 'MetaRight', 'AltRight', 'ControlRight', 'ArrowLeft', 'ArrowDown', 'ArrowRight'],
];
// The usual lighter keys: everything you type characters with.
const LIGHT = /^(Key|Digit|Space$|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|Backquote|F[5-8]$)/;
const PUNCTUATION = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Space: ' ',
};

const COLUMNS = 16;
const FUNCTION_ROW_GAP = 0.25;
export const KEY_HEIGHT = 0.4;
export const COS30 = Math.cos(Math.PI / 6);

const LIGHT_KEY = 0;
const DARK_KEY = 1;
const ORANGE_KEY = 2;

export const keys = [];
export const keyByCode = new Map();

ROWS.forEach((row, r) => {
  let x = 0;
  for (const entry of row) {
    const [code, width = 1] = [].concat(entry);
    const y = r + (r ? FUNCTION_ROW_GAP : 0);
    const key = {
      code, width, x, y, row: r,
      middle: [x + width / 2, y + 0.5],
      tone: code === 'KeyB' ? ORANGE_KEY : LIGHT.test(code) ? LIGHT_KEY : DARK_KEY,
      character: /^(Key|Digit)/.test(code) ? code.at(-1).toLowerCase() : PUNCTUATION[code] ?? '',
      held: false,
      depth: 0, // how far down it is: 0 is up, 1 is all the way down
      speed: 0,
    };
    keys.push(key);
    keyByCode.set(code, key);
    x += width;
  }
});
const DEPTH_OF_BOARD = ROWS.length + FUNCTION_ROW_GAP;
export const keyB = keyByCode.get('KeyB');

function keyAt(x, y) {
  if (x < 0 || y < 0 || x >= COLUMNS || y >= DEPTH_OF_BOARD) return null;
  const row = y < 1 + FUNCTION_ROW_GAP / 2 ? 0 : Math.floor(y - FUNCTION_ROW_GAP);
  return keys.find((key) => key.row === row && x >= key.x && x < key.x + key.width) ?? null;
}

// An isometric view. `unit` is the size of a key in pixels, and the B key lands on (bx, by).
export function createView(unit, bx, by) {
  const [kx, ky] = keyB.middle;
  const left = bx - (kx - ky) * COS30 * unit;
  const top = by - ((kx + ky) / 2 - KEY_HEIGHT) * unit;
  const view = {
    unit, left, top,
    toScreen: (x, y, z = 0) => [left + (x - y) * COS30 * unit, top + ((x + y) / 2 - z) * unit],
    toWorld(px, py, z = 0) {
      const difference = (px - left) / (COS30 * unit);
      const sum = 2 * ((py - top) / unit + z);
      return [(sum + difference) / 2, (sum - difference) / 2];
    },
    // The key under a point on screen. The nearest one wins, so look from the top down.
    keyUnder(px, py) {
      for (const z of [1, 0.66, 0.33, 0]) {
        const key = keyAt(...view.toWorld(px, py, z * KEY_HEIGHT));
        if (key) return key;
      }
      return null;
    },
  };
  return view;
}

// Keys travel on springs, with a little bounce. Returns whether any of them moved.
export function moveKeys(dt) {
  const steps = Math.ceil(dt / 0.006);
  const step = dt / steps;
  let moving = false;
  for (const key of keys) {
    const goal = key.held ? 1 : 0;
    if (!key.speed && key.depth === goal) continue;
    for (let i = 0; i < steps; i++) {
      key.speed += ((goal - key.depth) * 900 - key.speed * 28) * step;
      key.depth += key.speed * step;
    }
    if (Math.abs(key.speed) < 0.01 && Math.abs(goal - key.depth) < 0.002) {
      key.speed = 0;
      key.depth = goal;
    }
    moving = true;
  }
  return moving;
}
