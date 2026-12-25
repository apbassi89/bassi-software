// Every loose dot on the page. Petals, seeds and the pieces of a letter are all the same dots:
// they are held by the flower and fly off, or gather out of the paper and rest in a word.

import { stamp } from './marks.js';
import { between, bezier, clamp, lerp, smooth } from './math.js';
import { world } from './world.js';

const MOST = 20000;
const numbers = () => new Float32Array(MOST);

// What a dot is doing.
const FREE = 0;
export const HELD = 1;    // by the flower, which decides where it is
export const FLYING = 2;  // on its way to a place in a letter
export const RESTING = 3; // in a letter
const LEAVING = 4;        // on its way out of the picture

export const dots = {
  state: new Uint8Array(MOST),
  place: new Uint16Array(MOST),   // which spot on the flower it has
  plain: new Uint8Array(MOST),    // 1 if it flies without a tuft
  grow: numbers(),                // how much larger it is in the air than on the flower
  x: numbers(), y: numbers(), size: numbers(), ink: numbers(),
  born: numbers(),
  leaves: numbers(),              // when it will let go of its flower
  luck: numbers(),                // 0 to 1, so that no two dots move alike
  // A flight: when, from where, to where, and how the path bends on the way out and on the way in.
  start: numbers(), duration: numbers(),
  fromX: numbers(), fromY: numbers(), fromSize: numbers(), fromInk: numbers(),
  toX: numbers(), toY: numbers(),
  outX: numbers(), outY: numbers(), inX: numbers(), inY: numbers(),
  // How far the pointer has pushed it aside, and how fast it is moving because of that.
  pushedX: numbers(), pushedY: numbers(), speedX: numbers(), speedY: numbers(),
};
const spare = Array.from({ length: MOST }, (_, i) => MOST - 1 - i);
const leaving = [];

export const inTheAir = () => leaving.length;

// Returns the number of a new dot, or -1 if there are none left.
export function takeDot(state = HELD) {
  const i = spare.pop() ?? -1;
  if (i < 0) return i;
  dots.state[i] = state;
  dots.plain[i] = 0;
  dots.grow[i] = 1;
  dots.born[i] = -9;
  dots.leaves[i] = Infinity;
  dots.luck[i] = Math.random();
  dots.pushedX[i] = dots.pushedY[i] = dots.speedX[i] = dots.speedY[i] = 0;
  return i;
}

export function dropDot(i) {
  dots.state[i] = FREE;
  spare.push(i);
}

// Sends a dot on its way. One that sits on a flower waits for `start`, and lets go then (see letGo).
export function launch(i, start, duration, [outX, outY], [inX, inY]) {
  dots.duration[i] = world.calm ? 0.01 : duration;
  dots.outX[i] = outX;
  dots.outY[i] = outY;
  dots.inX[i] = inX;
  dots.inY[i] = inY;
  if (dots.state[i] === HELD) dots.leaves[i] = world.calm ? world.time : start;
  else takeOff(i, world.calm ? world.time : start);
}

function takeOff(i, start) {
  dots.start[i] = start;
  dots.fromX[i] = dots.x[i];
  dots.fromY[i] = dots.y[i];
  dots.fromSize[i] = dots.size[i];
  dots.fromInk[i] = dots.ink[i];
}

// The flower calls this when one of its dots is due to leave.
export function letGo(i) {
  dots.leaves[i] = Infinity;
  takeOff(i, world.time);
  depart(i);
}

function depart(i) {
  dots.state[i] = LEAVING;
  leaving.push(i);
}

// Blows a dot out of the picture.
export function blowAway(i, dx, dy, start = world.time, power = 1) {
  const scale = world.wide ? 1 : 0.45;
  const far = between(500, 1500) * power * scale;
  const length = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / length, dy / length];
  dots.toX[i] = dots.x[i] + ux * far + between(-160, 160);
  dots.toY[i] = dots.y[i] + uy * far - between(-80, 260);
  launch(i, start, between(2.6, 4.6) * (world.wide ? 1 : 0.55),
    [ux * far * 0.45, uy * far * 0.35 - between(40, 220)], [between(-120, 120), -between(60, 220)]);
  if (dots.state[i] !== HELD) depart(i);
}

// Lets a dot fade out close to where it is.
export function sink(i) {
  dots.plain[i] = 1;
  dots.toX[i] = dots.x[i] + between(-6, 6);
  dots.toY[i] = dots.y[i] + between(8, 34);
  launch(i, world.time + Math.random() * 0.15, between(0.35, 0.6), [0, 2], [0, -4]);
  depart(i);
}

// Blows a dot off its letter and round in the wind, back to where it was.
export function goRound(i, dx, dy, power = 1) {
  dots.state[i] = FLYING;
  dots.plain[i] = 0;
  launch(i, world.time + Math.random() * 0.12, between(1.7, 3.1),
    [dx * between(0.5, 1.5), dy * between(0.5, 1.5) - between(40, 190) * power],
    [dx * between(-0.4, 0.9) + between(-90, 90), -between(60, 260) * power]);
}

