// Draws the keyboard in isometric projection and presses its keys as you type.

// Each row lists [KeyboardEvent.code, width in key units]; width defaults to 1.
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

const UNIT = 27.4;       // distance between key centres
const ROW_GAP = 7;       // extra space below the function row
const KEY_HEIGHT = 11;

const COS = Math.cos(Math.PI / 6);
// x runs left to right along the keyboard, y from the back row to the front, z upwards.
const project = (x, y, z) => [(x - y) * COS, (x + y) / 2 - z];

// Corners of a horizontal rectangle, named by where they land on screen.
const corners = (x0, y0, x1, y1, z) => ({
  back: project(x0, y0, z),
  right: project(x1, y0, z),
  front: project(x1, y1, z),
  left: project(x0, y1, z),
});

const pt = (p) => p.map((n) => n.toFixed(2)).join(' ');
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const toward = (a, b, dist) => mix(a, b, dist / Math.hypot(b[0] - a[0], b[1] - a[1]));

// Closed path through the points, with each corner rounded by its radius.
function rounded(points, radii) {
  return points.map((p, i) => {
    const r = Array.isArray(radii) ? radii[i] : radii;
    const start = toward(p, points.at(i - 1), r);
    const end = toward(p, points[(i + 1) % points.length], r);
    return `${i ? 'L' : 'M'}${pt(start)}Q${pt(p)} ${pt(end)}`;
  }).join('') + 'Z';
}

// The three visible faces of a box that may taper towards the top.
function boxPaths(base, top, rBase, rTop) {
  const edge = toward(base.front, base.right, rBase);
  const nose = mix(mix(edge, base.front, 0.5), mix(base.front, toward(base.front, base.left, rBase), 0.5), 0.5);
  const rSide = Math.min(rTop, 2.5);
  return {
    body: rounded([top.back, top.right, base.right, base.front, base.left, top.left], [rTop, rSide, rBase, rBase, rBase, rSide]),
    side: `M${pt(toward(top.right, top.front, rSide))}Q${pt(top.right)} ${pt(toward(top.right, base.right, rSide))}`
      + `L${pt(toward(base.right, top.right, rBase))}Q${pt(base.right)} ${pt(toward(base.right, base.front, rBase))}`
      + `L${pt(edge)}Q${pt(mix(edge, base.front, 0.5))} ${pt(nose)}L${pt(top.front)}Z`,
    top: rounded([top.back, top.right, top.front, top.left], rTop),
  };
}

function el(name, attrs, parent) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

const svg = document.querySelector('.field svg');

// Keys, back to front so that nearer ones overlap.
const keys = new Map();
ROWS.forEach((row, r) => {
  const y = r * UNIT + (r ? ROW_GAP : 0);
  let x = 0;
  for (const entry of row) {
    const [code, units = 1] = [].concat(entry);
    const [x0, x1] = [x, x + units * UNIT];
    x = x1;
    const at = (inset, z) => corners(x0 + inset, y + inset, x1 - inset, y + UNIT - inset, z);
    const { body, side, top } = boxPaths(at(1.2, 0), at(3.2, KEY_HEIGHT), 4.5, 4.4);
    const tone = code === 'KeyB' ? 'accent' : LIGHT.test(code) ? 'light' : 'dark';
    const g = el('g', { class: `key ${tone}` }, svg);
    // The hit area stays put while the cap moves. Otherwise a key can dip out
    // from under the pointer, spring back up, and flicker.
    el('path', { class: 'hit', d: body }, g);
    const cap = el('g', { class: 'cap' }, g);
    el('path', { class: 'left', d: body }, cap);
    el('path', { class: 'right', d: side }, cap);
    const face = el('path', { class: 'top', d: top }, cap);
    if (code === 'KeyB') {
      const [cx, cy] = project((x0 + x1) / 2, y + UNIT / 2, KEY_HEIGHT);
      const [ax, ay] = project(1, 0, 0);
      const [bx, by] = project(0, 1, 0);
      el('path', {
        class: 'legend',
        transform: `matrix(${[ax, ay, bx, by, cx, cy].map((n) => n.toFixed(3)).join(' ')}) translate(-4.25 -7)`,
        d: 'M0 7H5a3.5 3.5 0 0 0 0-7H0V14H5a3.5 3.5 0 0 0 0-7',
      }, cap);
    }
    const key = { code, g, cap, face, units, x: (x0 + x1) / 2 / UNIT, y: y / UNIT };
    keys.set(code, key);
    g.addEventListener('pointerdown', (event) => {
      if (event.button === 0) press(key);
    });
  }
});

