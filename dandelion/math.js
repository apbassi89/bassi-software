// Small helpers shared by the other files.

export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Moves a value towards its goal, equally fast at any frame rate.
export const approach = (value, goal, rate, dt) => value + (goal - value) * (1 - Math.exp(-dt * rate));

export const between = (a, b) => a + (b - a) * Math.random();
export const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Random numbers that are the same on every visit, so the first picture is always composed well.
let seed = 11;
export function steady(a = 0, b = 1) {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return a + (b - a) * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
}

export const normalize = (v) => {
  const length = Math.hypot(...v) || 1;
  return v.map((n) => n / length);
};
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// A point on the curve from a to d that leaves towards b and arrives from c.
export const bezier = (a, b, c, d, t) => {
  const s = 1 - t;
  return a * s * s * s + 3 * b * s * s * t + 3 * c * s * t * t + d * t * t * t;
};
