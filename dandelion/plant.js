// The dandelion. It goes from bud to flower to clock (the ball of seeds). Seeds that leave grow back,
// and once it is blown bare it starts again.

import { blowAway, dots, dropDot, HELD, letGo, takeDot } from './dots.js';
import { erase, mark, ORANGE, stamp } from './marks.js';
import { approach, between, clamp, cross, GOLDEN_ANGLE, lerp, normalize, smooth, steady } from './math.js';
import { world } from './world.js';

const HEAD_TO_PIXELS = 1.2247;  // how much larger a ball looks than a key in this view
const FACING = 0.2;             // how far the head turns towards you
const BEND = 0.16;              // how far the wind bends the stem
const TURNING = 0.05;           // radians per second
const PACE = 0.62;              // of growing, opening and closing
const DOME = 0.16;              // how far the middle of the flower comes forward
const SEED_SIZE = 1.3;
const PETAL_SIZE = 0.72;
const CORE_SIZE = 0.42;
const SEPAL_SIZE = 0.16;
const THREAD_WIDTH = 0.0021;
const STAYS = { bare: 1.1, bud: 0.8, flower: 6, closing: 1.1, clock: Infinity }; // seconds
const AFTER = { bare: 'bud', bud: 'flower', flower: 'closing', closing: 'clock' };

export const plant = {
  x: 0, y: 0,                       // where the stem leaves the ground
  height: 1, radius: 1, lean: [0, 0], stemWidth: 7, seeds: 0,
  sway: [0, 0], swaySpeed: [0, 0], push: [0, 0],
  spin: steady(0, 6.28), random: steady(),
  stage: 'clock', since: 0,
  // All of these run from 0 to 1, towards what the stage asks for.
  grown: 0, open: 0, petals: 0, puff: 0, bare: 0,
  dots: [],
  regrow: [],                       // places on the head that get a new seed, and when
  blown: false,                     // everything is on its way out
};

/* ---------- the pattern of seeds on a head ---------- */

const remember = (make) => {
  const made = new Map();
  return (n) => made.get(n) ?? made.set(n, make(n)).get(n);
};
// Seeds sit on a ball that is open at the bottom, where the stem comes in.
const LOWEST = 1.86;
const ballPoint = (i, n) => {
  const z = 1 - (i + 0.5) / n * LOWEST;
  const r = Math.sqrt(1 - z * z);
  return [Math.cos(i * GOLDEN_ANGLE) * r, Math.sin(i * GOLDEN_ANGLE) * r, z];
};
const ball = remember((n) => Array.from({ length: n }, (_, i) => ballPoint(i, n)));
// Petals fill a disc: the direction they point in, and how far out they are.
const disc = remember((n) => Array.from({ length: n }, (_, i) => [
  Math.cos(i * GOLDEN_ANGLE), Math.sin(i * GOLDEN_ANGLE), Math.sqrt((i + 0.5) / n),
]));
// Drawing every thread would fill the ball in. These are the seeds that show theirs, spread evenly.
const threads = remember((n) => {
  const shown = new Uint8Array(n);
  const count = Math.round(n / 11);
  const places = ball(n);
  for (let k = 0; k < count; k++) {
    const goal = ballPoint(k, count);
    let nearest = 0;
    let best = -1;
    places.forEach((p, i) => {
      const closeness = p[0] * goal[0] + p[1] * goal[1] + p[2] * goal[2];
      if (closeness > best) [best, nearest] = [closeness, i];
    });
    shown[nearest] = 1;
  }
  return shown;
});

/* ---------- planting ---------- */

// Puts it in its place, at the start and after the window changed.
export function place(where) {
  const { seeds } = plant;
  Object.assign(plant, where);
  if (seeds === plant.seeds) return;
  for (const i of plant.dots) dropDot(i);
  plant.dots = [];
  plant.regrow = [];
  plant.blown = false;
  fill();
}

// Gives it all its dots, in no particular order.
function fill() {
  const taken = new Set(plant.dots.map((i) => dots.place[i]));
  const free = [];
  for (let spot = 0; spot < plant.seeds; spot++) if (!taken.has(spot)) free.push(spot);
  while (free.length) {
    const i = takeDot(HELD);
    if (i < 0) return;
    dots.place[i] = free.splice(Math.floor(Math.random() * free.length), 1)[0];
    plant.dots.push(i);
  }
}

/* ---------- wind ---------- */

