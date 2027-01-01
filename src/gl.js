// A small helper over WebGL2 for full-screen passes: programs, textures and
// off-screen targets. No libraries.

const VERTEX = `#version 300 es
  // one triangle big enough to cover the screen, made without any buffers
  void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`;
const HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\n';

const SHOW = `
  uniform sampler2D tScene;
  out vec4 outColor;
  void main() { outColor = vec4(pow(texelFetch(tScene, ivec2(gl_FragCoord.xy), 0).rgb, vec3(1.0 / 2.2)), 1.0); }`;

export class Painter {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This page needs WebGL 2, which this browser has turned off or does not have.');
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    this.canvas = canvas;
    this.part = null;   // [left, bottom, right, top] as shares of the picture, or null for all of it
    gl.bindVertexArray(gl.createVertexArray());
    this.programs = new Map();   // by their code: the same few are wanted over and over, and take long to make
    this.showProgram = this.program(SHOW);
  }

  resize(w, h) { this.canvas.width = w; this.canvas.height = h; }

  program(fragment) {
    if (!this.programs.has(fragment)) this.programs.set(fragment, this.makeProgram(fragment));
    return this.programs.get(fragment);
  }
  makeProgram(fragment) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, HEADER + fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const inputs = [];
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < count; i++) {
      const u = gl.getActiveUniform(p, i);
      inputs.push({ name: u.name, type: u.type, at: gl.getUniformLocation(p, u.name) });
    }
    return { p, inputs };
  }

  // Run a program over a whole target, or the canvas when target is null.
  draw(program, target, values) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.frame : null);
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    // only the part that is on screen, if the page has said which that is
    if (this.part) {
      const W = target ? target.w : this.canvas.width, H = target ? target.h : this.canvas.height, [x0, y0, x1, y1] = this.part;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(x0 * W), Math.floor(y0 * H), Math.ceil((x1 - x0) * W) + 1, Math.ceil((y1 - y0) * H) + 1);
    } else gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(program.p);
    let unit = 0;
    for (const { name, type, at } of program.inputs) {
      const v = values[name];
      if (v === undefined) throw new Error(`shader input ${name} was not given`);
      if (type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v);
        gl.uniform1i(at, unit++);
      } else if (type === gl.FLOAT) gl.uniform1f(at, v);
      else if (type === gl.FLOAT_VEC2) gl.uniform2f(at, v[0], v[1]);
      else if (type === gl.INT) gl.uniform1i(at, v);
      else throw new Error(`shader input ${name} has a type this helper does not set`);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Show a scene's colour as it is.
  show(texture) { this.draw(this.showProgram, null, { tScene: texture }); }

  // Copies what was just drawn on the canvas into `pixels`, bottom row first.
  read(pixels) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, this.canvas.width, this.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }

  texture(smooth, wrap = this.gl.CLAMP_TO_EDGE) {
    const gl = this.gl, t = gl.createTexture(), filter = smooth ? gl.LINEAR : gl.NEAREST;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  // From a picture. `photo` marks it as colour, so shaders read linear light,
  // and mirrors it past its edges.
  fromImage(image, { photo = false } = {}) {
    const gl = this.gl, t = this.texture(true, photo ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, photo ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    return t;
  }

  // Replace the picture in a texture made by fromImage; for things redrawn often.
  refresh(texture, image, { photo = false } = {}) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, photo ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  // From bytes, bottom row first, with one or four per pixel.
  fromBytes(w, h, bytes, { smooth = false } = {}) {
    const gl = this.gl, t = this.texture(smooth), one = bytes.length === w * h;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : gl.RGBA8, w, h, 0, one ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    return t;
  }

  // An off-screen target. Each layer is 'light' (written and read as linear
  // light, stored compactly) or 'plain' (numbers from 0 to 1).
  target(w, h, layers, { smooth = false } = {}) {
    const gl = this.gl, frame = gl.createFramebuffer();
    const textures = layers.map((kind) => {
      const t = this.texture(smooth);
      gl.texStorage2D(gl.TEXTURE_2D, 1, kind === 'light' ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h);
      return t;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return { frame, textures, w, h };
  }

  // The target every scene draws into: colour, and which way things point.
  sceneTarget(w, h) { return this.target(w, h, ['light', 'plain'], { smooth: true }); }

  free(...things) {
    for (const t of things) {
      if (t?.frame) { this.gl.deleteFramebuffer(t.frame); t.textures.forEach((x) => this.gl.deleteTexture(x)); }
      else if (t?.p) continue;   // programs are kept
      else if (t) this.gl.deleteTexture(t);
    }
  }
}
