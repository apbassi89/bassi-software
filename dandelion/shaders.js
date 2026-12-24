// The GLSL for renderer.js. Everything is measured in CSS pixels with y down, unless it says otherwise.

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define saturate(x) clamp(x, 0., 1.)
`;

const NOISE = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) {
  float size = .5, sum = 0.;
  for (int i = 0; i < 5; i++) { sum += size * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.; size *= .5; }
  return sum;
}
`;

const TO_CLIP = `
vec4 toClip(vec2 p) { return vec4(p / uSize * vec2(2., -2.) + vec2(-1., 1.), 0., 1.); }
`;

// One triangle that covers the window.
export const fullScreen = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2. - 1., 0., 1.);
}`;

/* ---------- the keyboard ---------- */

// How much ink the keyboard needs at every point: black, orange, and the same two again for the fine screens of the B.
// It is solid geometry, found by walking along the line of sight until it hits a key.
export const keyboard = `${HEAD}
in vec2 uv;
out vec4 tone;
uniform sampler2D uKeys;  // for every quarter of a key: middle x, half width, depth, tone
uniform vec2 uSize;
uniform vec3 uView;       // unit, left, top
uniform bool uNight;

const float GAP = .25, HEIGHT = .4, ORANGE_KEY = 2.;
const vec3 SUN = normalize(vec3(-.62, .30, 1.));
const vec3 SIGHT = vec3(-.57735);

struct Key { vec2 middle; float halfWidth, depth, tone; };

Key keyAt(vec2 p) {
  float row = clamp(p.y < 1. + GAP * .5 ? 0. : floor(p.y - GAP), 0., 5.);
  vec4 k = texelFetch(uKeys, ivec2(clamp(floor(p.x * 4.), 0., 63.), row), 0);
  return Key(vec2(k.x, row < .5 ? .5 : row + GAP + .5), k.y, k.z, k.w);
}

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}

// The distance to a keycap that gets narrower towards its dished top.
float toKey(vec3 p, Key key) {
  p -= vec3(key.middle, -key.depth * .2);
  float up = saturate(p.z / HEIGHT);
  vec2 b = vec2(key.halfWidth, .5) - mix(.035, .115, up * up * .4 + up * .6);
  vec2 across = p.xy / b;
  float top = HEIGHT - .032 * max(0., 1. - dot(across, across) * .9);
  vec2 d = vec2(roundedBox(p.xy, b, .15), abs(p.z - top * .5) - top * .5) + .045;
  return (min(max(d.x, d.y), 0.) + length(max(d, 0.)) - .045) * .92;
}
float toKeys(vec3 p) { return toKey(p, keyAt(p.xy)); }

// How far until the line of sight leaves this key's own square.
float toEdge(vec3 p, Key key) {
  vec2 low = vec2(key.middle.x - key.halfWidth, key.middle.y - .5); // SIGHT only ever goes down in x and y
  if (key.middle.y > 1. && key.middle.y < 2.) low.y = 1. + GAP * .5;
  if (low.x < .01) low.x = -1e3;
  if (low.y < .01) low.y = -1e3;
  vec2 t = (low - p.xy) / SIGHT.xy;
  return max(min(t.x, t.y), 0.) + .0015;
}

// 0 in the shadow of another key, 1 in full light.
float sunlight(vec3 p) {
  float light = 1., t = .02;
  for (int i = 0; i < 18; i++) {
    vec3 q = p + SUN * t;
    if (q.z > HEIGHT + .02) break;
    float d = toKeys(q);
    light = min(light, 11. * d / t);
    t += clamp(d, .02, .12);
  }
  return saturate(light);
}

// The distance to the middle of the lines of the logo's B, which is 8.5 wide and 14 tall.
float toLetterB(vec2 p) {
  float y = abs(abs(p.y - 7.) - 3.5);
  float bowl = p.x > 5. ? abs(length(vec2(p.x - 5., y)) - 3.5) : 1e3;
  float bar = length(vec2(p.x - clamp(p.x, 0., 5.), y - 3.5));
  float stem = length(vec2(p.x, max(y - 3.5, 0.)));
  return min(bowl, min(bar, stem));
}

