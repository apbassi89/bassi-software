// The dandelions: one as big as the sun, and small ones that come up between the keys.
// A plant goes from bud to flower to clock (the ball of seeds). A small one is gone after that;
// the big one starts again.

import { blowAway, dots, dropDot, HELD, letGo, takeDot } from './dots.js';
import { KEY_HEIGHT, keyB, keys } from './keyboard.js';
import { BLACK, erase, mark, marks, ORANGE, stamp } from './marks.js';
import { approach, between, clamp, cross, GOLDEN_ANGLE, lerp, normalize, smooth, steady } from './math.js';
import { world } from './world.js';

const MOST_PLANTS = 24;
const LIGHT = normalize([-0.55, 0.62, 0.56]); // where the light comes from: x right, y up, z towards you
const HEAD_TO_PIXELS = 1.2247;                // how much larger a ball looks than a key in this view

const SUN = {
  sun: true, seedInk: ORANGE, stemInk: ORANGE, leafSize: 0,
  facing: 0.2,        // how far the head turns towards you
  bend: 0.16,         // how far the wind bends the stem
  turning: 0.05,      // radians per second
  pace: 0.62,         // of growing, opening and closing
  dome: 0.16,         // how far the middle of the flower comes forward
  seedSize: 1.3, petalSize: 0.72, coreSize: 0.42, sepalSize: 0.16, threadWidth: 0.0021,
  stays: { bare: 1.1, bud: 0.8, flower: 6, closing: 1.1 },
};
const SMALL = {
  sun: false, seedInk: BLACK, stemInk: BLACK, leafSize: 0.75, z: 0.36, seeds: 150,
  facing: 0.55, bend: 1, turning: 0.04, pace: 1.3,
  dome: 0.66, seedSize: 0.92, petalSize: 1, coreSize: 1, sepalSize: 1, threadWidth: 0.0062,
  stays: { bare: 1.4, bud: 0.8, closing: 1.1 },
};
const AFTER = { bare: 'bud', bud: 'flower', flower: 'closing', closing: 'clock' };

export let plants = [];
export let sun = null;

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
  const count = n > 1000 ? Math.round(n / 11) : Math.round(n / 2.2);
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

function addPlant(kind, rest) {
  const plant = {
    ...kind,
    x: 0, y: 0, z: 0,                 // where the stem leaves the ground
    height: 1, radius: 0.4, lean: [0, 0],
    sway: [0, 0], swaySpeed: [0, 0], push: [0, 0],
    // Leaves are 137.5° apart. Starting here, none of them points straight up along the stem.
    leafAngle: (Math.random() < 0.5 ? 2.27 : -0.13) + steady(-0.14, 0.14),
    spin: steady(0, 6.28), random: steady(),
    stage: 'bud', since: world.time, stay: kind.stays.bud,
    // All of these run from 0 to 1, towards what the stage asks for.
    grown: 0, open: 0, petals: 0, puff: 0, bare: 0,
    dots: [],
    regrow: [],                       // places on the head that get a new seed, and when
    ...rest,
  };
  plants.push(plant);
  return plant;
}

export function plantSun(place) {
  sun = addPlant(SUN, { ...place, stage: 'clock', stay: Infinity });
  fill(sun);
}

// Moves the big one, after the window changed.
export function moveSun(place) {
  const { seeds } = sun;
  Object.assign(sun, place);
  if (seeds === sun.seeds) return;
  for (const i of sun.dots) if (!dots.promised[i]) dropDot(i);
  sun.dots = [];
  sun.regrow = [];
  fill(sun);
}

export function plantSmall(spot, stage = 'bud') {
  const [x, y, z = SMALL.z] = spot;
  if (promised.includes(spot)) promised.splice(promised.indexOf(spot), 1);
  if (plants.length >= MOST_PLANTS) return;
  const plant = addPlant(SMALL, { x, y, z, radius: steady(0.36, 0.48), stage });
  plant.stemWidth = world.view.unit * 0.034 + 1.1;
  plant.stay = stage === 'bud' ? SMALL.stays.bud : flowering();
  findRoom(plant);
  fill(plant);
}

