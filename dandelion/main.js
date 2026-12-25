// A dandelion as big as the sun, at the end of a keyboard. It says "Hello, world", or whatever you type.
// It is almost still: now and then one seed crosses the page. Only the B key blows everything away.
//
//   world.js     what every part needs to know: time, window, dark mode
//   keyboard.js  the keys and the view on them
//   plant.js     the dandelion
//   dots.js      the loose dots: seeds, petals, pieces of letters
//   letters.js   the line of type (pack.js fills its letters with dots)
//   marks.js     what to print this frame
//   renderer.js  prints it, with the programs in shaders.js
//   sound.js     key clicks and wind

import { blowAway, dots, inTheAir, launch, moveLeavingDots } from './dots.js';
import { COS30, createView, keyB, keyByCode, keys, moveKeys } from './keyboard.js';
import * as letters from './letters.js';
import { mark, marks, ORANGE } from './marks.js';
import { between, clamp, lerp, pick } from './math.js';
import * as dandelion from './plant.js';
import { createRenderer } from './renderer.js';
import { click, rustle, wind } from './sound.js';
import { world } from './world.js';

const GREETING = 'Hello, world';
const OPENING = 2.4;       // seconds until the picture is sharp
const HELLO = 0.9;         // seconds until the greeting appears
const PATIENCE = 13;       // seconds without typing until the greeting comes back
const FULL_RATE = 1000 / 95;   // never draw more often than this, in milliseconds
const LOW_RATE = 1000 / 35;    // nor than this when nothing much is going on

const canvas = document.createElement('canvas');
const logo = document.querySelector('header svg');
const headline = document.querySelector('h1');
const subline = document.querySelector('main p');

// The same as in style.css. Asked anew each time: right after a phone is turned, Safari still has the old answer.
const isWide = () => matchMedia('(min-width: 900px), (min-aspect-ratio: 5/4)').matches;
const darkMode = matchMedia('(prefers-color-scheme: dark)');
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

let renderer = null;
let typing = false;        // the visitor's words are on the page, not the greeting
let lastTyped = 0;
let lastInput = 0;
let lastFrame = 0;
let nextSeed = Infinity;   // when the next one crosses the page
const gale = { strength: 0 };
const pointer = { x: -999, y: -999, vx: 0, vy: 0, speed: 0, reach: 84, at: null, moved: [0, 0] };

/* ---------- a few things that happen later ---------- */

const plans = [];
const after = (seconds, action) => plans.push({ time: world.time + (world.calm ? 0 : seconds), action });
function carryOutPlans() {
  for (let i = plans.length - 1; i >= 0; i--) if (plans[i].time <= world.time) plans.splice(i, 1)[0].action();
}

/* ---------- layout ---------- */

// The headline and the logo are ordinary HTML. This finds out where the browser put them.
function measurePage() {
  world.width = innerWidth;
  world.height = innerHeight;
  world.bottom = canvas.clientHeight; // see style.css
  world.wide = isWide();
  world.logoBottom = logo.getBoundingClientRect().bottom;

  const foot = document.createElement('i'); // an empty box stands on the baseline
  foot.style.display = 'inline-block';
  headline.prepend(foot);
  const { left: x, bottom: y } = foot.getBoundingClientRect();
  foot.remove();
  const size = parseFloat(getComputedStyle(headline).fontSize);
  world.headline = { x, y, size, top: y - size * 0.75, bottom: subline.getBoundingClientRect().bottom };

  const { width, height, wide } = world;
  const { x: left, y: top, radius } = sunOnWide();
  const unit = wide
    ? Math.min(width / 19.2 * 1.575, (height - top + radius * 0.83) / 3.42) // on a phone on its side the B would not fit otherwise
    : width / 19.2 * (width >= 600 ? 1.92 : 2.76);
  const [bx, by] = wide
    ? [left - radius * 0.28 + unit * 7.14, top - radius * 0.83 + unit * 2.62] // the left end of the keyboard is behind the dandelion
    : [width * 0.45, Math.max(height * 0.66, world.headline.bottom + 24 + unit * 5.6)];
  world.view = createView(unit, bx, by);
  pointer.reach = wide ? 84 : 52;
}