// Moves one dot along and prints it. `x`, `y`, `radius` and `ink` are where it is going and what it will be there.
// Returns false once a dot that was leaving is gone.
export function moveDot(i, x, y, radius, ink, dt, pointer) {
  const { time, view, calm } = world;
  const luck = dots.luck[i];
  let tuftX = 0;
  let tuftY = 0;
  let size = radius;

  if (dots.state[i] !== RESTING) {
    const isLeaving = dots.state[i] === LEAVING;
    const t = clamp((time - dots.start[i]) / dots.duration[i]);
    if (t >= 1) {
      if (isLeaving) return false;
      dots.state[i] = RESTING;
      dots.start[i] = time;
    } else {
      const along = lerp(t, smooth(0, 1, t), 0.7);
      const swing = Math.sin(Math.PI * t);
      const { plain } = dots;
      const drift = plain[i] ? 0 : 0.16 * view.unit * swing;
      const [fromX, fromY] = [dots.fromX[i], dots.fromY[i]];
      const open = plain[i] ? 0 : smooth(0, 0.12, t) * (isLeaving ? 1 : 1 - smooth(0.8, 0.96, t));
      const grow = lerp(1, dots.grow[i], smooth(0, 0.2, t));
      const tail = clamp(view.unit * 0.13, 5, 26) * open * grow;
      x = bezier(fromX, fromX + dots.outX[i], x + dots.inX[i], x, along)
        + (Math.sin(time * 2.1 + luck * 60) + 0.6 * Math.sin(time * 3.7 + luck * 131)) * drift;
      y = bezier(fromY, fromY + dots.outY[i], y + dots.inY[i], y, along) + Math.sin(time * 1.7 + luck * 97) * drift;
      size = lerp(dots.fromSize[i], radius, t) * (1 + 0.3 * swing) * (isLeaving ? 1 - smooth(0.86, 1, t) : 1) * grow;
      ink = lerp(dots.fromInk[i], ink, smooth(0.45, 0.85, t));
      tuftX = (Math.sin(time * 1.4 + luck * 40) * 0.35 - 0.25) * tail;
      tuftY = tail;
    }
  } else {
    // It lands with a small bounce.
    const since = time - dots.start[i];
    if (since < 0.6 && !calm) size *= 1 + 0.45 * Math.exp(-since * 9);
  }

  if (!calm) {
    pushAside(i, x, y, dt, pointer);
    x += dots.pushedX[i];
    y += dots.pushedY[i];
  }
  if (!world.wide) { // on a phone the picture ends below the clock, so dots shrink away before they get there
    const fade = smooth(0, 34, y);
    size *= fade;
    tuftX *= fade;
    tuftY *= fade;
  }
  dots.x[i] = x;
  dots.y[i] = y;
  dots.size[i] = size;
  dots.ink[i] = ink;
  if (size > 0.1) {
    const flying = tuftY > 0.5;
    stamp(x, y, size, ink, tuftX, tuftY, flying ? Math.max(0.35, size * 0.17) : 0, 1, flying ? 1 : 0,
      dots.state[i] === RESTING ? 0 : 0.9, 0, 1);
  }
  return true;
}

// The dots are loose: a moving pointer shoves them, and they come home slowly.
function pushAside(i, x, y, dt, pointer) {
  const reach = (pointer.reach * 0.62) ** 2;
  const awayX = x + dots.pushedX[i] - pointer.x;
  const awayY = y + dots.pushedY[i] - pointer.y;
  const near = awayX * awayX + awayY * awayY;
  const luck = dots.luck[i];
  if (pointer.speed > 1 && near < reach * 5) {
    const force = Math.exp(-near / reach) * Math.min(dt * 13, 0.6) * (0.45 + 1.1 * luck);
    const distance = Math.max(Math.sqrt(near), 2);
    dots.speedX[i] += (pointer.vx * (0.55 + 0.6 * luck) + awayX / distance * pointer.speed * 0.55) * force;
    dots.speedY[i] += (pointer.vy * (0.55 + 0.6 * luck) + awayY / distance * pointer.speed * 0.55) * force;
  }
  if (!dots.pushedX[i] && !dots.pushedY[i] && !dots.speedX[i] && !dots.speedY[i]) return;
  const distance = Math.hypot(dots.pushedX[i], dots.pushedY[i]);
  const home = Math.min(distance * 2.3, 70 + distance * 0.75) / Math.max(distance, 0.001);
  const settle = 1 - Math.exp(-dt * lerp(5.5, 3, luck));
  dots.speedX[i] += (-dots.pushedX[i] * home - dots.speedX[i]) * settle;
  dots.speedY[i] += (-dots.pushedY[i] * home - dots.speedY[i]) * settle;
  dots.pushedX[i] += dots.speedX[i] * dt;
  dots.pushedY[i] += dots.speedY[i] * dt;
  if (distance < 0.05 && Math.abs(dots.speedX[i]) + Math.abs(dots.speedY[i]) < 0.6) {
    dots.pushedX[i] = dots.pushedY[i] = dots.speedX[i] = dots.speedY[i] = 0;
  }
}

// Moves everything that is leaving, whether it came from the flower or from a letter.
export function moveLeavingDots(dt, pointer) {
  for (let n = leaving.length - 1; n >= 0; n--) {
    const i = leaving[n];
    if (moveDot(i, dots.toX[i], dots.toY[i], dots.fromSize[i], dots.fromInk[i], dt, pointer)) continue;
    dropDot(i);
    leaving[n] = leaving.at(-1);
    leaving.pop();
  }
}
