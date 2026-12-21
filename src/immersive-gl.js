/**
 * Rendu WebGL de la vue immersive : le sol (carte + couche tactique, dessinés
 * en 2D) est drapé sur un maillage en relief réel, les bâtiments OSM sont
 * extrudés à leur hauteur réelle et les figurines sont des panneaux tournés
 * vers la caméra, masqués par les bâtiments qui les cachent.
 * Repère : pixels du sol (gx, gy) et hauteur h en pixels (1 m = pixelsPerMeter).
 */
import { cameraClipMatrix } from "./perspective.js";

const TERRAIN_VS = `
attribute vec3 aPos;
attribute vec2 aUv;
attribute float aShade;
uniform mat4 uCam;
varying vec2 vUv;
varying float vShade;
varying float vW;
void main() {
  gl_Position = uCam * vec4(aPos, 1.0);
  vUv = aUv;
  vShade = aShade;
  vW = gl_Position.w;
}`;

const TERRAIN_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec2 vUv;
varying float vShade;
varying float vW;
void main() {
  vec4 color = texture2D(uTex, vUv);
  color.rgb *= vShade;
  float fog = clamp((vW - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  gl_FragColor = vec4(mix(color.rgb, uFog, fog * 0.85), 1.0);
}`;

const BUILDING_VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aFacade;
attribute float aTone;
uniform mat4 uCam;
uniform mat4 uModel;
varying vec3 vNormal;
varying vec2 vFacade;
varying float vTone;
varying float vW;
void main() {
  gl_Position = uCam * (uModel * vec4(aPos, 1.0));
  vNormal = aNormal;
  vFacade = aFacade;
  vTone = aTone;
  vW = gl_Position.w;
}`;

const BUILDING_FS = `
precision mediump float;
uniform vec3 uLight;
uniform float uNight;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vNormal;
varying vec2 vFacade;
varying float vTone;
varying float vW;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 concrete = vec3(0.47, 0.46, 0.42);
  vec3 brick = vec3(0.45, 0.33, 0.27);
  vec3 plaster = vec3(0.56, 0.53, 0.46);
  vec3 base = vTone < 0.45 ? concrete : vTone < 0.75 ? plaster : brick;
  base *= 0.82 + fract(vTone * 7.31) * 0.22;
  vec3 color;
  float glow = 0.0;
  if (vFacade.y < 0.0) {
    // Toit : plus sombre, taché.
    color = base * 0.62 * (0.85 + hash(floor(gl_FragCoord.xy / 6.0)) * 0.15);
  } else {
    // Façade : étages de 3,1 m, travées de 3,4 m, fenêtres sombres.
    vec2 cell = vec2(vFacade.x / 3.4, vFacade.y / 3.1);
    vec2 f = fract(cell);
    bool window = vFacade.y > 0.9 && f.x > 0.24 && f.x < 0.76 && f.y > 0.3 && f.y < 0.78;
    color = base;
    if (window) {
      float h = hash(floor(cell) + vec2(vTone * 91.0, vTone * 17.0));
      color = h < 0.18 ? vec3(0.05, 0.05, 0.05) : vec3(0.16, 0.18, 0.19);
      // La nuit, quelques fenêtres de survivants restent éclairées.
      if (h > 0.94) glow = uNight;
    }
  }
  float light = 0.48 + 0.52 * max(dot(normalize(vNormal), normalize(uLight)), 0.0);
  color *= light * (1.0 - uNight * 0.72);
  color += glow * vec3(1.0, 0.72, 0.36);
  float fog = clamp((vW - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  color = mix(color, uFog, fog * 0.9);
  // Les bâtiments plus proches que le survivant s'effacent pour le laisser voir.
  float alpha = mix(0.32, 1.0, smoothstep(0.78, 1.02, vW));
  gl_FragColor = vec4(color * alpha, alpha);
}`;

const SPRITE_VS = `
attribute vec3 aPos;
attribute vec2 aUv;
uniform mat4 uCam;
varying vec2 vUv;
void main() {
  gl_Position = uCam * vec4(aPos, 1.0);
  vUv = aUv;
}`;

const SPRITE_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec4 uTint;
uniform float uBright;
uniform float uAlpha;
uniform float uShadow;
varying vec2 vUv;
void main() {
  if (uShadow > 0.5) {
    float d = length(vUv * 2.0 - 1.0);
    float a = (1.0 - smoothstep(0.55, 1.0, d)) * 0.42 * uAlpha;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  vec4 color = texture2D(uTex, vUv);
  vec3 rgb = mix(color.rgb, uTint.rgb * max(color.r, max(color.g, color.b)), uTint.a) * uBright;
  float a = color.a * uAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(rgb * a, a);
}`;

function compile(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "shader");
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "programme");
  const info = { program, attribs: {}, uniforms: {} };
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES); i += 1) {
    const name = gl.getActiveAttrib(program, i).name;
    info.attribs[name] = gl.getAttribLocation(program, name);
  }
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i += 1) {
    const name = gl.getActiveUniform(program, i).name;
    info.uniforms[name] = gl.getUniformLocation(program, name);
  }
  return info;
}

function hexToVec(color) {
  const values = String(color).match(/\d+/g)?.map(Number) ?? [150, 150, 150];
  return values.slice(0, 3).map((value) => value / 255);
}

export const TERRAIN_COLUMNS = 56;
export const TERRAIN_ROWS = 40;

/**
 * Grille du sol : positions (gx, gy, h), UV dans le canvas du sol et ombrage
 * de relief (1 = plat). Les lignes sont resserrées vers le lointain.
 * @param {number} width largeur du canvas du sol
 * @param {number} height hauteur du canvas du sol
 * @param {(gx: number, gy: number) => number} heightAt hauteur en pixels
 * @param {{ x: number, y: number, z: number }} light direction de la lumière (repère du sol)
 */
export function terrainGrid(width, height, heightAt, light) {
  const cols = TERRAIN_COLUMNS;
  const rows = TERRAIN_ROWS;
  const heights = new Float32Array((cols + 1) * (rows + 1));
  const ys = [];
  for (let row = 0; row <= rows; row += 1) ys.push(height * (row / rows) ** 1.35);
  for (let row = 0; row <= rows; row += 1) {
    for (let col = 0; col <= cols; col += 1) heights[row * (cols + 1) + col] = heightAt((col / cols) * width, ys[row]);
  }
  const length = Math.hypot(light.x, light.y, light.z) || 1;
  const flat = light.z / length;
  const vertex = (col, row) => {
    const c = Math.max(0, Math.min(cols, col));
    const r = Math.max(0, Math.min(rows, row));
    return { x: (c / cols) * width, y: ys[r], h: heights[r * (cols + 1) + c] };
  };
  const data = [];
  const push = (col, row) => {
    const p = vertex(col, row);
    const left = vertex(col - 1, row);
    const right = vertex(col + 1, row);
    const up = vertex(col, row - 1);
    const down = vertex(col, row + 1);
    const dx = (right.h - left.h) / Math.max(1, right.x - left.x);
    // gy croît vers le bas de l'écran (sud) : pente nord-sud dans ce sens.
    const dy = (down.h - up.h) / Math.max(1, down.y - up.y);
    const n = { x: -dx, y: -dy, z: 1 };
    const nl = Math.hypot(n.x, n.y, n.z);
    const lit = (n.x * light.x + n.y * light.y + n.z * light.z) / (nl * length);
    const shade = Math.max(0.5, Math.min(1.3, 1 + (lit - flat) * 1.8));
    data.push(p.x, p.y, p.h, p.x / width, p.y / height, shade);
  };
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      push(col, row); push(col + 1, row); push(col + 1, row + 1);
      push(col, row); push(col + 1, row + 1); push(col, row + 1);
    }
  }
  return new Float32Array(data);
}

export class ImmersiveGL {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true, depth: true });
    if (!gl) throw new Error("WebGL indisponible");
    this.canvas = canvas;
    this.gl = gl;
    this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.terrain = compile(gl, TERRAIN_VS, TERRAIN_FS);
    this.buildings = compile(gl, BUILDING_VS, BUILDING_FS);
    this.sprites = compile(gl, SPRITE_VS, SPRITE_FS);
    this.groundTexture = gl.createTexture();
    this.terrainBuffer = gl.createBuffer();
    this.terrainCount = 0;
    this.terrainKey = "";
    this.buildingBuffer = gl.createBuffer();
    this.buildingCount = 0;
    this.buildingKey = "";
    this.spriteBuffer = gl.createBuffer();
    /** @type {Map<string, WebGLTexture>} */
    this.textures = new Map();
    this.lost = false;
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.lost = true;
    });
  }

  /** Le canvas du sol tient-il dans une texture ? */
  supports(width, height) {
    return !this.lost && width <= this.maxTexture && height <= this.maxTexture;
  }

  texture(image) {
    const gl = this.gl;
    let texture = this.textures.get(image.src);
    if (texture) return texture;
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.clampLinear();
    this.textures.set(image.src, texture);
    return texture;
  }

  clampLinear() {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  bindAttributes(info, layout, stride) {
    const gl = this.gl;
    let offset = 0;
    for (const [name, size] of layout) {
      const location = info.attribs[name];
      if (location !== undefined && location >= 0) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride * 4, offset * 4);
      }
      offset += size;
    }
  }

  /**
   * @param {{
   *   camera: any, ground: HTMLCanvasElement, dpr: number,
   *   terrainKey: string, terrainGrid: () => Float32Array,
   *   buildingKey: string, buildingMesh: () => Float32Array, model: Float32Array,
   *   light: number[], night: number, fog: string, figures: any[],
   *   frameOf: (figure: any) => { image: any, sx: number, sy: number, sw: number, sh: number } | null
   * }} scene
   */
  render(scene) {
    const gl = this.gl;
    const { camera } = scene;
    const width = Math.round(camera.width * scene.dpr);
    const height = Math.round(camera.height * scene.dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const cam = cameraClipMatrix(camera);
    const fog = hexToVec(scene.fog);
    // Brume du milieu du champ jusqu'au bord lointain du sol (w = 1 au survivant).
    const fogRange = [1 + camera.anchorY * camera.k * 0.45, 1 + camera.anchorY * camera.k];

    // Sol drapé.
    gl.bindTexture(gl.TEXTURE_2D, this.groundTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene.ground);
    this.clampLinear();
    if (this.terrainKey !== scene.terrainKey) {
      const grid = scene.terrainGrid();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, grid, gl.DYNAMIC_DRAW);
      this.terrainCount = grid.length / 6;
      this.terrainKey = scene.terrainKey;
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.useProgram(this.terrain.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainBuffer);
    this.bindAttributes(this.terrain, [["aPos", 3], ["aUv", 2], ["aShade", 1]], 6);
    gl.uniformMatrix4fv(this.terrain.uniforms.uCam, false, cam);
    gl.uniform3fv(this.terrain.uniforms.uFog, fog);
    gl.uniform2fv(this.terrain.uniforms.uFogRange, fogRange);
    gl.uniform1i(this.terrain.uniforms.uTex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.terrainCount);
    this.unbind(this.terrain);

    // Bâtiments extrudés.
    if (this.buildingKey !== scene.buildingKey) {
      const mesh = scene.buildingMesh();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buildingBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
      this.buildingCount = mesh.length / 9;
      this.buildingKey = scene.buildingKey;
    }
    if (this.buildingCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.buildings.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buildingBuffer);
      this.bindAttributes(this.buildings, [["aPos", 3], ["aNormal", 3], ["aFacade", 2], ["aTone", 1]], 9);
      gl.uniformMatrix4fv(this.buildings.uniforms.uCam, false, cam);
      gl.uniformMatrix4fv(this.buildings.uniforms.uModel, false, scene.model);
      gl.uniform3fv(this.buildings.uniforms.uLight, scene.light);
      gl.uniform1f(this.buildings.uniforms.uNight, scene.night);
      gl.uniform3fv(this.buildings.uniforms.uFog, fog);
      gl.uniform2fv(this.buildings.uniforms.uFogRange, fogRange);
      gl.drawArrays(gl.TRIANGLES, 0, this.buildingCount);
      this.unbind(this.buildings);
    }

    this.renderFigures(scene, cam);
    gl.depthMask(true);
  }

  renderFigures(scene, cam) {
    const gl = this.gl;
    const { camera } = scene;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.sprites.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuffer);
    this.bindAttributes(this.sprites, [["aPos", 3], ["aUv", 2]], 5);
    gl.uniformMatrix4fv(this.sprites.uniforms.uCam, false, cam);
    gl.uniform1i(this.sprites.uniforms.uTex, 0);
    const u = this.sprites.uniforms;
    // Vers le haut de l'écran sans changer de profondeur : (gy, h) = (−cos, sin).
    const upY = -camera.cos;
    const upH = camera.sin;
    const ordered = [...scene.figures].sort((a, b) => a.y - b.y);
    const quad = (points) => {
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    for (const figure of ordered) {
      const frame = scene.frameOf(figure);
      const h0 = figure.h ?? 0;
      const width = figure.height * (frame ? frame.sw / frame.sh : 0.5);
      // Ombre au sol, puis la figurine (et son fantôme si un bâtiment la cache).
      gl.depthMask(false);
      gl.uniform1f(u.uShadow, 1);
      gl.uniform1f(u.uAlpha, 1);
      const r = width * 0.34;
      quad([
        figure.x - r, figure.y - r * 0.6, h0, 0, 0, figure.x + r, figure.y - r * 0.6, h0, 1, 0, figure.x + r, figure.y + r * 0.6, h0, 1, 1,
        figure.x - r, figure.y - r * 0.6, h0, 0, 0, figure.x + r, figure.y + r * 0.6, h0, 1, 1, figure.x - r, figure.y + r * 0.6, h0, 0, 1
      ]);
      if (!frame?.image) continue;
      gl.uniform1f(u.uShadow, 0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture(frame.image));
      const iw = frame.image.width;
      const ih = frame.image.height;
      let u0 = frame.sx / iw;
      let u1 = (frame.sx + frame.sw) / iw;
      if (frame.flip) [u0, u1] = [u1, u0];
      const v0 = frame.sy / ih;
      const v1 = (frame.sy + frame.sh) / ih;
      const H = figure.height;
      const bottom = [figure.x, figure.y, h0];
      const top = [figure.x, figure.y + upY * H, h0 + upH * H];
      const points = [
        bottom[0] - width / 2, bottom[1], bottom[2], u0, v1,
        bottom[0] + width / 2, bottom[1], bottom[2], u1, v1,
        top[0] + width / 2, top[1], top[2], u1, v0,
        bottom[0] - width / 2, bottom[1], bottom[2], u0, v1,
        top[0] + width / 2, top[1], top[2], u1, v0,
        top[0] - width / 2, top[1], top[2], u0, v0
      ];
      gl.uniform4fv(u.uTint, frame.tint ?? [0, 0, 0, 0]);
      gl.uniform1f(u.uBright, frame.bright ?? 1);
      if (figure.player) {
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1f(u.uAlpha, 0.35);
        quad(points);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.uniform1f(u.uAlpha, 1);
      quad(points);
    }
    this.unbind(this.sprites);
  }

  unbind(info) {
    for (const location of Object.values(info.attribs)) if (location >= 0) this.gl.disableVertexAttribArray(location);
  }
}