// On a wide page the dandelion stands between the logo and the headline, and its stem passes between the two words.
function sunOnWide() {
  const { width, height, bottom, headline: type, logoBottom } = world;
  const room = type.top - logoBottom;
  const radius = Math.max(40, Math.min(room * 0.455, width * 0.19, height * 0.29));
  const y = logoBottom + room * 0.5;
  const lean = -radius * 0.24;
  // The stem has covered about a quarter of its lean where it crosses the type.
  const up = (bottom + radius * 0.5 - type.y + type.size * 0.36) / (bottom + radius * 0.5 - y);
  const footX = letters.gapAfter(GREETING, 'Hello,') - lean * stemCurve(up);
  return { x: footX + lean, y, radius, footX };
}

// On a narrow one it stands under the text, on the right.
function sunOnNarrow() {
  const { width, height, headline: type } = world;
  const radius = width * 0.255;
  const x = width * 0.72;
  return { x, y: Math.max(height * 0.385, type.bottom + radius * 1.15), radius, footX: x - radius * 0.42 };
}

// The same, in the keyboard's measurements.
function sunPlace() {
  const { bottom, wide, view, headline: type } = world;
  const { x, y, radius, footX } = wide ? sunOnWide() : sunOnNarrow();
  const footY = bottom + radius * 0.5;
  const [footWorldX, footWorldY] = view.toWorld(footX, footY);
  const lean = (x - footX) / (COS30 * view.unit) / 2;
  return {
    x: footWorldX, y: footWorldY, height: (footY - y) / view.unit, lean: [lean, -lean],
    radius: radius / (1.2247 * view.unit), seeds: wide ? 3400 : 1700,
    stemWidth: wide ? type.size * 0.082 : 7, // in pixels; the gap between the words is three times that
  };
}

// How much of its lean a stem has at a share of its height. It is a curve with its middle point at (0.12, 0.62).
function stemCurve(up) {
  let t = 0;
  while (t < 1 && 1.24 * t * (1 - t) + t * t < up) t += 0.01;
  return 0.24 * t * (1 - t) + t * t;
}

// Draws the logo and the small text for the printer: red is black ink, green is orange ink,
// and blue is bare paper, a little wider than the lines so that nothing touches them.
function paintText(width, height, sharpness) {
  const sheet = document.createElement('canvas');
  sheet.width = width;
  sheet.height = height;
  const pen = sheet.getContext('2d');
  pen.fillRect(0, 0, width, height);
  pen.globalCompositeOperation = 'lighter';
  const style = getComputedStyle(subline);
  const line = subline.firstChild;
  const range = document.createRange();

  const paint = (black, orange, extra) => {
    for (const shape of logo.querySelectorAll('path')) {
      const { a, b, c, d, e, f } = shape.getScreenCTM();
      const { fill, strokeWidth, strokeLinecap } = getComputedStyle(shape);
      const path = new Path2D(shape.getAttribute('d'));
      const color = shape.closest('.accent') ? orange : black;
      pen.setTransform(sharpness * a, sharpness * b, sharpness * c, sharpness * d, sharpness * e, sharpness * f);
      pen.strokeStyle = pen.fillStyle = color;
      pen.lineCap = strokeLinecap;
      pen.lineWidth = (fill === 'none' ? parseFloat(strokeWidth) : 0) + extra * 2 / a;
      if (fill !== 'none') pen.fill(path);
      if (fill === 'none' || extra) pen.stroke(path);
    }
    pen.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    pen.strokeStyle = pen.fillStyle = black;
    pen.lineWidth = extra * 2;
    pen.lineJoin = 'round';
    [...line.data].forEach((character, i) => { // one by one, where the browser has them
      range.setStart(line, i);
      range.setEnd(line, i + 1);
      const box = range.getBoundingClientRect();
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText(character);
      const y = (box.top + box.bottom + up - down) / 2;
      pen.fillText(character, box.left, y);
      if (extra) pen.strokeText(character, box.left, y);
    });
  };
  paint('#00f', '#00f', 3.4);
  paint('#f00', '#0f0', 0);
  return sheet;
}

let scale = 1;             // of the resolution; goes down on slow machines
function layOut() {
  measurePage();
  letters.resetLine();
  const place = sunPlace();
  dandelion.place(place);
  const [x, y] = world.view.toScreen(place.x + place.lean[0], place.y + place.lean[1], place.height);
  renderer.resize(scale, [x, y], paintText);
  lastInput = world.time;
  lastFrame = -Infinity; // the canvas is empty now, so do not skip the next frame
}

/* ---------- what happens ---------- */