const gusts = [];
export const gust = (power) => {
  gusts.push({ start: world.time, power });
  if (gusts.length > 6) gusts.shift();
};

// The wind. It always leans a little to the left, breathes, and gets a push from every gust.
function windNow() {
  if (world.calm) return [0, 0];
  const { time } = world;
  const steadyWind = 0.13 + 0.1 * Math.sin(time * 0.31);
  let x = -steadyWind * 0.4 + 0.1 * Math.sin(time * 1.1 + plant.x * 0.7 + plant.random * 2);
  let y = steadyWind * 0.4 + 0.08 * Math.sin(time * 0.9 + plant.y * 0.8 + 2);
  for (const { start, power } of gusts) {
    const age = time - start - Math.max(0, 14 - (plant.x - plant.y)) * 0.012; // it comes from the right
    if (age <= 0) continue;
    const force = power * smooth(0, 0.25, age) * Math.exp(-Math.max(0, age - 0.25) * 1.64) * (1 + 0.35 * Math.sin(age * 17 + plant.random * 6));
    x -= 0.707 * force;
    y += 0.707 * force;
  }
  return [x + plant.push[0], y + plant.push[1]];
}

/* ---------- living ---------- */

function enter(stage) {
  plant.stage = stage;
  plant.since = world.time;
  plant.regrow = [];
  if (stage !== 'bare') fill();
}

function live(dt) {
  const age = world.time - plant.since;
  if (plant.stage === 'clock' && !plant.dots.length && !plant.regrow.length) enter('bare');
  else if (age > STAYS[plant.stage]) enter(AFTER[plant.stage]);

  // Seeds that left grow back.
  if (plant.stage === 'clock') {
    let delay = 0;
    plant.regrow = plant.regrow.filter(([when, place]) => {
      if (when > world.time) return true;
      const i = takeDot(HELD);
      if (i < 0) return true;
      dots.place[i] = place;
      dots.born[i] = world.time + delay;
      delay += 0.0004;
      plant.dots.push(i);
      return false;
    });
  }

  const { stage } = plant;
  const pace = world.calm ? 1000 : PACE;
  const move = (what, goal, rate) => { plant[what] = approach(plant[what], goal, rate * pace, dt); };
  const isFlower = stage === 'bud' || stage === 'flower' || (stage === 'closing' && age < 0.5);
  const isClock = stage === 'clock';
  move('grown', 1, 3.4);
  const standing = plant.grown > 0.55 ? 1 : 0;
  move('petals', isFlower ? standing : 0, stage === 'closing' ? 7 : 4.2);
  move('open', stage === 'flower' ? 1 : 0, 2.6);
  move('puff', isClock && plant.dots.length ? standing : 0, isClock ? 3.6 : 9);
  move('bare', isClock || stage === 'bare' ? standing : 0, 4);

  // The stem is a spring, and the wind leans on it.
  const wind = windNow();
  for (const k of [0, 1]) {
    const goal = wind[k] * plant.height * 0.55 * BEND;
    for (let step = 0; step < 2; step++) {
      plant.swaySpeed[k] += ((goal - plant.sway[k]) * 46 / (0.6 + plant.height * 0.5) - plant.swaySpeed[k] * 3.4) * dt / 2;
      plant.sway[k] = clamp(plant.sway[k] + plant.swaySpeed[k] * dt / 2, -1.1, 1.1);
    }
  }
  if (!world.calm) plant.spin += TURNING * dt;
}

export function grow(dt) {
  live(dt);
  turnHead();
}

// From the keyboard's directions to the screen's: x right, y up, z towards you.
const seen = ([x, y, z]) => [(x - y) * 0.70711, (x + y) * -0.40825 + z * 0.8165, (x + y + z) * 0.57735];