vec4 look(vec2 screen) {
  float a = (screen.x - uView.y) / (.8660254 * uView.x);
  float b = 2. * ((screen.y - uView.z) / uView.x + HEIGHT + .002);
  vec3 start = vec3((a + b) * .5, (b - a) * .5, HEIGHT + .002);
  vec3 p = start;
  float t = 0.;
  bool hit = false;
  Key key;
  for (int i = 0; i < 60; i++) {
    p = start + SIGHT * t;
    if (p.z < 0.) break;
    key = keyAt(p.xy);
    float d = toKey(p, key);
    if (d < .0016) { hit = true; break; }
    t += min(d, toEdge(p, key));
  }

  if (!hit) { // the plate between the keys, and the shadow around the keyboard
    p = start + SIGHT * (start.z / -SIGHT.z);
    if (uNight) return vec4(0);
    vec2 outside = max(-p.xy, p.xy - vec2(16., 6.25));
    float plate = smoothstep(.02, -.1, max(outside.x, outside.y));
    float close = smoothstep(.34, -.02, toKeys(p + vec3(0, 0, .1)));
    float shadow = 1. - sunlight(p + vec3(0, 0, .004));
    return vec4(max(max(plate * .7, close * .42), shadow * .3) * .86, 0., 0., 0.);
  }

  vec2 e = vec2(.003, 0);
  vec3 normal = normalize(vec3(toKeys(p + e.xyy), toKeys(p + e.yxy), toKeys(p + e.yyx)) - toKeys(p));
  float light = saturate(dot(normal, SUN) / .8);
  float sun = sunlight(p + normal * .015);
  float height = smoothstep(-.02, HEIGHT * .85, p.z);
  bool pale = key.tone < .5;

  if (key.tone == ORANGE_KEY) {
    float letter = smoothstep(1.95, 1.75, toLetterB((p.xy - key.middle) * 27.4 + vec2(4.25, 7.))) * smoothstep(.6, .8, normal.z);
    if (uNight) return vec4(0., 0., letter, mix(.42, 1., light) * mix(.75, 1., sun)); // here black ink is the light one
    float shade = mix(.62, 0., light) + (1. - sun) * .2 * light;
    return vec4(0., 0., max(shade * (1. - letter), letter), 1.);
  }
  if (uNight) return vec4((pale ? mix(.05, .46, light) : mix(.03, .2, light)) * mix(.42, 1., sun) * mix(.5, 1., height), 0., 0., 0.);
  float shade = pale ? mix(.56, 0., smoothstep(0., .97, light)) : mix(.8, .2, light);
  return vec4(min(shade + (1. - sun) * .24 * saturate(light * 1.4) + (1. - height) * .26, .9) * .86, 0., 0., 0.);
}

void main() {
  vec2 screen = vec2(uv.x, 1. - uv.y) * uSize, pixel = fwidth(screen);
  tone = vec4(0);
  for (int i = 0; i < 4; i++) {
    vec2 corner = vec2(i % 2, i / 2) - .5;
    tone += look(screen + (corner * .5 + vec2(.12, -.06) * (corner.x * 2.)) * pixel) * .25;
  }
}`;

export const copy = `${HEAD}
in vec2 uv;
out vec4 color;
uniform sampler2D uFrom;
void main() { color = texture(uFrom, uv); }`;

// Soft ovals: the shadows the flowers throw, and the parts of the keyboard they hide.
export const ovalVertex = `${HEAD}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aOval;  // middle and radii
layout(location = 2) in vec4 aInk;   // how much black, how much orange, how soft the edge is
uniform vec2 uSize;
out vec2 vAt;
flat out vec4 vInk;
${TO_CLIP}
void main() {
  vAt = aCorner * (1. + aInk.z);
  vInk = aInk;
  gl_Position = toClip(aOval.xy + vAt * aOval.zw);
}`;
export const ovalFragment = `${HEAD}
in vec2 vAt;
flat in vec4 vInk;
uniform bool uFine; // on the fine screens of the B as well
out vec4 color;
void main() {
  vec2 ink = vInk.xy * smoothstep(1. + vInk.z, 1. - vInk.z, length(vAt));
  color = vec4(ink, uFine ? ink : vec2(0));
}`;

/* ---------- the halftone ---------- */

// Four screens of dots: black, orange, and a fine pair for the B. Every dot has a home on its grid, and a texture
// that says how far it is from there. At level 0 all of them are used; every level up joins four into one.
const GRID = `
uniform sampler2D uDots;   // column, row, screen, luck
uniform sampler2D uOffset; // how far from home, and the speed
uniform vec2 uMiddle;
uniform vec4 uCell;        // the distance between dots on each screen
uniform float uLevel;
uniform vec4 uRings[6];    // ripples from the keys: x, y, radius, strength