const box = svg.getBBox();
svg.setAttribute('viewBox', [box.x, box.y, box.width, box.height].map((n) => n.toFixed(1)).join(' '));

// A synthesized key click: a short burst of noise over a low thock.
let audio;
let noise;

function clickSound({ units }, isDown) {
  if (!audio) {
    audio = new AudioContext();
    noise = audio.createBuffer(1, audio.sampleRate * 0.03, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 4;
  }
  if (audio.state === 'suspended') audio.resume();
  const now = audio.currentTime;
  const pitch = (isDown ? 1 : 1.35) * (0.94 + Math.random() * 0.12) / units ** 0.25; // wider keys sound deeper
  const volume = isDown ? 0.3 : 0.12;

  const snap = new AudioBufferSourceNode(audio, { buffer: noise });
  const filter = new BiquadFilterNode(audio, { type: 'bandpass', frequency: 2600 * pitch, Q: 0.9 });
  const snapGain = new GainNode(audio, { gain: volume });
  snap.connect(filter).connect(snapGain).connect(audio.destination);
  snap.start(now);

  const thock = new OscillatorNode(audio, { type: 'triangle', frequency: 210 * pitch });
  const thockGain = new GainNode(audio, { gain: volume * 0.7 });
  thock.frequency.exponentialRampToValueAtTime(95 * pitch, now + 0.05);
  thockGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
  thock.connect(thockGain).connect(audio.destination);
  thock.start(now);
  thock.stop(now + 0.08);
}

// Lights the pressed key and sends a ripple out through its neighbours.
// The B key's ripple crosses the whole keyboard and carries the colour with it.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function ripple(source) {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  const isB = source.code === 'KeyB';
  const reach = isB ? 18 : 3.6;
  if (!isB) source.face.animate([{ fill: accent }, {}], { duration: 500, easing: 'ease-out' });
  if (reducedMotion.matches) return;
  for (const key of keys.values()) {
    const distance = Math.hypot(key.x - source.x, key.y - source.y);
    if (key === source || distance > reach) continue;
    const delay = distance * 38;
    const lift = (isB ? 7 : 5) * (1 - distance / (reach + 1));
    key.cap.animate(
      [{ transform: 'none' }, { transform: `translateY(${-lift}px)`, offset: 0.35 }, { transform: 'none' }],
      { duration: 340, delay, easing: 'ease-out' },
    );
    if (isB) key.face.animate([{}, { fill: accent, offset: 0.25 }, {}], { duration: 420, delay });
  }
}

const held = new Set();

function press(key) {
  if (held.has(key)) return;
  held.add(key);
  key.g.classList.add('down');
  clickSound(key, true);
  ripple(key);
}

function release(key) {
  if (!held.delete(key)) return;
  key.g.classList.remove('down');
  clickSound(key, false);
}

const releaseAll = () => held.forEach(release);

// Typing presses the matching key. Shortcuts such as Cmd+C stay quiet.
addEventListener('keydown', (event) => {
  const key = keys.get(event.code);
  if (key && !event.repeat && !event.metaKey && !event.ctrlKey) press(key);
});
addEventListener('keyup', (event) => {
  const key = keys.get(event.code);
  if (key) release(key);
});
addEventListener('pointerup', releaseAll);
addEventListener('pointercancel', releaseAll);
addEventListener('blur', releaseAll);