// Works out where the head is, how large it is on screen, and which way it faces.
// The stem is a curve through three points; its last stretch gives the direction.
function turnHead() {
  const { x, y, height, grown } = plant;
  const [leanX, leanY] = [plant.lean[0] + plant.sway[0], plant.lean[1] + plant.sway[1]];
  const drop = (leanX * leanX + leanY * leanY) * 0.26 / Math.max(height, 0.5);
  const root = [x, y, 0];
  const middle = [x + leanX * 0.12 * grown, y + leanY * 0.12 * grown, height * 0.62 * grown];
  const top = [x + leanX * grown, y + leanY * grown, (height - drop) * grown];
  const [screenX, screenY] = world.view.toScreen(...top);

  const along = seen(normalize([top[0] - middle[0], top[1] - middle[1], top[2] - middle[2] + 0.05]));
  const facing = normalize([along[0], along[1], along[2] + FACING]);
  const e = normalize(cross(Math.abs(facing[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], facing));
  const f = cross(facing, e);
  const [c, s] = [Math.cos(plant.spin), Math.sin(plant.spin)];
  plant.stem = [root, middle, top];
  plant.head = {
    x: screenX, y: screenY,
    radius: plant.radius * HEAD_TO_PIXELS * world.view.unit * lerp(1, 0.86, Math.min(1, plant.petals)),
    facing,
    right: e.map((n, i) => n * c + f[i] * s),
    up: f.map((n, i) => n * c - e[i] * s),
  };
}

// Where the stem is, on screen, at a given height on screen.
export function stemAt(screenY) {
  const [a, b, c] = plant.stem.map((p) => world.view.toScreen(...p));
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const on = (k) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * b[k] + t * t * c[k];
    if (on(1) <= screenY) return on(0);
  }
  return NaN;
}

/* ---------- giving up seeds ---------- */

export const isReady = () => plant.stage === 'clock' && plant.puff > 0.5;
export const holds = (i) => dots.leaves[i] === Infinity;

export const isAt = (x, y) => isReady() && Math.hypot(x - plant.head.x, y - plant.head.y) < plant.head.radius;

// Everything goes, and nothing grows back until it has flowered.
export function blowBare(start = world.time, over = 0.7) {
  plant.blown = true;
  plant.regrow = [];
  for (const i of plant.dots) if (holds(i)) blowAway(i, -1, between(-0.7, 0.4), start + Math.random() * over);
}

// The next seed to go: a large one from the front, on the side the wind is pulling at. Or undefined, if there is none.
export function looseSeed() {
  if (!isReady()) return undefined;
  const { x, y, radius } = plant.head;
  const large = radius * SEED_SIZE / Math.sqrt(plant.seeds) * 0.55;
  let most = -Infinity;
  let next;
  for (const i of plant.dots) {
    if (!holds(i) || dots.size[i] < large) continue;
    const pull = (dots.x[i] - x) / radius * 0.8 + (dots.y[i] - y) / radius * 0.45 + (i * 0.6180339 % 1) * 0.8;
    if (pull > most) [most, next] = [pull, i];
  }
  return next;
}

/* ---------- printing ---------- */

// Prints the head, and works out the shadow it throws and the patch of keyboard it hides.
export function print() {
  plant.shadow = plant.cover = null;
  if (plant.grown <= 0.05) return;
  const isClock = plant.stage === 'clock' || plant.stage === 'bare';
  printSepals();
  if (isClock) printClock();
  else printFlower();
  lay(isClock);
}

// The green leaves under the head: around a bud, flat under a flower, folded back under a clock.
function printSepals() {
  const { x, y, radius, facing, right, up } = plant.head;
  const length = radius * lerp(0.62, 0.34, plant.bare) * Math.max(plant.petals, plant.bare) * SEPAL_SIZE;
  if (length < 1) return;
  const angle = lerp(lerp(0.42, 1.5, plant.open), 2.35, plant.bare);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const width = clamp(radius * 0.024, 0.6, 2.4);
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * 2 * Math.PI + plant.random * 6;
    const outX = right[0] * Math.cos(a) + up[0] * Math.sin(a);
    const outY = right[1] * Math.cos(a) + up[1] * Math.sin(a);
    mark(x + (outX * 0.09 - facing[0] * 0.05) * radius * SEPAL_SIZE, y - (outY * 0.09 - facing[1] * 0.05) * radius * SEPAL_SIZE, 0, ORANGE, {
      dx: (facing[0] * c + outX * s) * length, dy: -(facing[1] * c + outY * s) * length, width,
    });
  }
}