vec2 homeOf(vec2 cell, float level, int screen) {
  float angle = screen == 1 || screen == 3 ? 1.3089969 : .78539816;
  float size = exp2(level);
  vec2 q = level < .5 ? cell : (floor((cell + 128.) / size) + .5) * size - .5 - 128.;
  q *= uCell[screen];
  return uMiddle + vec2(q.x * cos(angle) - q.y * sin(angle), q.x * sin(angle) + q.y * cos(angle));
}
float levelAt(vec2 p, int screen) {
  float level = uLevel;
  if (screen > 1) return level;
  for (int i = 0; i < 6; i++) {
    if (uRings[i].w <= 0.) continue;
    float d = length(p - uRings[i].xy) - uRings[i].z;
    level += uRings[i].w * exp(-d * d / 2600.);
  }
  return clamp(level, 0., 7.);
}
`;

// Moves the loose dots: the pointer and the wind push them, and they come home slowly.
export const offsets = `${HEAD}${NOISE}${GRID}
out vec4 color;
uniform vec4 uPointer;     // position and speed
uniform float uReach;
uniform float uRuffle;     // the furthest the pointer moves a dot, in CSS pixels
uniform vec4 uGust;        // direction, turbulence, strength
uniform float uStep, uTime;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 dot_ = texelFetch(uDots, at, 0), s = texelFetch(uOffset, at, 0);
  float luck = dot_.w;
  vec2 here = homeOf(dot_.xy, 0., int(dot_.z + .5)) + s.xy;

  // The pointer only ruffles the print, like a hand over short grass: the dots lean over, and get up again.
  vec2 away = here - uPointer.xy;
  float speed = length(uPointer.zw), force = exp(-dot(away, away) / (uReach * uReach)) * smoothstep(30., 900., speed);
  if (force > .01) {
    vec2 lean = uPointer.zw / speed + away / max(length(away), 2.) * .6;
    float turn = (luck - .5) * 1.8;
    lean = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * lean * uRuffle * (.25 + .75 * fract(luck * 7.31));
    float loose = 1. - smoothstep(uRuffle * 2., uRuffle * 4., length(s.xy)); // not while the wind has it
    s.xy += (lean - s.xy) * force * loose * (1. - exp(-uStep * 20.));
  }

  if (uGust.w > 0.) {
    vec2 p = here * .0042 + vec2(uTime * .3, 4.);
    float e = .12;
    vec2 swirl = vec2(noise(p + vec2(0, e)) - noise(p - vec2(0, e)), noise(p - vec2(e, 0)) - noise(p + vec2(e, 0))) / e;
    s.zw += (uGust.xy * (.35 + luck * 1.5) + swirl * uGust.z) * uGust.w * uStep * 1.25;
  }

  float d = length(s.xy);
  vec2 home = -s.xy / max(d, 1e-3) * min(d * 2.3, 70. + d * .75);
  s.zw += (home - s.zw) * (1. - exp(-uStep * mix(5.5, 3., luck)));
  s.xy += s.zw * uStep;
  if (d < .05 && length(s.zw) < .6) s = vec4(0);
  color = s;
}`;

export const halftoneVertex = (side) => `${HEAD}${GRID}
layout(location = 0) in vec2 aCorner;
uniform sampler2D uTone;
uniform vec2 uSize;
uniform float uTexel;      // CSS pixels per pixel of uTone
out vec2 vAt;
flat out float vRadius;
flat out int vScreen;
${TO_CLIP}
float toneAt(vec2 p, float level, int screen) {
  float blur = screen > 1 ? level : max(0., level + log2(uCell[screen] / uTexel) - 1.);
  return textureLod(uTone, vec2(p.x, uSize.y - p.y) / uSize, blur)[screen];
}
// How large a dot has to be to cover this much of its cell.
float radiusFor(float tone) {
  tone = saturate(tone);
  return tone < .02 ? 0. : .565 * sqrt(tone) + .165 * smoothstep(.62, 1., tone);
}
void main() {
  ivec2 at = ivec2(gl_InstanceID % ${side}, gl_InstanceID / ${side});
  vec4 dot_ = texelFetch(uDots, at, 0);
  int screen = int(dot_.z + .5);
  float level = levelAt(homeOf(dot_.xy, 2., screen), screen), fine = floor(level), join = smoothstep(.12, .88, level - fine);
  vec2 here = homeOf(dot_.xy, fine, screen), there = homeOf(dot_.xy, fine + 1., screen);
  float radius = uCell[screen] * exp2(fine) * radiusFor(toneAt(here, fine, screen));
  if (join > 0.) radius = mix(radius, uCell[screen] * exp2(fine + 1.) * radiusFor(toneAt(there, fine + 1., screen)), join);
  vScreen = screen;
  vRadius = radius;
  vAt = aCorner * (radius + 1.);
  gl_Position = radius < .12 ? vec4(2, 2, 2, 1) : toClip(mix(here, there, join) + texelFetch(uOffset, at, 0).xy + vAt);
}`;
export const halftoneFragment = `${HEAD}
in vec2 vAt;
flat in float vRadius;
flat in int vScreen;
uniform float uSharpness;  // device pixels per CSS pixel
out vec4 color;
void main() {
  float ink = clamp((vRadius - length(vAt)) * uSharpness + .5, 0., 1.) * min(1., vRadius * uSharpness * 1.4);
  color = vScreen % 2 == 0 ? vec4(ink, 0., 0., 1.) : vec4(0., ink, 0., 1.);
}`;

/* ---------- stems and leaves ---------- */

const PLATES = `
layout(location = 0) out vec4 black;
layout(location = 1) out vec4 orange;
`;

// No buffers: the corners follow from their number. First 144 for the stem, then 240 for each leaf.
export const plantVertex = `${HEAD}${NOISE}
uniform vec2 uSize;
uniform vec3 uView;
uniform vec3 uStem[3];     // the curve: root, middle, top
uniform vec4 uLeaves;      // angle of the first, length, how far they have grown, a number of its own
uniform float uGrown, uStemWidth;
out vec2 vAcross;          // distance from the middle line, half the width there
flat out float vLeaf;
${TO_CLIP}
vec2 toScreen(vec3 p) { return vec2(uView.y + (p.x - p.y) * .8660254 * uView.x, uView.z + ((p.x + p.y) * .5 - p.z) * uView.x); }

