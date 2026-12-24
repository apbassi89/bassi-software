// Draws the page with WebGL 2, as if it were printed in two inks: a halftone of the keyboard,
// then the plants and all the loose dots on a black and an orange plate, then both plates on paper.

import { keyB, keys, KEY_HEIGHT } from './keyboard.js';
import { FIELDS, marks } from './marks.js';
import { smooth } from './math.js';
import * as shaders from './shaders.js';
import { world } from './world.js';

const SIDE = 416;             // the halftone's dots live in a texture this wide and high
const MOST_DOTS = SIDE * SIDE;
const MOST_OVALS = 128;
const MOST_PIXELS = 2;        // device pixels per CSS pixel; more does not look any sharper
const ANGLES = [45, 75, 45, 75].map((degrees) => degrees * Math.PI / 180);

const FORMATS = {
  rgba8: ['RGBA8', 'UNSIGNED_BYTE'],
  rgba16f: ['RGBA16F', 'HALF_FLOAT'],
  rgba32f: ['RGBA32F', 'FLOAT'],
};

// Throws if this browser cannot do it.
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!gl) throw new Error('No WebGL 2');
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No float textures');

  /* ---------- programs, textures and buffers ---------- */

  function program(vertex, fragment) {
    const made = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error([gl.getProgramInfoLog(made), ...gl.getAttachedShaders(made).map((s) => gl.getShaderInfoLog(s))].join('\n'));
    }

    // Uniforms are set by name; samplers get a texture unit of their own.
    const uniforms = {};
    let units = 0;
    const count = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS) ?? 0;
    for (let i = 0; i < count; i++) {
      const { name, type } = gl.getActiveUniform(made, i);
      const at = gl.getUniformLocation(made, name);
      const unit = type === gl.SAMPLER_2D ? units++ : 0;
      uniforms[name.replace('[0]', '')] = {
        [gl.FLOAT]: (v) => gl.uniform1f(at, v),
        [gl.FLOAT_VEC2]: (v) => gl.uniform2fv(at, v),
        [gl.FLOAT_VEC3]: (v) => gl.uniform3fv(at, v),
        [gl.FLOAT_VEC4]: (v) => gl.uniform4fv(at, v),
        [gl.BOOL]: (v) => gl.uniform1i(at, v),
        [gl.SAMPLER_2D](v) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, v.texture);
          gl.uniform1i(at, unit);
        },
      }[type];
    }
    return (values) => {
      gl.useProgram(made);
      for (const [name, value] of Object.entries(values)) uniforms[name]?.(value);
    };
  }

  function texture(format, width, height, source = null, { smooth = false, mipmaps = false } = {}) {
    const [internal, type] = FORMATS[format];
    const made = { texture: gl.createTexture(), width, height };
    gl.bindTexture(gl.TEXTURE_2D, made.texture);
    if (source instanceof HTMLCanvasElement) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl[internal], gl.RGBA, gl[type], source);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl[internal], width, height, 0, gl.RGBA, gl[type], source);
    }
    const filter = smooth ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
    return made;
  }

  // Something to draw into. It can have more than one layer.
  function target(textures) {
    const { width, height } = textures[0];
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.texture, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { ...textures[0], layers: textures, framebuffer, width, height };
  }

  function forget(...things) {
    for (const thing of things) {
      if (!thing) continue;
      if (thing.framebuffer) gl.deleteFramebuffer(thing.framebuffer);
      for (const { texture: t } of thing.layers ?? [thing]) gl.deleteTexture(t);
    }
  }

  function drawInto(goal) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, goal?.framebuffer ?? null);
    gl.viewport(0, 0, goal?.width ?? canvas.width, goal?.height ?? canvas.height);
  }

  const clear = (alpha) => {
    gl.clearColor(0, 0, 0, alpha);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  // A square for each instance, described by `fields` numbers in groups of four.
  function squares(most, fields) {
    const layout = gl.createVertexArray();
    gl.bindVertexArray(layout);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, most * fields * 4, gl.DYNAMIC_DRAW);
    for (let i = 1; i <= fields / 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    return {
      load(data, count) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * fields);
      },
      draw(first, last) {
        if (last <= first) return;
        gl.bindVertexArray(layout);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        for (let i = 1; i <= fields / 4; i++) {
          gl.vertexAttribPointer(i, 4, gl.FLOAT, false, fields * 4, first * fields * 4 + (i - 1) * 16);
        }
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, last - first);
      },
    };
  }

  const empty = gl.createVertexArray();
  function fillWindow(use, values, goal) {
    drawInto(goal);
    use(values);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const drawKeyboard = program(shaders.fullScreen, shaders.keyboard);
  const drawCopy = program(shaders.fullScreen, shaders.copy);
  const drawOvals = program(shaders.ovalVertex, shaders.ovalFragment);
  const moveOffsets = program(shaders.fullScreen, shaders.offsets);
  const drawHalftone = program(shaders.halftoneVertex(SIDE), shaders.halftoneFragment);
  const drawPlant = program(shaders.plantVertex, shaders.plantFragment);
  const drawMarks = program(shaders.markVertex, shaders.markFragment);
  const drawPrint = program(shaders.fullScreen, shaders.print);

  const markSquares = squares(marks.data.length / FIELDS, FIELDS);
  const ovalSquares = squares(MOST_OVALS, 8);
  const gridSquares = squares(1, 0);
  const ovals = new Float32Array(MOST_OVALS * 8);
  let offsetsNow = target([texture('rgba16f', SIDE, SIDE)]);
  let offsetsNext = target([texture('rgba16f', SIDE, SIDE)]);

  /* ---------- things that change with the window ---------- */

  let sharpness = 1;
  let sizes = null;        // uniforms that almost every program needs
  let texel = 2;           // CSS pixels per pixel of the keyboard's picture
  let keyData = null;
  let keyTexture = null;
  let picture = null;      // the bare keyboard
  let tone = null;         // the same with shadows, and room for the flowers
  let halftone = null;
  let plates = null;
  let text = null;
  let grid = null;
  let dotCount = 0;
  let stale = true;        // the picture has to be drawn again

  function placeDots(middle) {
    const { width, height, view, wide } = world;
    const small = Math.min(width, height) < 600;
    const scale = small ? 0.8 : Math.max(1, Math.sqrt(width * height / 1.9e6)); // so that there are always enough
    const fine = small ? 1.8 : 2.6 * Math.min(scale, 1.25);
    const cells = [4.2 * scale, 6.7 * scale, fine, fine * 1.12];
    const [bx, by] = view.toScreen(...keyB.middle, KEY_HEIGHT);
    const around = view.unit * 0.85;
    const boxes = [
      [0, 0, width, height], null, // nothing on the keyboard needs the coarse orange screen
      [bx - around, by - around * 0.8, bx + around, by + around * 0.8],
      [bx - around, by - around * 0.8, bx + around, by + around * 0.8],
    ];
    const data = new Float32Array(MOST_DOTS * 4);
    dotCount = 0;
    boxes.forEach((box, screen) => {
      if (!box) return;
      const cell = cells[screen];
      const [left, top, right, bottom] = [box[0] - cell, box[1] - cell, box[2] + cell, box[3] + cell];
      const [c, s] = [Math.cos(ANGLES[screen]), Math.sin(ANGLES[screen])];
      const reach = Math.ceil(Math.hypot(
        Math.max(Math.abs(left - middle[0]), Math.abs(right - middle[0])),
        Math.max(Math.abs(top - middle[1]), Math.abs(bottom - middle[1])),
      ) / cell) + 1;
      for (let j = -reach; j <= reach; j++) {
        for (let i = -reach; i <= reach; i++) {
          const x = middle[0] + (i * c - j * s) * cell;
          const y = middle[1] + (i * s + j * c) * cell;
          if (x < left || x > right || y < top || y > bottom || dotCount === MOST_DOTS) continue;
          data.set([i, j, screen, Math.random()], dotCount++ * 4);
        }
      }
    });
    forget(grid?.uDots);
    grid = { uDots: texture('rgba32f', SIDE, SIDE, data), uMiddle: middle, uCell: cells };
    texel = wide ? 2.4 : 1.6;
  }

  // `scale` lowers the resolution on machines that need it. `paintText` draws the logo and the small text.
  function resize(scale, middle, paintText) {
    const { width, height, view } = world;
    sharpness = Math.min(devicePixelRatio || 1, MOST_PIXELS) * scale;
    canvas.width = Math.max(1, Math.round(width * sharpness));
    canvas.height = Math.max(1, Math.round(height * sharpness));
    sizes = { uSize: [width, height], uView: [view.unit, view.left, view.top], uSharpness: sharpness };
    placeDots(middle);
    forget(picture, tone, halftone, plates, text);
    const small = [Math.ceil(width / texel), Math.ceil(height / texel)];
    const full = [canvas.width, canvas.height];
    picture = target([texture('rgba8', ...small)]);
    tone = target([texture('rgba8', ...small, null, { smooth: true, mipmaps: true })]);
    halftone = target([texture('rgba8', ...full, null, { smooth: true })]);
    plates = target([texture('rgba8', ...full, null, { smooth: true }), texture('rgba8', ...full, null, { smooth: true })]);
    text = texture('rgba8', ...full, paintText(...full, sharpness), { smooth: true });
    stale = true;
  }

  function loadKeys() {
    keyData ??= new Float32Array(64 * 6 * 4);
    for (const key of keys) {
      for (let i = key.x * 4; i < (key.x + key.width) * 4; i++) {
        keyData.set([key.middle[0], key.width / 2, key.depth, key.tone], (key.row * 64 + i) * 4);
      }
    }
    if (!keyTexture) keyTexture = texture('rgba32f', 64, 6, keyData);
    gl.bindTexture(gl.TEXTURE_2D, keyTexture.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 6, gl.RGBA, gl.FLOAT, keyData);
  }

  /* ---------- every frame ---------- */

  function drawTone(plants) {
    const { night } = world;
    if (stale) {
      loadKeys();
      fillWindow(drawKeyboard, { ...sizes, uKeys: keyTexture, uNight: night }, picture);
      stale = false;
    }
    fillWindow(drawCopy, { uFrom: picture }, tone);

    let count = 0;
    const add = (oval, black, orange, softness) => ovals.set([...oval, black, orange, softness, 0], count++ * 8);
    for (const { shadow } of plants) {
      if (shadow) add([shadow[0], shadow[1], shadow[2], shadow[2] * 0.577], (night ? 0.5 : 0.24) * Math.min(1, shadow[3]), 0, 0.22);
    }
    const shadows = count;
    for (const { cover, sun } of plants) if (cover) add(cover, 1, 1, sun ? 0.03 : 0.1);
    ovalSquares.load(ovals, count);
    gl.enable(gl.BLEND);
    drawOvals({ ...sizes, uFine: false });
    if (night) gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR); // at night the ink is the light, so shadows take it away
    else gl.blendFunc(gl.ONE, gl.ONE);
    ovalSquares.draw(0, shadows);
    drawOvals({ uFine: true });
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR);
    ovalSquares.draw(shadows, count);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, tone.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function drawDots({ dt, pointer, gust, rings, level }) {
    const shared = { ...grid, uRings: rings, uLevel: level };
    fillWindow(moveOffsets, {
      ...shared, uOffset: offsetsNow, uStep: dt, uTime: world.time, uGust: gust,
      uPointer: [pointer.x, pointer.y, pointer.vx, pointer.vy], uReach: pointer.reach * 0.65, uRuffle: grid.uCell[0] * 1.5,
    }, offsetsNext);
    [offsetsNow, offsetsNext] = [offsetsNext, offsetsNow];

    drawInto(halftone);
    clear(1);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX); // dots that touch run together
    drawHalftone({ ...sizes, ...shared, uOffset: offsetsNow, uTone: tone, uTexel: texel });
    gridSquares.draw(0, dotCount);
    gl.blendEquation(gl.FUNC_ADD);
  }

  // Plants from the back to the front, then everything in the air and in the letters.
  function drawPlates(plants, flying) {
    drawInto(plates);
    clear(0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    markSquares.load(marks.data, marks.count);
    for (const plant of plants) {
      drawPlant({
        ...sizes, uStem: plant.stem.flat(), uGrown: plant.grown, uStemWidth: plant.stemWidth, uInk: plant.stemInk,
        uLeaves: [plant.leafAngle, plant.leafSize, smooth(0.05, 0.8, plant.grown), plant.random],
      });
      gl.bindVertexArray(empty);
      gl.drawArrays(gl.TRIANGLES, 0, plant.leafSize ? 144 + 240 * 6 : 144);
      drawMarks(sizes);
      markSquares.draw(plant.firstMark, plant.lastMark);
    }
    drawMarks(sizes);
    markSquares.draw(flying, marks.count);
    gl.disable(gl.BLEND);
  }

  return {
    resize,
    // The keys moved, or day turned into night.
    refresh() { stale = true; },
    draw(frame) {
      drawTone(frame.plants);
      drawDots(frame);
      drawPlates(frame.plants, frame.flying);
      const [uBlack, uOrange] = plates.layers;
      fillWindow(drawPrint, { ...sizes, uHalftone: halftone, uBlack, uOrange, uText: text, uNight: world.night, uAccent: world.accent }, null);
    },
  };
}
