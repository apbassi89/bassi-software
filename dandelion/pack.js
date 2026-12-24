// Packs the shape of a letter with evenly spaced dots. This takes long enough to notice,
// so letters.js runs it on another thread: this file is both that worker and an ordinary module.

export const PICTURE = 250;          // the letter is drawn in a square of this many pixels
export const TYPE_SIZE = 160;        // at this type size
export const ORIGIN = [30, 180];     // starting from this point on the baseline

// `pixels` is that picture as RGBA; `spacing` is the distance between dots in pixels.
// Returns null for a blank, or { x, y, radius } in units of the type size, in no particular order.
export function pack(pixels, spacing) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < PICTURE && y < PICTURE
    && pixels[((y | 0) * PICTURE + (x | 0)) * 4 + 3] > 127;
  const shape = []; // the centre of every pixel in the letter: x, y, x, y, …
  for (let y = 0; y < PICTURE; y++) {
    for (let x = 0; x < PICTURE; x++) if (inside(x, y)) shape.push(x + 0.5, y + 0.5);
  }
  const area = shape.length / 2;
  if (area < 30) return null;

  // The same letter always gets the same dots.
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  // Start with a honeycomb, a little tighter each time until enough of it falls inside the letter.
  const enough = Math.max(5, area / (spacing * spacing * 0.866) * 0.985);
  let start = [];
  for (let gap = spacing; start.length < enough && gap > spacing * 0.5; gap *= 0.985) {
    start = [];
    for (let y = 0, row = 0; y < PICTURE; y += gap * 0.866, row++) {
      for (let x = (row % 2) * gap / 2; x < PICTURE; x += gap) if (inside(x, y)) start.push([x, y]);
    }
  }
  const count = Math.min(900, start.length);
  const xs = Float32Array.from({ length: count }, (_, i) => start[i][0] + random() * 0.2);
  const ys = Float32Array.from({ length: count }, (_, i) => start[i][1] + random() * 0.2);

  // Then move every dot to the middle of the area it is nearest to, over and over,
  // until they are spread evenly right up to the edges.
  const cell = spacing * 1.15;
  const columns = Math.ceil(PICTURE / cell) + 3;
  const firstIn = new Int32Array(columns * columns); // dots by grid cell, as linked lists
  const nextIn = new Int32Array(count);
  const sumX = new Float64Array(count);
  const sumY = new Float64Array(count);
  const share = new Int32Array(count);

  const nearest = (x, y) => {
    const column = Math.floor(x / cell) + 1;
    const row = Math.floor(y / cell) + 1;
    let best = Infinity;
    let found = -1;
    for (let reach = 1; reach < 4 && found < 0; reach++) {
      for (let r = Math.max(0, row - reach); r <= Math.min(columns - 1, row + reach); r++) {
        for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
          for (let i = firstIn[r * columns + c]; i >= 0; i = nextIn[i]) {
            const distance = (xs[i] - x) ** 2 + (ys[i] - y) ** 2;
            if (distance < best) {
              best = distance;
              found = i;
            }
          }
        }
      }
    }
    return found;
  };

  const ROUNDS = 34;
  for (let round = 0; round < ROUNDS; round++) {
    firstIn.fill(-1);
    for (let i = 0; i < count; i++) {
      const at = (Math.floor(ys[i] / cell) + 1) * columns + Math.floor(xs[i] / cell) + 1;
      nextIn[i] = firstIn[at];
      firstIn[at] = i;
    }
    sumX.fill(0);
    sumY.fill(0);
    share.fill(0);
    for (let p = 0; p < shape.length; p += 2) {
      const i = nearest(shape[p], shape[p + 1]);
      if (i < 0) continue;
      sumX[i] += shape[p];
      sumY[i] += shape[p + 1];
      share[i]++;
    }
    const stride = round < ROUNDS - 6 ? 1.6 : 1; // overshooting gets there sooner
    for (let i = 0; i < count; i++) {
      if (!share[i]) { // lost: try somewhere else
        const p = Math.floor(random() * area) * 2;
        xs[i] = shape[p];
        ys[i] = shape[p + 1];
        continue;
      }
      const [middleX, middleY] = [sumX[i] / share[i], sumY[i] / share[i]];
      const [x, y] = [xs[i] + (middleX - xs[i]) * stride, ys[i] + (middleY - ys[i]) * stride];
      const fits = inside(x, y);
      xs[i] = fits ? x : middleX;
      ys[i] = fits ? y : middleY;
    }
  }

  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return {
    x: Float32Array.from(order, (i) => (xs[i] - ORIGIN[0]) / TYPE_SIZE),
    y: Float32Array.from(order, (i) => (ys[i] - ORIGIN[1]) / TYPE_SIZE),
    radius: Math.sqrt(area / count * 1.1547) / TYPE_SIZE * 0.57,
  };
}

if (typeof document === 'undefined') {
  addEventListener('message', ({ data: { character, pixels, spacing } }) => {
    postMessage({ character, spacing, shape: pack(pixels, spacing) });
  });
}