// The lion's teeth point back towards the root.
float teeth(float along, float luck) {
  float tooth = fract(along * 5.2 + luck);
  float body = .02 + .155 * smoothstep(0., .8, along) * (1. - smoothstep(.84, 1., along));
  return body * (along > .82 ? 1. : mix(.28, 1., pow(1. - tooth, 1.3)));
}
vec3 leaf(int number, float along, float side) {
  float angle = uLeaves.x + float(number) * 2.39996;
  float luck = hash(vec2(float(number) * 7.1 + .3, uLeaves.w * 37.));
  float size = uLeaves.y * (.72 + .5 * luck) * smoothstep(float(number) * .07, float(number) * .07 + .6, uLeaves.z);
  float width = size * teeth(along, luck);
  vec2 out_ = vec2(cos(angle), sin(angle)), across = vec2(-out_.y, out_.x);
  vec2 ground = uStem[0].xy + out_ * size * along * (1. - .1 * along) + across * (size * .13 * sin(along * 3.1 + luck * 6.) * along + side * width);
  return vec3(ground, uStem[0].z + .05 + size * (.66 * along - .62 * along * along * (.8 + .4 * luck)) + abs(side) * width * .35);
}

void main() {
  const float EDGE = 2.6;
  int corner = gl_VertexID % 6;
  float next = corner == 1 || corner == 2 || corner == 4 ? 1. : 0.;
  float side = corner == 2 || corner == 4 || corner == 5 ? 1. : -1.;
  vec2 p;
  float halfWidth;
  if (gl_VertexID < 144) {
    float t = (float(gl_VertexID / 6) + next) / 24.;
    vec3 a = mix(uStem[0], uStem[1], t), b = mix(uStem[1], uStem[2], t), here = mix(a, b, t);
    vec2 along = normalize(toScreen(here + (b - a) * .02) - toScreen(here));
    halfWidth = uStemWidth * (.56 - .17 * t);
    p = toScreen(here) + vec2(-along.y, along.x) * side * (halfWidth + EDGE);
    vLeaf = 0.;
  } else {
    int number = (gl_VertexID - 144) / 240;
    float along = (float((gl_VertexID - 144) % 240 / 6) + next) / 40. * .999;
    vec2 middle = toScreen(leaf(number, along, 0.)), rim = toScreen(leaf(number, along, side));
    halfWidth = length(rim - middle);
    p = rim + (rim - middle) / max(halfWidth, .01) * EDGE;
    vLeaf = 1.;
  }
  vAcross = vec2(side * (halfWidth + EDGE), halfWidth);
  gl_Position = uGrown < .02 ? vec4(2, 2, 2, 1) : toClip(p);
}`;
export const plantFragment = `${HEAD}${PLATES}
in vec2 vAcross;
flat in float vLeaf;
uniform float uSharpness, uInk;
void main() {
  float d = abs(vAcross.x);
  float ink = clamp((vAcross.y - d) * uSharpness + .5, 0., 1.);
  float edge = clamp((vAcross.y + 1.7 - d) * uSharpness + .5, 0., 1.); // a thin line of bare paper around it
  if (vLeaf > .5) ink *= 1. - .92 * smoothstep(1., .25, d) * smoothstep(1.6, 3., vAcross.y); // the vein
  black = uInk > .5 ? vec4(ink, 0., 0., edge) : vec4(0., 0., 0., ink);
  orange = uInk > .5 ? vec4(0) : vec4(ink, 0., 0., edge);
}`;

/* ---------- marks: see marks.js ---------- */

export const markVertex = `${HEAD}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aDot;   // x, y, radius, ink
layout(location = 2) in vec4 aLine;  // dx, dy, half its width, taper
layout(location = 3) in vec4 aMore;  // tuft, halo, erasing, squash
uniform vec2 uSize;
uniform float uSharpness;
out vec2 vAt;                        // along the line, and across it
flat out vec4 vDot, vLine, vMore;
${TO_CLIP}
void main() {
  bool erasing = aMore.z > .5, tuft = aMore.x > .5;
  float size = length(aLine.xy), reach = erasing ? 0. : size;
  float edge = 1. / uSharpness + aMore.y;
  vec2 along = size > .001 ? aLine.xy / size : vec2(1, 0), across = vec2(-along.y, along.x);
  float halfWidth = max(aDot.z, aLine.z * (tuft ? 2.6 : 1.)) + edge;
  float end = max(reach + aLine.z * (tuft ? 6.5 : 1.) + edge, halfWidth);
  vAt = vec2(aCorner.x < 0. ? -halfWidth : end, aCorner.y * halfWidth);
  vDot = aDot;
  vLine = vec4(reach, aLine.zw, 0.);
  vMore = aMore;
  gl_Position = toClip(aDot.xy + along * vAt.x + across * vAt.y);
}`;
export const markFragment = `${HEAD}${PLATES}
in vec2 vAt;
flat in vec4 vDot, vLine, vMore;
uniform float uSharpness;
float cover(float d) { return clamp(.5 - d * uSharpness, 0., 1.); }
void main() {
  float radius = vDot.z, ink = vDot.w, reach = vLine.x, width = vLine.y;
  if (vMore.z > .5) {
    float squash = max(vMore.w, .01);
    float gone = cover((length(vAt / vec2(squash, 1.)) - radius) * min(1., squash));
    black = orange = vec4(0., 0., 0., gone);
    return;
  }
  float line = 1e3;
  if (width > 0.) {
    float along = clamp(vAt.x, 0., reach);
    line = length(vAt - vec2(along, 0.)) - width * mix(1., vLine.z, along / max(reach, .001));
    if (vMore.x > .5) line = min(line, length((vAt - vec2(reach, 0.)) * vec2(.36, 1.)) - width * 2.2);
  }
  float dot_ = length(vAt) - radius;
  float covered = max(cover(dot_) * min(1., radius * uSharpness * 1.6), cover(line));
  float paper = max(covered, vMore.y > 0. ? cover(min(dot_, line) - vMore.y) : 0.);
  if (ink > .995) {
    black = vec4(covered, 0., 0., paper);
    orange = vec4(0);
    return;
  }
  float middle = ink > .005 ? max(cover(length(vAt) - radius * sqrt(ink)), cover(line) * step(.5, ink)) : 0.;
  orange = vec4(covered, 0., 0., paper);
  black = vec4(middle, 0., 0., max(max(covered, middle), paper));
}`;

/* ---------- the print ---------- */

// Prints both plates on paper. The orange one is a little out of place, and the ink does not cover evenly.
export const print = `${HEAD}${NOISE}
in vec2 uv;
out vec4 color;
uniform sampler2D uHalftone, uBlack, uOrange, uText;
uniform vec2 uSize;
uniform bool uNight;
uniform vec3 uAccent;      // the colour of the second ink
void main() {
  vec2 p = vec2(uv.x, 1. - uv.y) * uSize;
  float fibre = clouds(p * vec2(.35, .9)) * .5 + noise(p * 1.7) * .5;
  float strand = smoothstep(.985, 1., noise(vec2(p.x * .02 + p.y * .13, p.y * .02 - p.x * .11) * 2.3));
  vec3 paper = uNight
    ? vec3(.088, .084, .082) * (.82 + .36 * fibre) * (1. + strand * .5)
    : vec3(.962, .948, .905) * (.972 + .045 * fibre) * (1. - strand * .05);

  vec2 slip = uv - vec2(2.2, 1.2) / uSize;
  vec4 blackPlate = texture(uBlack, uv), orangePlate = texture(uOrange, slip), text = texture(uText, uv);
  float black = max((blackPlate.r + texture(uHalftone, uv).r * (1. - blackPlate.a)) * (1. - text.b), text.r);
  float orange = max((orangePlate.r + texture(uHalftone, slip).g * (1. - orangePlate.a)) * (1. - text.b), text.g);

  float thin = 1. - smoothstep(.3, .72, clouds(p * .006 + 4.) * .7 + noise(vec2(p.x * .055, p.y * .0015)) * .42);
  float blackGrain = noise(p * .9 + 3.) * .6 + noise(p * 2.3 + 7.) * .4;
  float orangeGrain = noise(p * .8 + 40.) * .6 + noise(p * 2.1 + 9.) * .4;
  black *= (1. - smoothstep(.66, .98, blackGrain + .09 * thin) * .3) * mix(1., .92, thin);
  orange *= (1. - smoothstep(.66, .98, orangeGrain + .1 * thin) * .3) * mix(1., .9, thin);

  vec3 result;
  if (uNight) {
    result = mix(paper, mix(uAccent, vec3(1), .04), orange * .96);
    result = mix(result, vec3(.94, .915, .85), black * .95);
  } else {
    result = paper * mix(vec3(1), pow(uAccent, vec3(1.06)), orange);
    result *= mix(vec3(1), vec3(.105, .108, .125), black * .965);
  }
  color = vec4(result, 1.);
}`;