function greet(wait = 0, duration = 0.9) {
  typing = false;
  letters.clearLine();
  [...GREETING].forEach((character, i) => letters.add(character, { start: world.time + wait + i * 0.05, duration }));
}

function arrive() {
  if (!typing) greet(0, 1.1); // somebody may have been faster
  const { x, y, radius } = dandelion.plant.head;
  letters.flyPeriod([x + radius * 0.5, y], 3.4, 0.5);
  nextSeed = world.time + 2.5;
}

// For visitors who prefer less motion, everything is there from the start.
function arriveCalmly() {
  for (const character of GREETING) letters.add(character, { landed: true });
  letters.resetLine();
  letters.flyPeriod([0, 0], 0);
}

// One seed lets go, and crosses the page in its own time.
function drift() {
  nextSeed = world.time + between(6, 9);
  const i = dandelion.looseSeed();
  if (i === undefined) return;
  dots.grow[i] = world.wide ? 2.6 : 2.2;
  dots.toX[i] = world.width * 1.08;
  dots.toY[i] = world.height * between(0.05, 0.5);
  launch(i, world.time, between(9, 12), [between(60, 200), -between(20, 120)], [-between(80, 260), -between(140, 260)]);
}

// For every letter somebody types, one seed leaves.
function letOneGo() {
  const i = dandelion.looseSeed();
  if (i === undefined) return;
  dots.grow[i] = 2;
  blowAway(i, 1, between(-0.5, 0.1), world.time, 0.8);
}

// The B key blows everything away: the dandelion, and for a moment the letters.
function blowEverything() {
  if (world.calm) return;
  dandelion.gust(1.5);
  gale.strength = 1;
  wind(2.4, 0.11);
  if (!typing) letters.lift(-90, -120, 1.4);
  if (dandelion.plant.stage === 'clock') dandelion.blowBare(world.time + 0.1);
}

function type(character) {
  lastTyped = world.time;
  if (character === 'Backspace') {
    typing = true;
    letters.removeLast();
    return;
  }
  if (!typing) {
    typing = true;
    letters.clearLine();
  }
  letters.add(character);
  letOneGo();
  rustle();
}

/* ---------- keys, mouse and touch ---------- */

let lastB = -9;

function press(key, typed) {
  if (!key || key.held) return;
  key.held = true;
  key.typed = typed;
  click(key, true);
  if (key === keyB) {
    // The first B is for blowing. Once there are words on the page, it is a letter like any other.
    if (typing) type(typed ?? 'b');
    else {
      lastB = world.time;
      blowEverything();
    }
    return;
  }
  if (key.code === 'Enter') {
    dandelion.gust(1);
    if (!world.calm) letters.lift(60, -140);
  } else if (key.code === 'Escape') {
    greet(0.2);
  } else if (typed === undefined && key.code === 'Backspace') {
    type('Backspace');
  } else if (typed === undefined && key.character) {
    writeAfterB(typing && letters.length() ? key.character : key.character.toUpperCase());
  }
}

// Somebody who starts a word with B only finds out that it is a word at the second letter.
function writeAfterB(character) {
  const missed = !typing && character !== 'Backspace' && world.time - lastB < 2.5;
  if (missed) type('B');
  type(character);
}

function release(key) {
  if (!key?.held) return;
  key.held = false;
  click(key, false);
}
const releaseAll = () => keys.forEach(release);

function listen() {
  addEventListener('keydown', (event) => {
    lastInput = world.time;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Enter' && event.target.closest?.('a')) return;
    if (event.key === '/' || event.key === "'") event.preventDefault(); // Firefox would open its search
    const key = keyByCode.get(event.code);
    const isCharacter = event.key.length === 1;
    if (!event.repeat) press(key, isCharacter ? event.key : null);
    if (key !== keyB && (isCharacter || event.key === 'Backspace')) writeAfterB(event.key);
  });
  addEventListener('keyup', (event) => release(keyByCode.get(event.code)));
  addEventListener('blur', releaseAll);
  for (const over of ['pointerup', 'pointercancel']) {
    addEventListener(over, (event) => {
      releaseAll();
      if (event.pointerType !== 'mouse') pointer.at = null; // the finger is gone
    });
  }

  addEventListener('pointerdown', (event) => {
    lastInput = world.time;
    if (event.button || event.target.closest('a')) return;
    const { clientX: x, clientY: y } = event;
    if (event.pointerType !== 'mouse') pointer.at = [x, y]; // a finger comes out of nowhere
    if (letters.isPeriodAt(x, y)) {
      letters.flyPeriod(letters.periodPlace(), 2.6);
      wind(1.2, 0.05);
      return;
    }
    if (dandelion.isAt(x, y)) puffAt(x, y);
    else press(world.view.keyUnder(x, y));
  });
  addEventListener('pointermove', (event) => {
    lastInput = world.time;
    const { clientX: x, clientY: y } = event;
    if (pointer.at) {
      pointer.moved[0] += x - pointer.at[0];
      pointer.moved[1] += y - pointer.at[1];
    }
    pointer.at = [x, y];
    const canClick = letters.isPeriodAt(x, y) || dandelion.isAt(x, y) || world.view.keyUnder(x, y);
    document.body.style.cursor = canClick ? 'pointer' : '';
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer.at = null; });
}

