// The line of type: which letters it has, which dots they are made of, and how both come and go.

import { blowAway, dots, dropDot, FLYING, goRound, HELD, launch, moveDot, RESTING, takeDot } from './dots.js';
import { BLACK, erase } from './marks.js';
import { approach, between, bezier, clamp, smooth } from './math.js';
import { ORIGIN, pack, PICTURE, TYPE_SIZE } from './pack.js';
import { world } from './world.js';

const LONGEST = 18;            // letters in a line
const LETTER_SPACING = -0.055; // the same as in style.css, in units of the type size
const WORD_SPACING = 0.09;
const PERIOD = { x: 0.105, y: -0.076, radius: 0.0775 };

let letters = [];
let size = 0;       // the type gets smaller when a line is too long
let lineEnd = 0;
let periodAt = null; // follows the end of the line

const period = { x: -999, y: -999, radius: 10, start: Infinity, duration: 1, from: [0, 0], out: [0, 0], in: [0, 0] };

/* ---------- the shapes of the letters ---------- */

const context = (options) => document.createElement('canvas').getContext('2d', options);
const ruler = context();
const pen = context({ willReadFrequently: true });
let font = '';
let shapes = new Map(); // by character: { x, y, radius }, or null for a blank
let worker = null;

try {
  worker = new Worker(new URL('./pack.js', import.meta.url), { type: 'module' });
  worker.addEventListener('message', ({ data: { character, spacing, shape } }) => {
    if (spacing === dotSpacing() && !shapes.has(character)) shapes.set(character, shape);
  });
  worker.addEventListener('error', () => { worker = null; });
} catch {
  // Without a second thread the letters are packed when they are needed.
}

const dotSpacing = () => (world.wide ? 0.031 : 0.045) * TYPE_SIZE;

function picture(character) {
  pen.clearRect(0, 0, PICTURE, PICTURE);
  pen.font = `800 ${TYPE_SIZE}px ${font}`;
  pen.fillText(character, ...ORIGIN);
  return pen.getImageData(0, 0, PICTURE, PICTURE).data;
}

function shapeOf(character) {
  if (!shapes.has(character)) shapes.set(character, pack(picture(character), dotSpacing()));
  return shapes.get(character);
}

// Has the shapes of these characters made on the other thread, for later.
export function prepare(characters) {
  for (const character of new Set(characters)) {
    if (!worker || character === ' ' || shapes.has(character)) continue;
    const pixels = picture(character);
    worker.postMessage({ character, pixels, spacing: dotSpacing() }, [pixels.buffer]);
  }
}

export function useFont(family) {
  font = family;
  ruler.font = `800 200px ${font}`;
  pen.canvas.width = pen.canvas.height = PICTURE;
}

/* ---------- setting the line ---------- */

const widthOf = (text) => ruler.measureText(text).width / 200;

// Where every letter starts and where the line ends, in units of the type size.
function measure(text) {
  let extra = 0;
  const starts = [...text].map((character, i) => {
    const x = widthOf(text.slice(0, i + 1)) - widthOf(character) + extra;
    extra += LETTER_SPACING + (character === ' ' ? WORD_SPACING : 0);
    return x;
  });
  return { starts, end: widthOf(text) + extra };
}

// The middle of the gap between two words, on screen.
export function gapAfter(text, word) {
  const { starts } = measure(text);
  const before = ruler.measureText(text[word.length - 1]);
  const after = ruler.measureText(text[word.length + 1]);
  const left = starts[word.length - 1] + before.actualBoundingBoxRight / 200;
  const right = starts[word.length + 1] - after.actualBoundingBoxLeft / 200;
  return world.headline.x + (left + right) / 2 * world.headline.size;
}

// Puts the letters in their places. With a dt they glide there.
function setLine(dt = 0) {
  const { headline, width, wide } = world;
  const { starts, end } = measure(letters.map((letter) => letter.character).join(''));
  letters.forEach((letter, i) => { letter.x = starts[i]; });
  const room = wide ? Math.max(0.66 * width, headline.size * 5.7) : width - headline.x * 2 + 8;
  const fit = Math.min(headline.size, room / Math.max(end + 0.22, 0.5));
  const near = !dt || Math.abs(fit - size) < 0.05;
  size = near ? fit : approach(size, fit, 8, dt);
  lineEnd = end;
  periodAt = !dt || periodAt === null || Math.abs(periodAt - end) < 0.002 ? end : approach(periodAt, end, 7, dt);
}

// Call this after the window or the type size changed.
let wasWide = null;
export function resetLine() {
  if (wasWide !== null && wasWide !== world.wide) { // other dots for another size of type
    const text = letters.map((letter) => letter.character);
    for (const letter of letters) for (const i of letter.dots) if (dots.state[i] !== HELD) dropDot(i);
    letters = [];
    shapes = new Map();
    for (const character of text) add(character, { landed: true });
  }
  wasWide = world.wide;
  setLine();
}

/* ---------- coming and going ---------- */

export const length = () => letters.length;