function remove(plant) {
  for (const i of plant.dots) if (!dots.promised[i]) dropDot(i);
  plant.dots = [];
}

// Takes out all the small ones.
export function uproot() {
  for (const plant of plants) if (!plant.sun) remove(plant);
  plants = [sun];
  promised.length = 0;
}

const flowering = () => between(22, 60);

// Gives a plant all its dots, in no particular order.
function fill(plant) {
  const taken = new Set(plant.dots.map((i) => dots.place[i]));
  const free = [];
  for (let place = 0; place < plant.seeds; place++) if (!taken.has(place)) free.push(place);
  while (free.length) {
    const i = takeDot(HELD);
    if (i < 0) return;
    dots.place[i] = free.splice(Math.floor(Math.random() * free.length), 1)[0];
    plant.dots.push(i);
  }
}

const headOnScreen = (p) => world.view.toScreen(p.x + p.lean[0], p.y + p.lean[1], p.z + p.height);
const pixels = (plant) => plant.radius * HEAD_TO_PIXELS * world.view.unit;

// Tries heights and leans, and keeps the one that gives the head most room.
export function findRoom(plant) {
  const { view, width, headline, wide } = world;
  const [bx, by] = view.toScreen(...keyB.middle, KEY_HEIGHT);
  const radius = pixels(plant);
  const [, groundY] = view.toScreen(plant.x, plant.y, plant.z);
  const tallest = clamp((groundY - 12) / view.unit - plant.radius * 1.25, 0.45, 1.5);
  let best = -Infinity;
  for (let i = 0; i < 70; i++) {
    const height = steady(Math.min(0.6, tallest * 0.8), tallest);
    const lean = [steady(-0.275, 0.275) * height, steady(-0.275, 0.275) * height];
    const [x, y] = headOnScreen({ ...plant, height, lean });
    let room = 60;
    for (const other of plants) {
      if (other === plant) continue;
      const [ox, oy] = headOnScreen(other);
      room = Math.min(room, Math.hypot(x - ox, y - oy) - radius - pixels(other));
    }
    const outside = Math.max(0, radius - x, x + radius * 0.6 - width, radius - y) * 2;
    const overB = Math.max(0, view.unit * 0.62 + radius * 0.7 - Math.hypot(x - bx, y - by)) * 3;
    const overText = wide
      ? x - radius < headline.x + headline.size * 5.4 && y + radius > headline.top
      : y - radius < headline.bottom;
    const score = room - outside - overB - (overText ? 200 : 0) - Math.hypot(...lean) * 16 + steady(0, 6);
    if (score > best) {
      best = score;
      Object.assign(plant, { height, lean });
    }
  }
}

// Spots that seeds are on their way to.
const promised = [];
export const promiseSpot = (spot) => promised.push(spot);

// A free place for another small one: between two keys, away from the others, the sun, the B and the text.
export function findSpot() {
  const { view, width, height, headline, wide } = world;
  const [bx, by] = view.toScreen(...keyB.middle, KEY_HEIGHT);
  const [sunX, sunY] = headOnScreen(sun);
  const taken = [...promised, ...plants.filter((plant) => !plant.sun).map((plant) => [plant.x, plant.y])];
  let best = 0;
  let spot = null;
  for (let i = 0; i < 40; i++) {
    const key = keys[Math.floor(Math.random() * keys.length)];
    const [x, y] = view.toScreen(key.middle[0], key.y, KEY_HEIGHT);
    if (x < 40 || x > width - 40 || y < 130 || y > height - 30) continue;
    if (Math.hypot(x - sunX, y - sunY) < pixels(sun) + view.unit * 0.7) continue;
    if (Math.hypot(x - bx, y - by) < view.unit * 1.1) continue;
    if (wide ? x < headline.x + headline.size * 5.7 && y > headline.top - view.unit * 0.3 : y < headline.bottom + view.unit) continue;
    const distance = Math.min(4, ...taken.map(([tx, ty]) => Math.hypot(tx - key.middle[0], ty - key.y)));
    if (distance < 1.9) continue;
    const score = distance + Math.random();
    if (score > best) {
      best = score;
      spot = [key.middle[0], key.y];
    }
  }
  return spot;
}

/* ---------- wind ---------- */

