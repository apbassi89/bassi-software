// The list of marks to print this frame. A mark is a round dot, usually with a line attached: the thread
// that holds a seed, the long side of a petal, or the tuft a seed flies on.

const MOST = 26000;
export const FIELDS = 12;
export const marks = { data: new Float32Array(MOST * FIELDS), count: 0 };

export const BLACK = 1;
export const ORANGE = 0; // anything in between is an orange dot with a black middle

// The line runs from the dot to (x + dx, y + dy). `taper` is how thick its far end is, compared to `width`.
// `halo` leaves that many pixels of bare paper around the mark.
export function mark(x, y, radius, ink, { dx = 0, dy = 0, width = 0, taper = 1, tuft = 0, halo = 0 } = {}) {
  stamp(x, y, radius, ink, dx, dy, width, taper, tuft, halo, 0, 1);
}

// Takes ink away in the shape of an oval, `squash` times as wide in the direction (dx, dy).
export function erase(x, y, radius, dx = 1, dy = 0, squash = 1) {
  stamp(x, y, radius, 0, dx, dy, 0, 1, 0, 0, 1, squash);
}

// Called for thousands of dots in every frame, so it takes plain numbers.
export function stamp(x, y, radius, ink, dx, dy, width, taper, tuft, halo, erasing, squash) {
  if (marks.count >= MOST) return;
  const { data } = marks;
  let i = marks.count++ * FIELDS;
  data[i++] = x; data[i++] = y; data[i++] = radius; data[i++] = ink;
  data[i++] = dx; data[i++] = dy; data[i++] = width; data[i++] = taper;
  data[i++] = tuft; data[i++] = halo; data[i++] = erasing; data[i] = squash;
}