// Adds a letter to the line and sends dots to form it. `flower` gives them up: { seeds, x, radius }.
// There are not enough seeds for everybody, so on the way each of them splits in two.
// Without a flower the dots blow in from outside.
export function add(character, { flower = null, start = world.time, spread = 0.55, duration = 1.35, landed = false } = {}) {
  const letter = { character, shape: character === ' ' ? null : shapeOf(character), x: 0, dots: [] };
  if (letters.length >= LONGEST || (character !== ' ' && !letter.shape)) return;
  letters.push(letter);
  if (!letter.shape) return;

  const count = letter.shape.x.length;
  const seeds = flower ? flower.seeds(Math.ceil(count / 2)) : [];
  const bend = Math.min(1, world.width / 1100);
  for (let n = 0; n < count; n++) {
    let i = seeds[n] ?? -1;
    let leaves = null;
    if (i < 0) {
      i = takeDot(FLYING);
      if (i < 0) break;
      if (seeds.length) {
        const twin = seeds[n % seeds.length];
        for (const field of ['x', 'y', 'size', 'ink']) dots[field][i] = dots[field][twin];
        leaves = dots.leaves[twin];
      } else {
        dots.x[i] = world.width + between(20, 400);
        dots.y[i] = between(-0.1, 0.6) * world.height;
        dots.size[i] = 2;
        dots.ink[i] = BLACK;
      }
    }
    dots.promised[i] = 1;
    letter.dots.push(i);
    if (landed) {
      dots.state[i] = RESTING;
      dots.start[i] = -9;
      continue;
    }
    const side = flower ? clamp((dots.x[i] - flower.x) / flower.radius, -1, 1) : 0;
    leaves ??= start + spread * (0.42 + 0.42 * side + 0.16 * Math.random());
    launch(i, leaves, duration * between(0.85, 1.35),
      [-between(60, 260) * bend, -between(-40, 190) * bend], [between(20, 260) * bend, -between(80, 280) * bend]);
  }
}

function blowApart(letter, dx, dy) {
  for (const i of letter.dots) {
    if (dots.state[i] === HELD) { // it never got here
      dots.promised[i] = 0;
      dots.leaves[i] = Infinity;
    } else {
      blowAway(i, dx, dy, world.time + Math.random() * 0.3);
    }
  }
}

export function removeLast() {
  const letter = letters.pop();
  if (letter) blowApart(letter, 1, -0.5);
}

export function clearLine() {
  for (const letter of letters) blowApart(letter, between(0.4, 1), between(-1, -0.3));
  letters = [];
}

// Letters lose their dots to the wind for a moment. `where` can limit that to some of them.
export function lift(dx, dy, power = 1, where = () => true) {
  for (const letter of letters) {
    for (const i of letter.dots) if (dots.state[i] === RESTING && where(dots.x[i], dots.y[i])) goRound(i, dx, dy, power);
  }
}

/* ---------- the period: one big orange seed that never comes apart ---------- */

export function flyPeriod(from, duration, delay = 0) {
  Object.assign(period, {
    from, duration: world.calm ? 0.01 : duration, start: world.calm ? 0 : world.time + delay,
    out: [between(-60, 60), -between(120, 220)], in: [between(20, 80), -between(120, 200)],
  });
}
export const isPeriodAt = (x, y) => Math.hypot(x - period.x, y - period.y) < period.radius * 1.8;
export const periodPlace = () => [period.x, period.y];

function movePeriod() {
  const { time, headline, calm } = world;
  if (time < period.start) return null;
  const t = clamp((time - period.start) / period.duration);
  const along = smooth(0, 1, t);
  const swing = Math.sin(Math.PI * t);
  const goal = [headline.x + (periodAt + PERIOD.x) * size, headline.y + PERIOD.y * size];
  const at = period.from.map((from, k) => bezier(from, from + period.out[k], goal[k] + period.in[k], goal[k], along));
  period.radius = PERIOD.radius * size;
  period.x = at[0] + (t < 1 ? Math.sin(time * 2.3) * 14 * swing : 0);
  period.y = at[1];
  const since = time - period.start - period.duration;
  const bounce = since > 0 && since < 0.8 && !calm ? 1 + 0.22 * Math.exp(-since * 6) * Math.cos(since * 22) : 1;
  return { swing: t < 1 ? swing : 0, bounce };
}

/* ---------- every frame ---------- */

// `stem` is where the big dandelion's stem crosses the line. Letters there get a thin edge of bare paper.
export function moveLetters(dt, pointer, stem, printPeriod) {
  setLine(dt);
  const { headline } = world;
  for (const letter of letters) {
    const { shape } = letter;
    if (!shape) continue;
    const left = headline.x + letter.x * size;
    const radius = shape.radius * size;
    if (stem > left - size * 0.1 && stem < left + size) {
      for (const i of letter.dots) if (dots.state[i] === RESTING) erase(dots.x[i], dots.y[i], radius + Math.max(1.5, size * 0.016));
    }
    letter.dots.forEach((i, n) => {
      if (dots.state[i] !== HELD) moveDot(i, left + shape.x[n] * size, headline.y + shape.y[n] * size, radius, BLACK, dt, pointer);
    });
  }
  const moved = movePeriod();
  if (moved) printPeriod(period, moved);
}

export const typeSize = () => size;