const gusts = [];
export const gust = (power) => {
  gusts.push({ start: world.time, power });
  if (gusts.length > 6) gusts.shift();
};

// The wind at a plant. It always leans a little to the left, breathes, and gets a push from every gust.
function windAt(plant) {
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

function enter(plant, stage) {
  plant.stage = stage;
  plant.since = world.time;
  plant.stay = stage === 'clock' ? Infinity : stage === 'flower' && !plant.sun ? flowering() : plant.stays[stage];
  plant.regrow = [];
  if (stage !== 'bare' && stage !== 'gone') fill(plant);
}

function live(plant, dt) {
  const age = world.time - plant.since;
  if (plant.stage === 'clock' && !plant.dots.length && !plant.regrow.length) enter(plant, 'bare');
  else if (plant.stage === 'gone' && plant.grown < 0.03) remove(plant);
  else if (age > plant.stay && !(world.calm && plant.stage === 'flower' && !plant.sun)) {
    enter(plant, plant.stage === 'bare' && !plant.sun ? 'gone' : AFTER[plant.stage]);
  }

  // Seeds that left the big one grow back.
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
  const pace = world.calm ? 1000 : plant.pace;
  const move = (what, goal, rate) => { plant[what] = approach(plant[what], goal, rate * pace, dt); };
  const isFlower = stage === 'bud' || stage === 'flower' || (stage === 'closing' && age < 0.5);
  const isClock = stage === 'clock';
  move('grown', stage === 'gone' ? 0 : 1, stage === 'gone' ? 1.6 : 3.4);
  const standing = plant.grown > 0.55 ? 1 : 0;
  move('petals', isFlower ? standing : 0, stage === 'closing' ? 7 : 4.2);
  move('open', stage === 'flower' ? 1 : 0, 2.6);
  move('puff', isClock && plant.dots.length ? standing : 0, isClock ? 3.6 : 9);
  move('bare', isClock || stage === 'bare' || stage === 'gone' ? standing : 0, 4);

  // The stem is a spring, and the wind leans on it.
  const wind = windAt(plant);
  for (const k of [0, 1]) {
    const goal = wind[k] * plant.height * 0.55 * plant.bend;
    for (let step = 0; step < 2; step++) {
      plant.swaySpeed[k] += ((goal - plant.sway[k]) * 46 / (0.6 + plant.height * 0.5) - plant.swaySpeed[k] * 3.4) * dt / 2;
      plant.sway[k] = clamp(plant.sway[k] + plant.swaySpeed[k] * dt / 2, -1.1, 1.1);
    }
  }
  if (!world.calm) plant.spin += plant.turning * dt;
}

export function growPlants(dt) {
  for (const plant of plants) live(plant, dt);
  plants = plants
    .filter((plant) => plant.stage !== 'gone' || plant.grown >= 0.03)
    .sort((a, b) => a.x + a.y - b.x - b.y); // far to near
  for (const plant of plants) turnHead(plant);
}

// From the keyboard's directions to the screen's: x right, y up, z towards you.
const seen = ([x, y, z]) => [(x - y) * 0.70711, (x + y) * -0.40825 + z * 0.8165, (x + y + z) * 0.57735];

// Works out where the head is, how large it is on screen, and which way it faces.
// The stem is a curve through three points; its last stretch gives the direction.
function turnHead(plant) {
  const { x, y, z, height, grown } = plant;
  const [leanX, leanY] = [plant.lean[0] + plant.sway[0], plant.lean[1] + plant.sway[1]];
  const drop = (leanX * leanX + leanY * leanY) * 0.26 / Math.max(height, 0.5);
  const root = [x, y, z];
  const middle = [x + leanX * 0.12 * grown, y + leanY * 0.12 * grown, z + height * 0.62 * grown];
  const top = [x + leanX * grown, y + leanY * grown, z + (height - drop) * grown];
  const [screenX, screenY] = world.view.toScreen(...top);

  const along = seen(normalize([top[0] - middle[0], top[1] - middle[1], top[2] - middle[2] + 0.05]));
  const facing = normalize([along[0], along[1], along[2] + plant.facing]);
  const e = normalize(cross(Math.abs(facing[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], facing));
  const f = cross(facing, e);
  const [c, s] = [Math.cos(plant.spin), Math.sin(plant.spin)];
  plant.stem = [root, middle, top];
  plant.head = {
    x: screenX, y: screenY,
    radius: pixels(plant) * lerp(1, 0.86, Math.min(1, plant.petals)),
    facing,
    right: e.map((n, i) => n * c + f[i] * s),
    up: f.map((n, i) => n * c - e[i] * s),
  };
}

// Where a stem is, on screen, at a given height on screen.
export function stemAt(plant, screenY) {
  const [a, b, c] = plant.stem.map((p) => world.view.toScreen(...p));
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const on = (k) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * b[k] + t * t * c[k];
    if (on(1) <= screenY) return on(0);
  }
  return NaN;
}

/* ---------- giving up seeds ---------- */

export const isReady = (plant) => plant.stage === 'clock' && plant.puff > 0.5;
export const holds = (i) => dots.leaves[i] === Infinity;

export const plantUnder = (x, y) => plants.findLast((plant) => (
  isReady(plant) && Math.hypot(x - plant.head.x, y - plant.head.y) < plant.head.radius
));

// Everything goes. The big one does not grow anything back until it has flowered.
export function blowBare(plant, start = world.time, over = 0.7) {
  plant.blown = true;
  plant.regrow = [];
  for (const i of plant.dots) if (holds(i)) blowAway(i, -1, between(-0.7, 0.4), start + Math.random() * over);
}

// Seeds for a letter, from the side the wind is pulling at.
export function giveSeeds(count) {
  const { x, y, radius } = sun.head;
  const order = (i) => (dots.x[i] - x) / radius * 0.8 + (dots.y[i] - y) / radius * 0.45 + (i * 0.6180339 % 1) * 0.8;
  return sun.dots.filter(holds)
    .map((i) => [order(i), i])
    .sort((a, b) => b[0] - a[0])
    .slice(0, count)
    .map(([, i]) => i);
}

/* ---------- printing ---------- */

// Prints the head of a plant and notes which marks belong to it, plus the shadow it throws
// and the patch of keyboard it hides.
export function printPlant(plant) {
  plant.firstMark = marks.count;
  plant.shadow = plant.cover = null;
  if (plant.grown > 0.05) {
    const isClock = plant.stage === 'clock' || plant.stage === 'bare';
    printSepals(plant);
    if (isClock) printClock(plant);
    else printFlower(plant);
    lay(plant, isClock);
  }
  plant.lastMark = marks.count;
}

// The green leaves under the head: around a bud, flat under a flower, folded back under a clock.
function printSepals(plant) {
  const { x, y, radius, facing, right, up } = plant.head;
  const length = radius * lerp(0.62, 0.34, plant.bare) * Math.max(plant.petals, plant.bare) * plant.sepalSize;
  if (length < 1) return;
  const angle = lerp(lerp(0.42, 1.5, plant.open), 2.35, plant.bare);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const width = clamp(radius * 0.024, 0.6, 2.4);
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * 2 * Math.PI + plant.random * 6;
    const outX = right[0] * Math.cos(a) + up[0] * Math.sin(a);
    const outY = right[1] * Math.cos(a) + up[1] * Math.sin(a);
    mark(x + (outX * 0.09 - facing[0] * 0.05) * radius * plant.sepalSize, y - (outY * 0.09 - facing[1] * 0.05) * radius * plant.sepalSize, 0, plant.stemInk, {
      dx: (facing[0] * c + outX * s) * length, dy: -(facing[1] * c + outY * s) * length, width,
    });
  }
}