function printFlower() {
  const { x, y, radius, facing, right, up } = plant.head;
  const { open, petals } = plant;
  const reach = radius * lerp(0.72, 1, open) * petals;

  // Bare paper inside the outer ring of petals, or the stem would show through.
  const rim = lerp(0.26, 1.58, open);
  const [across, rise] = [0.83 * reach * Math.sin(rim), 0.9 * reach * DOME * Math.cos(rim)];
  if (across > 1) {
    const tilt = Math.hypot(facing[0], facing[1]) || 1;
    erase(x + facing[0] * rise, y - facing[1] * rise, across, facing[0] / tilt, -facing[1] / tilt, facing[2]);
  }

  const places = disc(plant.seeds);
  const base = radius * 0.84 / Math.sqrt(plant.seeds) * PETAL_SIZE * petals;
  for (const i of plant.dots) {
    const [u, v, out] = places[dots.place[i]];
    const angle = lerp(0.1 + 0.16 * out, 0.16 + 1.42 * out, open);
    const length = reach * (0.5 + 0.4 * out);
    const forward = Math.cos(angle) * DOME * length;
    const sideways = Math.sin(angle) * length;
    const dx = right[0] * u + up[0] * v;
    const dy = right[1] * u + up[1] * v;
    const size = base * lerp(0.62, 1.06, out);
    const long = Math.max(0, out - 0.52) * 7 * base * (0.4 + 0.6 * open);
    dots.x[i] = x + facing[0] * forward + dx * sideways;
    dots.y[i] = y - facing[1] * forward - dy * sideways;
    dots.size[i] = size;
    dots.ink[i] = ORANGE;
    stamp(dots.x[i], dots.y[i], size, ORANGE, dx * long, -dy * long, long > 0.5 ? size * 0.92 : 0, 1, 0, 0, 0, 1);
  }
}

// Shaded like a setting sun, solid at the top. x is right, y up, z towards you.
function seedShade(y, z) {
  const down = clamp(0.5 - y * 0.5);
  const shade = down < 0.45 ? lerp(1.02, 0.8, down / 0.45) : lerp(0.8, 0.38, (down - 0.45) / 0.55);
  return z < 0 ? shade * 0.42 : shade;
}

function printClock() {
  const { x, y, radius, facing, right, up } = plant.head;
  const { puff } = plant;
  const places = ball(plant.seeds);
  const hasThread = threads(plant.seeds);
  const threadWidth = Math.max(0.3, radius * THREAD_WIDTH);
  const size = radius * SEED_SIZE / Math.sqrt(plant.seeds) * puff;
  for (let n = plant.dots.length - 1; n >= 0; n--) {
    const i = plant.dots[n];
    const place = dots.place[i];
    const [u, v, w] = places[place];
    const dx = right[0] * u + up[0] * v + facing[0] * w;
    const dy = right[1] * u + up[1] * v + facing[1] * w;
    const dz = right[2] * u + up[2] * v + facing[2] * w;
    const age = clamp((world.time - dots.born[i]) / 0.7);
    const seed = size * (1 - (1 - age) ** 3) * (0.74 + 0.26 * dz) * seedShade(dy, dz);
    dots.x[i] = x + dx * radius * puff;
    dots.y[i] = y - dy * radius * puff;
    dots.size[i] = seed;
    dots.ink[i] = ORANGE;
    if (dots.leaves[i] <= world.time) {
      letGo(i);
      plant.dots[n] = plant.dots.at(-1);
      plant.dots.pop();
      if (!plant.blown) plant.regrow.push([world.time + between(2.2, 4.6), place]);
      continue;
    }
    const thread = hasThread[place] ? radius * puff * 0.88 * age : 0;
    stamp(dots.x[i], dots.y[i], seed, ORANGE, -dx * thread, dy * thread, thread ? threadWidth : 0, 0.3, 0, 0, 0, 1);
  }
  if (!plant.dots.length) plant.blown = false;

  const core = radius * 0.16 * CORE_SIZE * Math.max(plant.bare, puff * 0.7);
  if (core > 0.5) mark(x, y, core, ORANGE);
}

function lay(isClock) {
  const { x, y, radius, facing } = plant.head;
  const full = plant.dots.length / plant.seeds;
  const [topX, topY, above] = plant.stem[2];
  const [shadowX, shadowY] = world.view.toScreen(topX + 0.62 * above, topY - 0.3 * above);
  const size = isClock ? plant.puff * full : plant.petals * 0.9;
  if (radius * size > 1) plant.shadow = [shadowX, shadowY, radius * size, size];
  if (!isClock) {
    const across = radius * 0.98 * plant.petals;
    plant.cover = [x, y, across, across * Math.max(0.5, facing[2])];
  } else if (plant.puff > 0.02) {
    const across = radius * 1.07 * plant.puff * Math.min(1, full * 6);
    plant.cover = [x, y, across, across];
  }
}