// Blows at the dandelion where it was clicked. It loses a good part of its seeds.
function puffAt(x, y) {
  const { plant, holds } = dandelion;
  const reach = plant.head.radius * 0.62;
  for (const i of plant.dots) {
    if (!holds(i) || Math.hypot(dots.x[i] - x, dots.y[i] - y) > reach * between(0.7, 1)) continue;
    blowAway(i, dots.x[i] - x + between(-34, 6), dots.y[i] - y + between(-28, 12), world.time + Math.random() * 0.35);
  }
  plant.swaySpeed[0] -= 2;
  plant.swaySpeed[1] += 2;
  wind(0.9, 0.07);
}

// The pointer makes a draught. Move it fast, and it takes seeds along.
function movePointer(dt) {
  const { at, moved } = pointer;
  if (!at || world.calm) {
    Object.assign(pointer, { x: -999, y: -999, vx: 0, vy: 0, speed: 0 });
  } else {
    if (pointer.x < -900) [pointer.x, pointer.y] = at;
    pointer.x = lerp(pointer.x, at[0], 0.6);
    pointer.y = lerp(pointer.y, at[1], 0.6);
    pointer.vx = lerp(pointer.vx, clamp(moved[0] / dt, -3200, 3200), 0.35);
    pointer.vy = lerp(pointer.vy, clamp(moved[1] / dt, -3200, 3200), 0.35);
    pointer.speed = Math.hypot(pointer.vx, pointer.vy);
  }
  moved[0] = moved[1] = 0;

  const { x, y, vx, vy, speed, reach } = pointer;
  const across = vx / (COS30 * world.view.unit); // the same speed, along the keyboard
  const down = 2 * vy / world.view.unit;
  const { plant, holds } = dandelion;
  if (plant.head) {
    const distance = Math.hypot(plant.head.x - x, plant.head.y - y);
    const force = Math.exp(-((distance / (reach * 1.3)) ** 2)) * clamp(speed / 1500, 0, 1.6) * 0.045;
    plant.push = [(across + down) / 2 * force, (down - across) / 2 * force];
    if (dandelion.isReady() && speed >= 520 && distance <= plant.head.radius + 26) {
      let most = Math.ceil(speed * dt / 7);
      for (let tries = 0; tries < 60 && most > 0 && plant.dots.length; tries++) {
        const i = pick(plant.dots);
        if (!holds(i) || Math.hypot(dots.x[i] - x, dots.y[i] - y) > reach) continue;
        blowAway(i, vx, vy - 200, world.time, clamp(speed / 1600, 0.35, 1.1));
        most--;
      }
    }
  }

  const { headline: type } = world;
  const size = letters.typeSize();
  if (speed > 1500 && y > type.y - size * 1.1 && y < type.y + size * 0.35) {
    letters.lift(vx * 0.1, vy * 0.1, 1, (dotX, dotY) => Math.hypot(dotX - x, dotY - y) < size * 0.26);
  }
}

/* ---------- every frame ---------- */

// The period is one big seed: in the air it hangs from its tuft.
function printPeriod({ x, y, radius }, { swing, bounce }) {
  const flying = swing > 0.03;
  mark(x, y, radius * bounce, ORANGE, flying
    ? { dx: Math.sin(world.time * 1.4) * 14 * swing, dy: 46 * Math.min(1, swing * 1.6), width: 1.3, tuft: 1 }
    : undefined);
}