function printFlower(plant) {
  const { x, y, radius, facing, right, up } = plant.head;
  const { open, petals } = plant;
  const reach = radius * lerp(0.72, 1, open) * petals;

  // Bare paper inside the outer ring of petals, or the stem would show through.
  const rim = lerp(0.26, 1.58, open);
  const [across, rise] = [0.83 * reach * Math.sin(rim), 0.9 * reach * plant.dome * Math.cos(rim)];
  if (across > 1) {
    const tilt = Math.hypot(facing[0], facing[1]) || 1;
    erase(x + facing[0] * rise, y - facing[1] * rise, across, facing[0] / tilt, -facing[1] / tilt, facing[2]);
  }

  const places = disc(plant.seeds);
  const base = radius * 0.84 / Math.sqrt(plant.seeds) * plant.petalSize * petals;
  for (const i of plant.dots) {
    const [u, v, out] = places[dots.place[i]];
    const angle = lerp(0.1 + 0.16 * out, 0.16 + 1.42 * out, open);
    const length = reach * (0.5 + 0.4 * out);
    const forward = Math.cos(angle) * plant.dome * length;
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

// The big one is shaded like a setting sun, solid at the top; the small ones like a ball in the light.
function seedShade(plant, x, y, z) {
  if (plant.sun) {
    const down = clamp(0.5 - y * 0.5);
    const shade = down < 0.45 ? lerp(1.02, 0.8, down / 0.45) : lerp(0.8, 0.38, (down - 0.45) / 0.55);
    return z < 0 ? shade * 0.42 : shade;
  }
  const lit = Math.max(0, x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2]);
  return world.night ? 0.62 + 0.62 * lit : 1.18 - 0.5 * lit;
}

function printClock(plant) {
  const { x, y, radius, facing, right, up } = plant.head;
  const { puff, seedInk } = plant;
  if (!plant.sun && puff > 0.05) erase(x, y, radius * puff * 1.03 * Math.min(1, plant.dots.length / plant.seeds * 2));

  const places = ball(plant.seeds);
  const hasThread = threads(plant.seeds);
  const threadWidth = Math.max(0.3, radius * plant.threadWidth);
  const size = radius * plant.seedSize / Math.sqrt(plant.seeds) * puff;
  for (let n = plant.dots.length - 1; n >= 0; n--) {
    const i = plant.dots[n];
    const place = dots.place[i];
    const [u, v, w] = places[place];
    const dx = right[0] * u + up[0] * v + facing[0] * w;
    const dy = right[1] * u + up[1] * v + facing[1] * w;
    const dz = right[2] * u + up[2] * v + facing[2] * w;
    const age = clamp((world.time - dots.born[i]) / 0.7);
    const seed = size * (1 - (1 - age) ** 3) * (0.74 + 0.26 * dz) * seedShade(plant, dx, dy, dz);
    dots.x[i] = x + dx * radius * puff;
    dots.y[i] = y - dy * radius * puff;
    dots.size[i] = seed;
    dots.ink[i] = seedInk;
    if (dots.leaves[i] <= world.time) {
      letGo(i);
      plant.dots[n] = plant.dots.at(-1);
      plant.dots.pop();
      if (plant.sun && !plant.blown) plant.regrow.push([world.time + between(2.2, 4.6), place]);
      continue;
    }
    const thread = hasThread[place] ? radius * puff * 0.88 * age : 0;
    stamp(dots.x[i], dots.y[i], seed, seedInk, -dx * thread, dy * thread, thread ? threadWidth : 0, 0.3, 0, 0, 0, 1);
  }
  if (!plant.dots.length) plant.blown = false;

  const core = radius * 0.16 * plant.coreSize * Math.max(plant.bare, puff * 0.7);
  if (core > 0.5) mark(x, y, core, plant.stemInk);
}

function lay(plant, isClock) {
  const { x, y, radius, facing } = plant.head;
  const full = plant.dots.length / plant.seeds;
  const ground = plant.z > 0.1 ? KEY_HEIGHT : 0;
  const [, , top] = plant.stem;
  const above = top[2] - ground;
  const [shadowX, shadowY] = world.view.toScreen(top[0] + 0.62 * above, top[1] - 0.3 * above, ground);
  const size = isClock ? plant.puff * full : plant.petals * 0.9;
  if (radius * size > 1) plant.shadow = [shadowX, shadowY, radius * size, size];
  if (!isClock) {
    const across = radius * 0.98 * plant.petals;
    plant.cover = [x, y, across, across * Math.max(0.5, facing[2])];
  } else if (plant.puff > 0.02) {
    const across = radius * (plant.sun ? 1.07 : 1.08) * plant.puff * Math.min(1, full * 6);
    plant.cover = [x, y, across, across];
  }
}