function step(dt) {
  const { time, calm } = world;
  if (moveKeys(dt)) renderer.refresh();
  carryOutPlans();
  if (typing && time - lastTyped > PATIENCE) greet(0.5);
  if (!calm && time > nextSeed) drift();
  movePointer(dt);
  dandelion.grow(dt);
  gale.strength *= Math.exp(-dt * 2.6);

  marks.count = 0;
  dandelion.print();
  const { headline: type } = world;
  letters.moveLetters(dt, pointer, dandelion.stemAt(type.y - type.size * 0.36), printPeriod);
  moveLeavingDots(dt, pointer);

  const level = calm ? 0 : 2 * (1 - clamp((time - 0.25) / OPENING)) ** 1.6; // the picture starts with bigger dots

  renderer.draw({
    dt, plant: dandelion.plant, pointer, level,
    gust: [-75, -25, 230, gale.strength > 0.02 ? gale.strength : 0], // the seeds fly, the keyboard only shivers
  });
}

function frame(now) {
  requestAnimationFrame(frame);
  const passed = now - lastFrame;
  const idle = world.time - lastInput;
  const resting = idle > 20 && !inTheAir();
  if (passed < (resting ? LOW_RATE : FULL_RATE)) return;
  lastFrame = now;
  const real = Math.min(passed / 1000, 0.05);
  world.time += real;
  if (!renderer || (world.calm && idle > 16)) return; // a still picture
  if (!resting) keepUp(passed);
  step(Math.min(real, 0.033));
}

/* Slow machines get fewer pixels. But frames also come slowly when a window is covered, or when
   a phone saves power. Fewer pixels do not help then, so the page goes back to full sharpness. */
const SLOW = 24;           // milliseconds from one frame to the next
const PAUSE = 100;         // longer than this is no slow frame, the page was just not on screen
const SETTLE = 20;         // frames to skip after a change
const SAMPLE = 40;         // frames to take the average of
const pace = { frames: 0, total: 0, atFull: 0, quick: 0, patience: 30, givenUp: false };

function keepUp(passed) {
  if (pace.givenUp || passed > PAUSE) return;
  pace.frames++;
  if (pace.frames > SETTLE) pace.total += passed;
  if (pace.frames < SETTLE + SAMPLE) return;
  const average = pace.total / SAMPLE;
  pace.frames = SETTLE;
  pace.total = 0;

  if (average > SLOW) {
    pace.quick = 0;
    if (scale === 1) pace.atFull = average;
    if (scale < 0.7 && average > pace.atFull * 0.85) { // it did not help
      pace.givenUp = true;
      sharpen(1);
    } else if (scale > 0.6) {
      sharpen(scale * 0.82);
    }
  } else if (scale < 1 && ++pace.quick > pace.patience) { // perhaps it was only busy for a while
    pace.quick = 0;
    pace.patience *= 4;
    sharpen(1);
  }
}

function sharpen(to) {
  pace.frames = pace.total = 0;
  if (scale === to || !renderer) return;
  scale = to;
  layOut();
}

function comeBack() {
  if (document.hidden) return;
  pace.givenUp = false;
  sharpen(1);
}

/* ---------- starting ---------- */

function readColors() {
  world.night = darkMode.matches;
  const hex = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  world.accent = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

// Rejects if this browser cannot show it. Then index.html falls back to the plain keyboard.
export function start() {
  renderer = createRenderer(canvas);
  canvas.className = 'dandelion';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  readColors();
  world.calm = lessMotion.matches;
  letters.useFont(getComputedStyle(headline).fontFamily);
  layOut();
  if (world.calm) {
    arriveCalmly();
  } else {
    letters.prepare(GREETING);
    after(HELLO, arrive);
    after(4.5, () => letters.prepare('abcdefghijklmnopqrstuvwxyz1234567890'));
    after(6, () => letters.prepare('ABCDEFGHIJKLMNOPQRSTUVWXYZ.,!?\'"-+=/:;&@#%()'));
  }
  step(1 / 60);
  document.documentElement.classList.add('printed'); // from here on the canvas shows the text too

  listen();
  addEventListener('resize', () => renderer && layOut());
  document.addEventListener('visibilitychange', comeBack);
  darkMode.addEventListener('change', () => {
    readColors();
    lastInput = world.time;
    renderer?.refresh();
  });
  lessMotion.addEventListener('change', () => location.reload());

  // Phones take the graphics away from pages in the background, and give them back later.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    renderer = null;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    renderer = createRenderer(canvas);
    layOut();
  });
  requestAnimationFrame(frame);
}
