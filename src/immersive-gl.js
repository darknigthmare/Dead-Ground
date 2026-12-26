/**
 * Rendu WebGL de la vue immersive : le sol (carte + couche tactique, dessinés
 * en 2D) est drapé sur un maillage en relief réel, les bâtiments OSM sont
 * extrudés à leur hauteur réelle et les figurines sont des panneaux tournés
 * vers la caméra, masqués par les bâtiments qui les cachent.
 * Repère : pixels du sol (gx, gy) et hauteur h en pixels (1 m = pixelsPerMeter).
 */
import { cameraClipMatrix } from "./perspective.js";
import { CLOUD_SCALE, MIE, OZONE, RAYLEIGH, SKY_EXPOSURE } from "./atmosphere.js";

const glslFloat = (value) => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const RAYLEIGH_GLSL = RAYLEIGH.map(glslFloat).join(", ");
const MIE_GLSL = glslFloat(MIE);
const OZONE_GLSL = OZONE.map(glslFloat).join(", ");
const SKY_EXPOSURE_GLSL = glslFloat(SKY_EXPOSURE);

/**
 * Champ de nuages commun au ciel et aux ombres portées : une couverture 2D
 * (bruit fractal ancré au monde, poussé par le vent) seuillée par la météo.
 * q = position monde (m) / CLOUD_SCALE.
 */
const CLOUD_GLSL = `
uniform float uCoverage;
float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cFbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * cNoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    amp *= 0.5;
  }
  return sum / 0.9375;
}
float cloudCover(vec2 q) {
  float threshold = mix(0.72, 0.18, uCoverage);
  return clamp((cFbm(q) - threshold) / 0.22, 0.0, 1.0);
}`;

/** Ombre des nuages au sol : couverture au point où le rayon du soleil traverse la couche. */
const CLOUD_SHADOW_GLSL = `
uniform vec3 uSunDir;
uniform vec2 uWind;
uniform float uCloudMid;
uniform float uShadowStrength;
float cloudShadow(vec2 world) {
  vec2 lean = uSunDir.xy / max(uSunDir.z, 0.25) * uCloudMid;
  return 1.0 - uShadowStrength * cloudCover((world + lean + uWind) / ${CLOUD_SCALE.toFixed(1)});
}`;

const SKY_VS = `
attribute vec2 aPos;
varying vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/**
 * Ciel physique (diffusion simple Rayleigh + Mie, même formule que
 * skyRadiance) et nuages volumétriques : marche de rayon dans la couche
 * nuageuse, éclairée par un échantillon vers le soleil (Beer + effet poudre).
 */
const SKY_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform mat4 uInvCam;
uniform mat3 uToWorld;
uniform vec2 uViewNdc;
uniform vec4 uRect;
uniform vec3 uCamPos;
uniform vec3 uMoon;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uFog;
uniform float uHaze;
uniform float uOvercast;
uniform float uDensity;
uniform float uBottom;
uniform float uTop;
uniform float uTime;
uniform float uFlash;
uniform float uStars;
varying vec2 vNdc;
${CLOUD_GLSL}
${CLOUD_SHADOW_GLSL}
const vec3 RAYLEIGH = vec3(${RAYLEIGH_GLSL});
const float MIE = ${MIE_GLSL};
const vec3 OZONE = vec3(${OZONE_GLSL});
vec3 scatter(vec3 dir, vec3 body, float power, vec3 tint) {
  float z = max(dir.z, 0.0);
  float mu = dot(dir, body);
  float viewMass = 1.0 / (z + 0.1);
  float bodyMass = 1.0 / (max(body.z, -0.05) + 0.06);
  float fade = clamp((body.z + 0.12) / 0.14, 0.0, 1.0);
  float g = 0.76;
  float phaseR = 0.75 * (1.0 + mu * mu);
  float phaseM = 0.08 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  vec3 total = RAYLEIGH + vec3(MIE * uHaze);
  vec3 s = (RAYLEIGH * phaseR + vec3(MIE * uHaze * phaseM)) / total * (1.0 - exp(-total * viewMass));
  return power * tint * fade * s * exp(-(total * 0.7 + OZONE) * bodyMass);
}
vec3 skyLinear(vec3 dir) {
  vec3 r = scatter(dir, uSunDir, 1.0, vec3(1.0)) + scatter(dir, uMoon, 0.035, vec3(0.75, 0.85, 1.0));
  float grey = (r.x + r.y + r.z) / 3.0;
  return (r + (vec3(grey * 0.8) - r) * uOvercast) * (1.0 - uOvercast * 0.5) + vec3(0.004, 0.007, 0.016);
}
float density(vec3 p, float detail) {
  vec2 q = (p.xy + uWind) / ${CLOUD_SCALE.toFixed(1)};
  float c = cloudCover(q);
  float h = (p.z - uBottom) / (uTop - uBottom);
  // Dômes de cumulus : plus le nuage est dense, plus il monte ; bords érodés.
  float shape = c * smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(c * 0.85, c * 0.85 + 0.12, h));
  return max(0.0, shape - detail * 0.22 * cNoise(q * 9.0 + vec2(h * 3.0, uTime * 0.01)));
}
void main() {
  vec2 ndc = mix(uRect.xy, uRect.zw, vNdc * 0.5 + 0.5);
  vec4 a = uInvCam * vec4(ndc, -1.0, 1.0);
  vec4 b = uInvCam * vec4(ndc, 1.0, 1.0);
  vec3 dir = normalize(uToWorld * (b.xyz / b.w - a.xyz / a.w));
  if (dir.z < -0.002) {
    gl_FragColor = vec4(uFog, 1.0);
    return;
  }
  vec3 sky = skyLinear(dir);
  // Soleil et lune.
  float mu = dot(dir, uSunDir);
  sky += uSunColor * smoothstep(0.99975, 0.99988, mu) * 18.0 * (1.0 - uOvercast);
  sky += vec3(0.75, 0.82, 0.95) * smoothstep(0.99982, 0.99992, dot(dir, uMoon)) * 0.9 * (1.0 - uOvercast);
  // Étoiles fixes dans le ciel (elles tournent avec la caméra).
  if (uStars > 0.0) {
    vec2 cell = dir.xy / (1.0 + dir.z) * 260.0;
    float h = cHash(floor(cell));
    float star = step(0.9965, h) * smoothstep(0.5, 0.0, length(fract(cell) - 0.5));
    sky += vec3(0.9, 0.93, 1.0) * star * uStars * (0.6 + 0.4 * sin(uTime * 2.0 + h * 600.0)) * smoothstep(0.0, 0.15, dir.z);
  }
  // Nuages : marche dans la couche, du bas au sommet ou jusqu'à 28 km.
  vec3 cloud = vec3(0.0);
  float transmit = 1.0;
  if (dir.z > 0.003 && uCoverage > 0.01) {
    float t0 = max(0.0, (uBottom - uCamPos.z) / dir.z);
    float t1 = min((uTop - uCamPos.z) / dir.z, 28000.0);
    if (t1 > t0) {
      const int STEPS = 18;
      float dt = (t1 - t0) / float(STEPS);
      float t = t0 + dt * cHash(gl_FragCoord.xy);
      float g = 0.6;
      float phase = mix(1.0, (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.25, 0.5);
      vec3 lightColor = uSunColor * (1.0 - uOvercast * 0.7) + vec3(0.12, 0.14, 0.2) * uFlash * 8.0;
      for (int i = 0; i < STEPS; i++) {
        vec3 p = uCamPos + dir * t;
        float d = density(p, 1.0) * uDensity;
        if (d > 0.001) {
          float toward = (uTop - uBottom) * 0.35;
          float dl = density(p + uSunDir * toward, 0.0) * uDensity;
          float sunT = exp(-dl * toward * 0.006) * (1.0 - exp(-d * 4.0));
          float h = (p.z - uBottom) / (uTop - uBottom);
          vec3 lit = lightColor * sunT * phase * 2.2 + uSkyAmbient * (0.45 + 0.75 * h);
          float stepT = exp(-d * dt * 0.0045);
          cloud += transmit * (1.0 - stepT) * lit;
          transmit *= stepT;
          if (transmit < 0.03) break;
        }
        t += dt;
      }
      // Perspective aérienne : les nuages lointains se fondent dans le ciel.
      float far = 1.0 - exp(-t0 / 16000.0);
      cloud = mix(cloud, skyLinear(dir) * (1.0 - transmit), far);
    }
  }
  vec3 color = sky * transmit + cloud;
  vec3 mapped = 1.0 - exp(-color * ${SKY_EXPOSURE_GLSL});
  // Au ras de l'horizon, le ciel rejoint la brume posée sur le sol.
  mapped = mix(mapped, uFog, exp(-max(dir.z, 0.0) * 30.0));
  gl_FragColor = vec4(mapped, 1.0);
}`;

const BLIT_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uHdr;
varying vec2 vNdc;
void main() {
  // Léger flou en croix : fond le grain de la marche de rayon à mi-résolution.
  vec2 uv = vNdc * 0.5 + 0.5;
  vec4 sum = texture2D(uTex, uv) * 0.4;
  sum += texture2D(uTex, uv + vec2(uTexel.x, 0.0)) * 0.15;
  sum += texture2D(uTex, uv - vec2(uTexel.x, 0.0)) * 0.15;
  sum += texture2D(uTex, uv + vec2(0.0, uTexel.y)) * 0.15;
  sum += texture2D(uTex, uv - vec2(0.0, uTexel.y)) * 0.15;
  gl_FragColor = vec4(sum.rgb * uHdr, sum.a);
}`;

/**
 * Post-traitement HDR. La scène est rendue dans une texture (demi-flottants
 * si possible, sinon 8 bits avec une marge ×2), puis :
 * 1. extraction des hautes lumières (au-delà du blanc) à quart de résolution,
 * 2. flou gaussien séparable en deux passes (bloom),
 * 3. composition : anticrénelage FXAA, bloom, éblouissement du soleil, courbe
 *    filmique ACES en lumière linéaire et retour au gamma de l'écran.
 */
const POST_COMMON = `
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uDecode;
varying vec2 vNdc;
vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
`;

const BRIGHT_FS = `${POST_COMMON}
uniform float uThreshold;
uniform float uBloomStore;
void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  vec4 s = texture2D(uTex, uv + uTexel * vec2(-1.0, -1.0)) + texture2D(uTex, uv + uTexel * vec2(1.0, -1.0))
    + texture2D(uTex, uv + uTexel * vec2(-1.0, 1.0)) + texture2D(uTex, uv + uTexel * vec2(1.0, 1.0));
  vec3 c = toLinear(s.rgb * 0.25 * uDecode);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Seuil doux : seules les sources plus claires que le blanc rayonnent.
  float knee = clamp((l - uThreshold) / max(l, 0.0001), 0.0, 1.0);
  gl_FragColor = vec4(c * knee * uBloomStore, 1.0);
}`;

const BLUR_FS = `${POST_COMMON}
uniform vec2 uDir;
void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  vec2 o1 = uDir * uTexel * 1.3846;
  vec2 o2 = uDir * uTexel * 3.2308;
  vec4 c = texture2D(uTex, uv) * 0.2270;
  c += (texture2D(uTex, uv + o1) + texture2D(uTex, uv - o1)) * 0.3162;
  c += (texture2D(uTex, uv + o2) + texture2D(uTex, uv - o2)) * 0.0703;
  gl_FragColor = c;
}`;

const COMPOSITE_FS = `${POST_COMMON}
uniform sampler2D uBloom;
uniform float uBloomGain;
uniform float uExposure;
uniform vec3 uSunScreen;
uniform vec3 uGlare;
uniform float uAspect;
float luma(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)); }
vec4 tap(vec2 uv) { return texture2D(uTex, uv); }
// FXAA (version légère) : la scène rendue hors écran n'a plus l'anticrénelage matériel.
vec4 fxaa(vec2 uv) {
  vec4 m = tap(uv);
  float lM = luma(m);
  float lNW = luma(tap(uv + uTexel * vec2(-1.0, -1.0)));
  float lNE = luma(tap(uv + uTexel * vec2(1.0, -1.0)));
  float lSW = luma(tap(uv + uTexel * vec2(-1.0, 1.0)));
  float lSE = luma(tap(uv + uTexel * vec2(1.0, 1.0)));
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.03, lMax * 0.125)) return m;
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uTexel;
  vec4 a = 0.5 * (tap(uv - dir * 0.1667) + tap(uv + dir * 0.1667));
  vec4 b = a * 0.5 + 0.25 * (tap(uv - dir * 0.5) + tap(uv + dir * 0.5));
  float lB = luma(b);
  return (lB < lMin || lB > lMax) ? a : b;
}
// Courbe filmique ACES (ajustement de Narkowicz).
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  vec4 s = fxaa(uv);
  float a = s.a;
  if (a < 0.002) { gl_FragColor = vec4(0.0); return; }
  vec3 hdr = toLinear(s.rgb * uDecode / a) * uExposure;
  hdr += texture2D(uBloom, uv).rgb * uBloomGain;
  // Éblouissement autour du soleil quand il est dans le champ et non caché.
  if (uSunScreen.z > 0.0) {
    // Caché par un bâtiment ? Le pixel du soleil doit être du ciel clair.
    float open = smoothstep(0.5, 0.8, luma(tap(clamp(uSunScreen.xy, 0.0, 1.0))) * uDecode);
    vec2 d = (uv - uSunScreen.xy) * vec2(uAspect, 1.0);
    float r = length(d);
    hdr += uGlare * uSunScreen.z * open * (exp(-r * 9.0) * 0.35 + exp(-r * 45.0) * 1.2);
  }
  vec3 mapped = pow(aces(hdr), vec3(1.0 / 2.2));
  gl_FragColor = vec4(mapped * a, a);
}`;

/**
 * Ombres portées : carte de profondeur des volumes vue du soleil (projection
 * orthographique dans le repère des volumes, en mètres), profondeur rangée
 * dans une texture RGBA (WebGL 1), lue avec un filtrage PCF 2×2 bilinéaire.
 */
const SHADOW_GLSL = `
uniform sampler2D uShadowMap;
uniform mat4 uLightMat;
uniform float uShadowOn;
uniform float uShadowTexel;
uniform float uShadowSoft;
uniform float uCheap;
float unpackDepth(vec4 c) { return dot(c, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0)); }
float shadowTap(vec2 uv, float depth) { return step(depth, unpackDepth(texture2D(uShadowMap, uv))); }
// Bruit à gradient entrelacé : tourne les échantillons d'un pixel à l'autre (pas de motif visible).
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
// Disque de Vogel : n points répartis en spirale dorée, tournés de rot.
vec2 vogel(int i, float n, float rot) {
  float fi = float(i);
  float a = fi * 2.39996 + rot;
  return sqrt((fi + 0.5) / n) * vec2(cos(a), sin(a));
}
float pcf2(vec2 uv, float depth) {
  vec2 texel = uv / uShadowTexel - 0.5;
  vec2 f = fract(texel);
  vec2 base = (floor(texel) + 0.5) * uShadowTexel;
  float a = shadowTap(base, depth);
  float b = shadowTap(base + vec2(uShadowTexel, 0.0), depth);
  float c = shadowTap(base + vec2(0.0, uShadowTexel), depth);
  float d = shadowTap(base + vec2(uShadowTexel), depth);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Ombres douces à pénombre variable (PCSS) : nette au pied du mur, floue loin
// de l'obstacle, selon la taille apparente du soleil (élargie par les nuages).
float sunVisibility(vec3 modelPos) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 lp = uLightMat * vec4(modelPos, 1.0);
  vec2 uv = lp.xy * 0.5 + 0.5;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 1.0;
  float depth = lp.z * 0.5 + 0.5 - 0.0009;
  // Fondu vers le bord de la zone couverte : pas de coupure franche au loin.
  float edge = smoothstep(1.0, 0.85, max(abs(lp.x), abs(lp.y)));
  if (uCheap > 0.5) return mix(1.0, pcf2(uv, depth), edge);
  float rot = ign(gl_FragCoord.xy) * 6.2832;
  float blockers = 0.0;
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float d = unpackDepth(texture2D(uShadowMap, uv + vogel(i, 8.0, rot) * uShadowTexel * 10.0));
    if (d < depth) { blockers += 1.0; sum += d; }
  }
  if (blockers < 0.5) return 1.0;
  float pen = clamp((depth - sum / blockers) * uShadowSoft, uShadowTexel * 1.2, uShadowTexel * 9.0);
  float lit = 0.0;
  for (int i = 0; i < 16; i++) lit += shadowTap(uv + vogel(i, 16.0, rot) * pen, depth);
  return mix(1.0, lit / 16.0, edge);
}
float sunVisHard(vec3 p) {
  vec4 lp = uLightMat * vec4(p, 1.0);
  vec2 uv = lp.xy * 0.5 + 0.5;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 1.0;
  return shadowTap(uv, lp.z * 0.5 + 0.5 - 0.0015);
}`;

/**
 * Brouillard volumétrique : lumière du soleil diffusée par l'air (fonction de
 * phase de Henyey-Greenstein, forte à contre-jour), marchée sur 8 pas entre
 * l'œil et le point vu à travers la carte d'ombre : les bâtiments découpent
 * des rayons de lumière et des volumes d'ombre dans la brume.
 */
const VOLUME_GLSL = `
uniform vec3 uEyeModel;
uniform vec3 uSunModel;
uniform float uFogDensity;
uniform vec3 uScatter;
vec3 inscatter(vec3 p) {
  if (uFogDensity <= 0.0) return vec3(0.0);
  vec3 ray = p - uEyeModel;
  float dist = length(ray);
  vec3 dir = ray / max(dist, 0.001);
  float len = min(dist, 240.0);
  float mu = dot(dir, uSunModel);
  float hg = 0.0796 * 0.64 / pow(1.36 - 1.2 * mu, 1.5);
  float vis = 1.0;
  if (uCheap < 0.5 && uShadowOn > 0.5) {
    float j = ign(gl_FragCoord.xy + 17.0);
    vis = 0.0;
    for (int i = 0; i < 8; i++) vis += sunVisHard(p - dir * len * ((float(i) + j) / 8.0));
    vis /= 8.0;
  }
  return uScatter * (hg * vis + 0.015) * (1.0 - exp(-uFogDensity * len));
}`;

const DEPTH_VS = `
attribute vec3 aPos;
uniform mat4 uLightMat;
void main() {
  gl_Position = uLightMat * vec4(aPos, 1.0);
}`;

const DEPTH_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
void main() {
  vec4 c = fract(gl_FragCoord.z * vec4(1.0, 255.0, 65025.0, 16581375.0));
  c -= c.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
  gl_FragColor = c;
}`;

/**
 * Eau : repérée dans le masque (couleurs OSM d'origine, #aad3df), animée par
 * des trains de vagues ancrés au monde (amplitude selon le vent), reflet du
 * ciel et des nuages (Fresnel de Schlick), reflet du soleil, écume des rives
 * et ronds de pluie. Tout en mètres du monde ; vue depuis l'œil de la caméra.
 */
const WATER_GLSL = `
uniform sampler2D uWater;
uniform float uWaterOn;
uniform vec2 uWaterTexel;
uniform vec3 uEye;
uniform mat3 uToWorld;
uniform float uTime;
uniform float uWaveAmp;
uniform float uRain;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uCloudColor;
uniform sampler2D uRefl;
uniform float uReflOn;
uniform vec2 uViewport;
const vec3 OSM_WATER = vec3(0.667, 0.827, 0.875);
float waterAt(vec2 uv) {
  vec4 m = texture2D(uWater, uv);
  return m.a * (1.0 - smoothstep(0.035, 0.1, distance(m.rgb, OSM_WATER)));
}
float waterMask(vec2 uv) {
  // Petite dilatation : les noms écrits sur l'eau ne la trouent pas.
  float w = waterAt(uv);
  w = max(w, min(waterAt(uv + vec2(uWaterTexel.x, 0.0)), waterAt(uv - vec2(uWaterTexel.x, 0.0))));
  w = max(w, min(waterAt(uv + vec2(0.0, uWaterTexel.y)), waterAt(uv - vec2(0.0, uWaterTexel.y))));
  return w;
}
vec2 waveSlope(vec2 p, vec2 dir, float length, float amp) {
  float k = 6.2832 / length;
  float omega = sqrt(9.81 * k);
  return dir * (amp * k * cos(dot(dir, p) * k - omega * uTime));
}
vec3 waterNormal(vec2 p, float calm) {
  vec2 slope = vec2(0.0);
  float a = uWaveAmp * calm;
  slope += waveSlope(p, vec2(0.86, 0.5), 7.3, 0.05 * a);
  slope += waveSlope(p, vec2(0.34, 0.94), 4.1, 0.032 * a);
  slope += waveSlope(p, vec2(-0.6, 0.8), 2.3, 0.018 * a);
  slope += waveSlope(p, vec2(0.97, -0.24), 1.3, 0.011 * a);
  // Clapot fin, en bruit qui dérive.
  vec2 q = p * 1.7 + vec2(uTime * 0.31, uTime * 0.17);
  float e = 0.15;
  float n = cNoise(q);
  slope += (vec2(cNoise(q + vec2(e, 0.0)) - n, cNoise(q + vec2(0.0, e)) - n) / e) * 0.05 * a;
  // Ronds de pluie : un impact par cellule de 0,8 m, l'onde s'élargit puis s'éteint.
  if (uRain > 0.0) {
    vec2 cell = floor(p / 0.8);
    vec2 local = fract(p / 0.8) - 0.5;
    float seed = cHash(cell);
    float phase = fract(uTime * 0.9 + seed);
    vec2 center = vec2(cHash(cell + 3.1), cHash(cell + 7.7)) * 0.5 - 0.25;
    float d = length(local - center);
    float ring = sin((d - phase * 0.45) * 60.0) * (1.0 - phase) * smoothstep(0.45, 0.0, abs(d - phase * 0.45) * 6.0);
    slope += (local - center) / max(d, 0.001) * ring * 0.35 * uRain;
  }
  return normalize(vec3(-slope, 1.0));
}
// Caustiques : filaments de lumière focalisés par les vagues sur le fond peu profond.
float caustics(vec2 p) {
  vec2 q = p + vec2(cNoise(p * 0.6 + uTime * 0.15), cNoise(p * 0.6 - uTime * 0.12 + 5.3)) * 1.6;
  float v = 1.0 - abs(sin(dot(q, vec2(1.9, 0.6)) + uTime * 0.9));
  v += 1.0 - abs(sin(dot(q, vec2(-0.7, 2.1)) - uTime * 0.7));
  v += 1.0 - abs(sin(dot(q, vec2(1.3, -1.5)) + uTime * 1.1));
  return pow(v / 3.0, 7.0) * 2.4;
}`;

const TERRAIN_VS = `
attribute vec3 aPos;
attribute vec2 aUv;
attribute float aShade;
uniform mat4 uCam;
uniform mat3 uDetailMat;
uniform mat3 uGroundWorld;
uniform mat4 uGroundModel;
varying vec2 vUv;
varying vec2 vDetail;
varying vec2 vWorld;
varying vec3 vModel;
varying vec3 vGround;
varying float vShade;
varying float vW;
void main() {
  gl_Position = uCam * vec4(aPos, 1.0);
  vGround = aPos;
  vWorld = (uGroundWorld * vec3(aPos.xy, 1.0)).xy;
  vModel = (uGroundModel * vec4(aPos, 1.0)).xyz;
  vUv = aUv;
  vDetail = (uDetailMat * vec3(aPos.xy, 1.0)).xy;
  vShade = aShade;
  vW = gl_Position.w;
}`;

const TERRAIN_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform sampler2D uDetail;
uniform float uDetailOn;
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform vec3 uAmbient;
uniform vec3 uSunLight;
uniform float uNight;
uniform float uHdr;
uniform vec2 uDetailTexel;
uniform vec2 uGroundTexel;
uniform vec3 uSunGround;
varying vec2 vUv;
varying vec2 vDetail;
varying vec2 vWorld;
varying vec3 vModel;
varying vec3 vGround;
varying float vShade;
varying float vW;
${CLOUD_GLSL}
${CLOUD_SHADOW_GLSL}
${SHADOW_GLSL}
${VOLUME_GLSL}
${WATER_GLSL}
float luma(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
void main() {
  vec4 color = texture2D(uTex, vUv);
  // Sol fin autour du survivant, fondu vers le sol général sur ses bords.
  float edge = min(min(vDetail.x, vDetail.y), min(1.0 - vDetail.x, 1.0 - vDetail.y));
  float detail = uDetailOn * smoothstep(0.0, 0.1, edge);
  // Carte de normales procédurale : le relief fin (pavés, herbe, gravats) est
  // tiré de la luminance du sol, plus sombre = creux.
  vec2 grad;
  if (detail > 0.0) {
    vec4 fine = texture2D(uDetail, vDetail);
    color = mix(color, fine, detail);
    float c0 = luma(fine.rgb);
    grad = vec2(luma(texture2D(uDetail, vDetail + vec2(uDetailTexel.x, 0.0)).rgb) - c0, luma(texture2D(uDetail, vDetail + vec2(0.0, uDetailTexel.y)).rgb) - c0) * detail;
  } else {
    float c0 = luma(color.rgb);
    grad = vec2(luma(texture2D(uTex, vUv + vec2(uGroundTexel.x, 0.0)).rgb) - c0, luma(texture2D(uTex, vUv + vec2(0.0, uGroundTexel.y)).rgb) - c0) * 0.5;
  }
  vec3 nb = normalize(vec3(-grad * 3.0, 1.0));
  float bump = clamp(max(dot(nb, uSunGround), 0.0) / max(uSunGround.z, 0.12), 0.0, 1.8);
  // Lumière du ciel + soleil direct voilé par l'ombre des nuages (la nuit est
  // déjà peinte dans le sol 2D).
  // Le sol relevé de 0,25 m évite l'acné d'ombre sur le relief.
  float sun = cloudShadow(vWorld) * sunVisibility(vModel + vec3(0.0, 0.0, 0.25));
  // Occlusion des creux (carte d'AO tirée du même relief fin).
  float cavity = clamp(1.0 + (luma(color.rgb) - 0.35) * 0.35, 0.82, 1.05);
  vec3 light = uAmbient * (0.86 + 0.14 * nb.z) * cavity + uSunLight * max(uSunDir.z, 0.0) * sun * mix(1.0, bump, 0.6);
  color.rgb *= vShade * mix(light, vec3(1.0), uNight);
  float water = uWaterOn > 0.5 ? waterMask(vUv) : 0.0;
  if (water > 0.01) {
    // Rive : de l'écume là où la terre est à moins de ~3 texels du masque.
    vec2 r = uWaterTexel * 3.0;
    float land = 4.0 - waterAt(vUv + vec2(r.x, 0.0)) - waterAt(vUv - vec2(r.x, 0.0)) - waterAt(vUv + vec2(0.0, r.y)) - waterAt(vUv - vec2(0.0, r.y));
    // Vagues lissées au loin (pas de scintillement sous le pixel).
    float calm = 1.0 - smoothstep(2.0, 6.0, vW);
    vec3 N = waterNormal(vWorld, calm);
    vec3 V = normalize(uToWorld * (uEye - vGround));
    vec3 R = reflect(-V, N);
    R.z = abs(R.z);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, sqrt(clamp(R.z, 0.0, 1.0)));
    // Nuages reflétés : le même champ que le ciel, au point où le rayon réfléchi les traverse.
    vec2 hit = vWorld + R.xy / max(R.z, 0.08) * uCloudMid;
    sky = mix(sky, uCloudColor, cloudCover((hit + uWind) / ${CLOUD_SCALE.toFixed(1)}) * 0.85 * smoothstep(0.02, 0.25, R.z));
    // Reflets plans : les bâtiments rendus en miroir sous le plan de l'eau, ondulés par les vagues.
    vec4 mirror = vec4(0.0);
    if (uReflOn > 0.5) mirror = texture2D(uRefl, gl_FragCoord.xy / uViewport + N.xy * 0.035);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    // Hauts-fonds près des rives : fond sableux et caustiques dansantes.
    vec2 rf = uWaterTexel * 9.0;
    float shallow = clamp((4.0 - waterAt(vUv + vec2(rf.x, 0.0)) - waterAt(vUv - vec2(rf.x, 0.0)) - waterAt(vUv + vec2(0.0, rf.y)) - waterAt(vUv - vec2(0.0, rf.y))) * 0.4, 0.0, 1.0);
    vec3 sunLit = uSunLight * max(uSunDir.z, 0.0) * sun;
    vec3 body = vec3(0.016, 0.05, 0.058) * (uAmbient * 1.8 + uSunLight * 0.35 * max(uSunDir.z, 0.0));
    body = mix(body, vec3(0.07, 0.085, 0.06) * (uAmbient + sunLit), shallow * 0.55);
    body += sunLit * caustics(vWorld * 0.8) * (0.08 + shallow * 0.3) * calm * (1.0 - uNight);
    vec3 wcolor = mix(body, sky, fresnel);
    // Reflet des bâtiments : bien lisible même vu d'en haut (eau calme d'un port), plein à l'horizon.
    wcolor = mix(wcolor, mirror.rgb / max(mirror.a, 0.001), mirror.a * mix(0.45, 0.95, fresnel));
    float glint = pow(max(dot(R, uSunDir), 0.0), 700.0) * 5.0 + pow(max(dot(R, uSunDir), 0.0), 60.0) * 0.12;
    wcolor += uSunLight * glint * sun * (1.0 - uNight);
    float foam = clamp(land * 0.5, 0.0, 1.0) * (0.55 + 0.45 * cNoise(vWorld * 2.3 + vec2(uTime * 0.4, -uTime * 0.25)));
    wcolor = mix(wcolor, (uAmbient + uSunLight * max(uSunDir.z, 0.0) * sun) * 0.85, foam * 0.75);
    color.rgb = mix(color.rgb, wcolor, water);
  }
  float fog = clamp((vW - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  vec3 rgb = mix(color.rgb, uFog, fog) + inscatter(vModel);
  gl_FragColor = vec4(rgb * uHdr, 1.0);
}`;

const BUILDING_VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aFacade;
attribute float aTone;
uniform mat4 uCam;
uniform mat4 uModel;
uniform mat3 uGroundWorld;
varying vec3 vNormal;
varying vec2 vFacade;
varying vec2 vWorld;
varying vec3 vModel;
varying float vTone;
varying float vW;
void main() {
  vModel = aPos;
  vec4 ground = uModel * vec4(aPos, 1.0);
  gl_Position = uCam * ground;
  vWorld = (uGroundWorld * vec3(ground.xy, 1.0)).xy;
  vNormal = aNormal;
  vFacade = aFacade;
  vTone = aTone;
  vW = gl_Position.w;
}`;

const BUILDING_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 uLight;
uniform float uNight;
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform float uPxPerMeter;
uniform vec3 uPlayer;
uniform vec3 uAmbient;
uniform vec3 uSunLight;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform float uHdr;
varying vec3 vNormal;
varying vec2 vFacade;
varying vec2 vWorld;
varying vec3 vModel;
varying float vTone;
varying float vW;
${CLOUD_GLSL}
${CLOUD_SHADOW_GLSL}
${SHADOW_GLSL}
${VOLUME_GLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Relief d'une façade (m) pour sa carte de normales : bandeaux d'étage en
// saillie, fenêtres en retrait avec appui, briques et joints ou enduit bosselé.
float facadeRelief(vec2 fc, float fine) {
  vec2 cell = vec2(fc.x / 3.4, fc.y / 3.1);
  vec2 f = fract(cell);
  float h = 0.05 * (1.0 - smoothstep(0.0, 0.05, f.y));
  if (fc.y >= 3.1) {
    float wx = smoothstep(0.28, 0.3, f.x) * (1.0 - smoothstep(0.7, 0.72, f.x));
    float wy = smoothstep(0.24, 0.26, f.y) * (1.0 - smoothstep(0.8, 0.82, f.y));
    h -= 0.12 * wx * wy;
    h += 0.04 * smoothstep(0.25, 0.27, f.x) * (1.0 - smoothstep(0.73, 0.75, f.x)) * smoothstep(0.18, 0.2, f.y) * (1.0 - smoothstep(0.25, 0.26, f.y));
  }
  if (vTone >= 0.75) {
    vec2 b = vec2(fc.x / 0.24 + 0.5 * mod(floor(fc.y / 0.08), 2.0), fc.y / 0.08);
    vec2 bf = min(fract(b), 1.0 - fract(b)) * vec2(0.24, 0.08);
    h -= 0.012 * (1.0 - smoothstep(0.0, 0.012, min(bf.x, bf.y))) * fine;
  } else {
    h += 0.01 * cNoise(fc * 2.5) * fine;
  }
  return h;
}
void main() {
  vec3 concrete = vec3(0.50, 0.49, 0.45);
  vec3 brick = vec3(0.50, 0.36, 0.29);
  vec3 plaster = vec3(0.66, 0.58, 0.47);
  vec3 base = vTone < 0.45 ? concrete : vTone < 0.75 ? plaster : brick;
  base *= 0.84 + fract(vTone * 7.31) * 0.22;
  vec3 color;
  float glow = 0.0;
  float glass = 0.0;
  vec3 Nf = normalize(vNormal);
  vec3 Nb = Nf;
  float cavity = 1.0;
  if (vFacade.y < 0.0) {
    float grain = hash(floor(vModel.xy * 2.0)) * 0.14;
    if (Nf.z > 0.2 && Nf.z < 0.97) {
      // Pan de toit : tuiles canal (terre cuite) ou ardoise, rangs et joints.
      vec3 tile = fract(vTone * 3.7) < 0.72 ? vec3(0.55, 0.27, 0.18) : vec3(0.27, 0.28, 0.3);
      vec2 across = normalize(vec2(-Nf.y, Nf.x) + 1e-4);
      float row = smoothstep(0.0, 0.12, fract(vModel.z * 3.4));
      float joint = smoothstep(0.0, 0.08, abs(fract(dot(vModel.xy, across) * 4.0) - 0.5) * 2.0);
      color = tile * (0.72 + 0.28 * row) * (0.85 + 0.15 * joint) * (0.88 + grain);
      // Normale des rangs de tuiles : chaque rang penche vers l'aval à sa base.
      Nb = normalize(Nf + vec3(normalize(Nf.xy + 1e-4), 0.0) * (0.5 - fract(vModel.z * 3.4)) * 0.45);
    } else if (Nf.z < 0.2) {
      // Acrotère : couvertine plus claire que le mur.
      color = base * 0.78 * (0.92 + grain * 0.5);
    } else {
      // Toit-terrasse : gravillons et taches.
      color = base * 0.6 * (0.86 + grain) * (0.9 + 0.1 * hash(floor(vModel.xy * 0.4)));
    }
  } else {
    // Façade : étages de 3,1 m, travées de 3,4 m ; le motif se fond au loin
    // (moins de quelques pixels par travée) pour éviter le moiré.
    vec2 cell = vec2(vFacade.x / 3.4, vFacade.y / 3.1);
    vec2 f = fract(cell);
    float detail = smoothstep(3.5, 9.0, 3.4 * uPxPerMeter / max(vW, 0.01));
    float h = hash(floor(cell) + vec2(vTone * 91.0, vTone * 17.0));
    // Crasse qui remonte du sol et bandeau à chaque étage.
    vec3 wall = base * (0.8 + 0.2 * smoothstep(0.0, 6.0, vFacade.y));
    wall *= 1.0 - 0.12 * step(f.y, 0.06) * detail;
    vec3 pattern = wall;
    if (vFacade.y < 3.1) {
      // Rez-de-chaussée : vitrines ou rideaux métalliques.
      bool shop = f.x > 0.12 && f.x < 0.88 && f.y > 0.06 && f.y < 0.78;
      if (shop) pattern = h < 0.5 ? vec3(0.34, 0.35, 0.36) * (0.85 + 0.15 * step(0.5, fract(f.y * 14.0))) : vec3(0.08, 0.1, 0.11);
    } else {
      bool window = f.x > 0.3 && f.x < 0.7 && f.y > 0.26 && f.y < 0.8;
      bool sill = f.x > 0.27 && f.x < 0.73 && f.y > 0.2 && f.y <= 0.26;
      if (sill) pattern = wall * 1.18;
      if (window) {
        if (h < 0.3) {
          // Volets fermés, à lames.
          vec3 shutter = h < 0.1 ? vec3(0.32, 0.38, 0.3) : h < 0.2 ? vec3(0.42, 0.33, 0.24) : vec3(0.36, 0.4, 0.43);
          pattern = shutter * (0.82 + 0.18 * step(0.5, fract(f.y * 16.0)));
        } else {
          // Vitre sombre : elle reflète le ciel et le soleil (plus bas, après l'éclairage).
          pattern = vec3(0.05, 0.06, 0.07);
          glass = h > 0.85 ? 0.35 : 1.0;
          if (h > 0.93) glow = uNight;
        }
      }
    }
    color = mix(wall * 0.9, pattern, detail);
    glow *= detail;
    glass *= detail;
    // Carte de normales et d'occlusion de la façade, fondue au loin (pas de moiré).
    if (detail > 0.01) {
      float fineMix = smoothstep(2.0, 6.0, 0.08 * uPxPerMeter / max(vW, 0.01));
      float e = 0.04;
      float h0 = facadeRelief(vFacade, fineMix);
      float dx = (facadeRelief(vFacade + vec2(e, 0.0), fineMix) - h0) / e;
      float dy = (facadeRelief(vFacade + vec2(0.0, e), fineMix) - h0) / e;
      vec3 T = vec3(-Nf.y, Nf.x, 0.0);
      Nb = normalize(Nf - (T * dx + vec3(0.0, 0.0, 1.0) * dy) * 0.9 * detail);
      cavity = mix(1.0, clamp(1.0 + h0 * 3.0, 0.62, 1.0), detail);
      // Linteau : le haut des fenêtres reste dans l'ombre de l'embrasure.
      if (vFacade.y >= 3.1 && f.x > 0.3 && f.x < 0.7 && f.y > 0.6 && f.y < 0.8) cavity *= mix(1.0, 0.7, detail);
    }
  }
  if (vTone < -4.5) {
    // Décor de rue : épave rouillée, épave calcinée, barrière de béton, toile de tente.
    glow = 0.0;
    glass = 0.0;
    Nb = Nf;
    cavity = 1.0;
    float rough = hash(floor(vFacade * 3.0) + vec2(vTone * 13.0, 0.0));
    if (vTone > -5.5) color = mix(vec3(0.42, 0.3, 0.2), vec3(0.3, 0.32, 0.3), step(0.6, rough));
    else if (vTone > -6.5) color = vec3(0.11, 0.1, 0.09) * (0.8 + 0.4 * rough);
    else if (vTone > -7.5) color = vec3(0.56, 0.55, 0.5) * (0.85 + 0.15 * rough);
    else color = vec3(0.34, 0.39, 0.27) * (0.85 + 0.15 * rough);
    // Vitres brisées des épaves (cabine) et toits plus sombres.
    if (vTone > -6.5 && vFacade.y > 1.0) color = mix(color, vec3(0.05, 0.06, 0.07), 0.75);
    if (vFacade.y < 0.0) color *= 0.8;
  } else if (vTone < -2.5) {
    // Fourgon : peinture kaki salie, bandeau de vitres sombres, pneus noirs.
    glow = 0.0;
    glass = 0.0;
    Nb = Nf;
    cavity = 1.0;
    if (vTone < -3.5) color = vec3(0.07, 0.07, 0.07);
    else if (vFacade.y < 0.0) color = vec3(0.28, 0.31, 0.21);
    else {
      color = vec3(0.34, 0.37, 0.25) * (0.75 + 0.25 * smoothstep(0.4, 1.2, vFacade.y));
      // Vitres de la cabine seulement ; la caisse est pleine, avec une bande de rouille basse.
      if (vTone < -3.15 && vFacade.y > 1.2 && vFacade.y < 1.8) color = vec3(0.08, 0.1, 0.12);
      if (vTone > -3.15 && vFacade.y < 0.75) color *= 0.8;
    }
  } else if (vTone < 0.0) {
    // Pièces de la base : bois de pieux (−1) ou tôle ondulée rouillée (−2), sans fenêtres.
    glow = 0.0;
    glass = 0.0;
    Nb = Nf;
    cavity = 1.0;
    bool wood = vTone > -1.5;
    float fine = smoothstep(2.0, 7.0, 0.3 * uPxPerMeter / max(vW, 0.01));
    if (vFacade.y < 0.0) {
      color = wood ? vec3(0.25, 0.19, 0.13) : vec3(0.29, 0.3, 0.29);
    } else if (wood) {
      float stake = vFacade.x / 0.3;
      float s = hash(vec2(floor(stake), 3.0));
      color = vec3(0.43, 0.32, 0.21) * (0.78 + 0.28 * s);
      color *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.14, fract(stake))) * fine;
      // Traverses clouées et pied plus sombre (terre, humidité).
      float rail = step(0.55, vFacade.y) * step(vFacade.y, 0.72) + step(1.55, vFacade.y) * step(vFacade.y, 1.72);
      color *= 1.0 - 0.18 * rail * fine;
      color *= 0.72 + 0.28 * smoothstep(0.0, 0.6, vFacade.y);
    } else {
      float rib = 0.5 + 0.5 * sin(vFacade.x * 41.9);
      color = vec3(0.4, 0.42, 0.41) * (0.86 + 0.14 * mix(0.5, rib, fine));
      // Coulures de rouille verticales, fines, plus fortes vers le bas.
      float rust = hash(vec2(floor(vFacade.x * 2.5), 5.0)) * (1.0 - smoothstep(0.0, 2.4, vFacade.y) * 0.6);
      color = mix(color, vec3(0.43, 0.24, 0.12), smoothstep(0.45, 1.0, rust) * 0.55);
      color *= 0.8 + 0.2 * smoothstep(0.0, 0.8, vFacade.y);
    }
  }
  // Ciel (plus fort sur les toits) + soleil direct sous l'ombre des nuages ;
  // la nuit garde l'ancien éclairage sombre et uniforme.
  vec3 N = Nb;
  vec3 L = normalize(uLight);
  // Ombre des autres volumes (point décalé le long de la normale contre l'acné).
  float sun = cloudShadow(vWorld) * sunVisibility(vModel + Nf * 0.35);
  // Occlusion au pied des murs : le ciel y est en partie caché par le sol et les voisins.
  float ao = vFacade.y < 0.0 ? 1.0 : mix(0.55, 1.0, smoothstep(0.0, 3.0, vFacade.y));
  // Lumière rebondie par le sol ensoleillé sur le bas des façades (approximation d'illumination globale).
  vec3 bounce = uSunLight * max(L.z, 0.0) * vec3(0.2, 0.17, 0.13) * (1.0 - max(N.z, 0.0)) * (1.0 - smoothstep(0.0, 12.0, max(vFacade.y, 0.0)) * 0.6);
  ao *= cavity;
  vec3 light = (uAmbient * (0.8 + 0.35 * N.z) + bounce) * ao + uSunLight * max(dot(N, L), 0.0) * sun * mix(1.0, cavity, 0.5);
  color *= mix(light, vec3(0.2), uNight);
  vec3 V = normalize(uEyeModel - vModel);
  // Lumière de Fresnel : le ciel rase les surfaces vues de biais (liseré des arêtes).
  color += uSkyHorizon * pow(1.0 - max(dot(N, V), 0.0), 4.0) * 0.12 * ao * (1.0 - uNight);
  if (glass > 0.0) {
    // Vitres : reflet du ciel (ou de la rue en contrebas) selon Fresnel, éclat du soleil.
    vec3 R = reflect(-V, N);
    vec3 sky = R.z > 0.0 ? mix(uSkyHorizon, uSkyZenith, sqrt(R.z)) : uSkyHorizon * 0.35;
    float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    color = mix(color, sky * (1.0 - uNight * 0.85), clamp(fresnel * 1.6, 0.0, 0.85) * glass);
    color += uSunLight * pow(max(dot(R, L), 0.0), 350.0) * 3.0 * sun * glass;
  }
  // Fenêtres allumées : émissives (au-dessus du blanc, elles irradient dans le bloom).
  color += glow * vec3(1.0, 0.72, 0.36) * 2.2;
  float fog = clamp((vW - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  color = mix(color, uFog, fog) + inscatter(vModel);
  // Les murs devant le survivant s'effacent autour de lui, et ceux collés à la caméra partout.
  float around = 1.0 - smoothstep(uPlayer.z * 0.65, uPlayer.z, length(gl_FragCoord.xy - uPlayer.xy));
  float before = 1.0 - smoothstep(0.95, 1.0, vW);
  float alpha = min(1.0 - 0.72 * around * before, mix(0.22, 1.0, smoothstep(0.3, 0.6, vW)));
  gl_FragColor = vec4(color * alpha * uHdr, alpha);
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
uniform vec3 uDaylight;
uniform float uHdr;
uniform vec2 uTexel;
uniform vec3 uBacklight;
uniform float uFoliage;
uniform vec3 uEmissive;
varying vec2 vUv;
void main() {
  if (uShadow > 0.5) {
    float d = length(vUv * 2.0 - 1.0);
    float a = (1.0 - smoothstep(0.55, 1.0, d)) * 0.42 * uAlpha;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  vec4 color = texture2D(uTex, vUv);
  vec3 rgb = mix(color.rgb, uTint.rgb * max(color.r, max(color.g, color.b)), uTint.a) * uBright * uDaylight;
  float a = color.a * uAlpha;
  if (a < 0.02) discard;
  // Diffusion sous la surface à contre-jour : le soleil traverse le bord des
  // silhouettes (peau, tissu) et tout le feuillage, qui s'illumine en vert.
  if (uBacklight.r + uBacklight.g + uBacklight.b > 0.001) {
    float around = min(min(texture2D(uTex, vUv + vec2(uTexel.x, 0.0)).a, texture2D(uTex, vUv - vec2(uTexel.x, 0.0)).a),
      min(texture2D(uTex, vUv + vec2(0.0, uTexel.y)).a, texture2D(uTex, vUv - vec2(0.0, uTexel.y)).a));
    float rim = clamp(color.a - around, 0.0, 1.0);
    vec3 sss = uFoliage > 0.5
      ? vec3(0.55, 0.9, 0.3) * (0.25 * smoothstep(0.1, 0.5, color.g) + rim * 0.8)
      : vec3(1.0, 0.6, 0.45) * rim * 0.9;
    rgb += uBacklight * sss;
  }
  // Lueur émissive (skins lumineux) : au-delà du blanc, captée par le bloom.
  float bright = max(color.r, max(color.g, color.b));
  rgb += uEmissive * (0.1 + 1.6 * bright * bright);
  gl_FragColor = vec4(rgb * a * uHdr, a);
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

/** Inverse d'une matrice 4×4 (colonnes, comme WebGL) ; null si singulière. */
export function invert4(m) {
  const inv = new Float32Array(16);
  const a = Array.from(m, Number);
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  if (!det) return null;
  for (let i = 0; i < 16; i += 1) inv[i] /= det;
  return inv;
}

/**
 * Projection orthographique vue du soleil (repère des volumes, en mètres) :
 * carré de 2·radius centré sur center, profondeur ±depth le long des rayons.
 * @param {number[]} sun direction vers le soleil (est, nord, haut)
 * @param {number[]} center
 * @param {number} radius
 * @param {number} depth
 */
export function shadowMatrix(sun, center, radius, depth) {
  const length = Math.hypot(sun[0], sun[1], sun[2]) || 1;
  const d = [-sun[0] / length, -sun[1] / length, -sun[2] / length];
  let r = [d[1], -d[0], 0];
  const rl = Math.hypot(r[0], r[1]);
  r = rl < 1e-4 ? [1, 0, 0] : [r[0] / rl, r[1] / rl, 0];
  const u = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const rows = [
    [...r.map((value) => value / radius), -dot(r, center) / radius],
    [...u.map((value) => value / radius), -dot(u, center) / radius],
    [...d.map((value) => value / depth), -dot(d, center) / depth],
    [0, 0, 0, 1]
  ];
  const matrix = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) for (let row = 0; row < 4; row += 1) matrix[col * 4 + row] = rows[row][col];
  return matrix;
}

/** Produit de deux matrices 4×4 (colonnes). */
export function mul4(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

/** Bornes [minX, minY, minZ, maxX, maxY, maxZ] d'un maillage (9 flottants par sommet). */
export function meshBounds(mesh) {
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let index = 0; index + 2 < mesh.length; index += 9) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = mesh[index + axis];
      if (value < bounds[axis]) bounds[axis] = value;
      if (value > bounds[axis + 3]) bounds[axis + 3] = value;
    }
  }
  return bounds;
}

/**
 * Une boîte est-elle (au moins en partie) dans le volume de vue ? Faux seulement
 * si ses 8 coins sont tous du même côté d'un des plans de découpe.
 * @param {Float32Array} m matrice vers l'espace de découpe
 * @param {number[]} b bornes (meshBounds)
 */
export function chunkVisible(m, b) {
  if (!(b[0] <= b[3])) return false;
  let outside = 0b111111;
  for (let corner = 0; corner < 8; corner += 1) {
    const x = corner & 1 ? b[3] : b[0];
    const y = corner & 2 ? b[4] : b[1];
    const z = corner & 4 ? b[5] : b[2];
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    let flags = 0;
    if (cx < -cw) flags |= 1;
    if (cx > cw) flags |= 2;
    if (cy < -cw) flags |= 4;
    if (cy > cw) flags |= 8;
    if (cz < -cw) flags |= 16;
    if (cz > cw) flags |= 32;
    outside &= flags;
    if (!outside) return true;
  }
  return false;
}

/** Distance horizontale (m) d'un point aux bornes d'un morceau. */
export function boundsDistance(b, point) {
  return Math.hypot(Math.max(b[0] - point[0], 0, point[0] - b[3]), Math.max(b[1] - point[1], 0, point[1] - b[4]));
}

/** Au-delà de cette distance (m), une tuile de bâtiments passe en version allégée. */
/** Point transformé par une matrice 4×4 (colonnes), w supposé 1. */
export function transformPoint(m, p) {
  return [0, 1, 2].map((row) => m[row] * p[0] + m[4 + row] * p[1] + m[8 + row] * p[2] + m[12 + row]);
}

/** Miroir du repère des volumes par rapport au plan horizontal z = level. */
export function mirrorMatrix(level) {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 2 * level, 1]);
}

/** Courbe filmique ACES (Narkowicz), en lumière linéaire, comme le post-traitement. */
export function acesFilm(x) {
  return Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
}

/**
 * Brume volumétrique selon la météo : densité (par mètre) et lumière du
 * soleil diffusée (plus forte par brouillard et brume de chaleur, nulle de nuit).
 * @param {{ fog?: number, haze?: number, coverage?: number } | null | undefined} atmo
 * @param {{ sun: number[] }} rig
 */
export function volumeParams(atmo, rig) {
  if (!atmo) return { density: 0, scatter: [0, 0, 0] };
  const fog = atmo.fog ?? 0;
  const haze = atmo.haze ?? 1;
  const density = 0.0011 + 0.0045 * fog + 0.0005 * Math.max(0, haze - 1);
  const strength = 0.55 + 0.6 * fog;
  return { density, scatter: rig.sun.map((value) => value * strength) };
}

/**
 * Position du soleil à l'écran (0..1) et force de l'éblouissement (0 s'il est
 * derrière la caméra, sous l'horizon ou loin hors champ).
 * @returns {number[] | null}
 */
export function sunScreen(cam, eye, sunGround) {
  if (!sunGround || sunGround[2] <= 0) return null;
  const far = 1e5;
  const p = [eye[0] + sunGround[0] * far, eye[1] + sunGround[1] * far, eye[2] + sunGround[2] * far];
  const x = cam[0] * p[0] + cam[4] * p[1] + cam[8] * p[2] + cam[12];
  const y = cam[1] * p[0] + cam[5] * p[1] + cam[9] * p[2] + cam[13];
  const w = cam[3] * p[0] + cam[7] * p[1] + cam[11] * p[2] + cam[15];
  if (w <= 0) return null;
  const sx = (x / w) * 0.5 + 0.5;
  const sy = (y / w) * 0.5 + 0.5;
  const outside = Math.max(0, Math.abs(sx - 0.5) - 0.5, Math.abs(sy - 0.5) - 0.5);
  const strength = Math.max(0, 1 - outside * 4) * Math.min(1, sunGround[2] * 6);
  return strength > 0 ? [sx, sy, strength] : null;
}

export const LOD_DISTANCE = 350;

/** Côté de la carte d'ombre (texels) et rayon couvert (m) autour du survivant. */
export const SHADOW_SIZE = 2048;
export const SHADOW_RADIUS = 260;

export const TERRAIN_COLUMNS = 56;
export const TERRAIN_ROWS = 64;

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
  for (let row = 0; row <= rows; row += 1) ys.push(height * (row / rows));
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
    this.sky = compile(gl, SKY_VS, SKY_FS);
    this.depth = compile(gl, DEPTH_VS, DEPTH_FS);
    this.shadowSize = Math.min(SHADOW_SIZE, this.maxTexture);
    this.shadowTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.shadowSize, this.shadowSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.shadowDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, this.shadowSize, this.shadowSize);
    this.shadowFramebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shadowTexture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.shadowDepth);
    this.shadowReady = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadowKey = "";
    this.lightMatrix = new Float32Array(16);
    this.blit = compile(gl, SKY_VS, BLIT_FS);
    // Post-traitement HDR (bloom, ACES, FXAA) et reflets plans de l'eau.
    this.bright = compile(gl, SKY_VS, BRIGHT_FS);
    this.blur = compile(gl, SKY_VS, BLUR_FS);
    this.composite = compile(gl, SKY_VS, COMPOSITE_FS);
    this.halfFloat = gl.getExtension("OES_texture_half_float");
    this.halfLinear = gl.getExtension("OES_texture_half_float_linear");
    gl.getExtension("EXT_color_buffer_half_float");
    /** @type {{ fb: WebGLFramebuffer, tex: WebGLTexture, depth: WebGLRenderbuffer, w: number, h: number, decode: number, bloom: { fb: WebGLFramebuffer, tex: WebGLTexture }[], bw: number, bh: number } | null} */
    this.post = null;
    this.postFailed = false;
    /** @type {{ fb: WebGLFramebuffer, tex: WebGLTexture, depth: WebGLRenderbuffer, w: number, h: number } | null} */
    this.mirror = null;
    this.target = null;
    this.hdr = 1;
    this.quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    // Ciel et nuages rendus à mi-résolution puis agrandis : la marche de rayon coûte cher.
    this.skyTexture = gl.createTexture();
    this.skyFramebuffer = gl.createFramebuffer();
    this.skySize = [0, 0];
    this.groundTexture = gl.createTexture();
    this.detailTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.detailTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.clampLinear();
    this.waterTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.waterTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.clampLinear();
    this.waterKey = -1;
    this.terrainBuffer = gl.createBuffer();
    this.terrainCount = 0;
    this.terrainKey = "";
    /** Morceaux de volumes (une tuile de bâtiments, ou la base et le décor) : tampon, bornes, détail lointain. */
    /** @type {Map<string, { buffer: WebGLBuffer, count: number, bounds: number[], always: boolean, lod?: () => Float32Array, lodBuffer: WebGLBuffer | null, lodCount: number }>} */
    this.chunks = new Map();
    this.chunkVersion = 0;
    this.stats = { chunks: 0, drawn: 0, lod: 0 };
    this.vehicleBuffer = gl.createBuffer();
    this.vehicleCount = 0;
    this.vehicleKey = "none";
    this.spriteBuffer = gl.createBuffer();
    /** @type {Map<string, WebGLTexture>} */
    this.textures = new Map();
    this.lost = false;
    this.frame = 0;
    this.groundKey = "";
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.lost = true;
    });
  }

  /** Texture de rendu (couleur) et son tampon d'image, avec profondeur si demandée. */
  renderTarget(w, h, type, linear, withDepth) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, type, null);
    const filter = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let depth = null;
    if (withDepth) {
      depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(tex);
      if (depth) gl.deleteRenderbuffer(depth);
      return null;
    }
    return { fb, tex, depth, w, h };
  }

  freeTarget(target) {
    if (!target) return;
    const gl = this.gl;
    gl.deleteFramebuffer(target.fb);
    gl.deleteTexture(target.tex);
    if (target.depth) gl.deleteRenderbuffer(target.depth);
  }

  /**
   * Cible HDR de la scène et tampons du bloom (quart de résolution), refaits
   * au changement de taille. Demi-flottants si la carte sait y dessiner,
   * sinon 8 bits avec les couleurs divisées par deux (marge au-dessus du blanc).
   */
  ensurePost(width, height) {
    if (this.postFailed) return null;
    const post = this.post;
    if (post && post.w === width && post.h === height) return post;
    if (post) {
      this.freeTarget(post);
      for (const level of post.bloom) this.freeTarget(level);
      this.post = null;
    }
    const gl = this.gl;
    let scene = null;
    let decode = 2;
    if (this.halfFloat) {
      scene = this.renderTarget(width, height, this.halfFloat.HALF_FLOAT_OES, Boolean(this.halfLinear), true);
      if (scene) decode = 1;
    }
    if (!scene) scene = this.renderTarget(width, height, gl.UNSIGNED_BYTE, true, true);
    const bw = Math.max(1, Math.ceil(width / 4));
    const bh = Math.max(1, Math.ceil(height / 4));
    const bloom = [this.renderTarget(bw, bh, gl.UNSIGNED_BYTE, true, false), this.renderTarget(bw, bh, gl.UNSIGNED_BYTE, true, false)];
    if (!scene || bloom.some((level) => !level)) {
      this.freeTarget(scene);
      for (const level of bloom) this.freeTarget(level);
      this.postFailed = true;
      return null;
    }
    this.post = { ...scene, decode, bloom, bw, bh };
    return this.post;
  }

  /** Passe plein écran d'un programme de post-traitement. */
  fullscreen(info, setup) {
    const gl = this.gl;
    gl.useProgram(info.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    this.bindAttributes(info, [["aPos", 2]], 2);
    setup(info.uniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.unbind(info);
  }

  /** Bloom puis composition (FXAA, éblouissement, ACES) sur le canvas. */
  renderPost(scene, cam, width, height) {
    const gl = this.gl;
    const post = this.post;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    const [bloomA, bloomB] = post.bloom;
    const store = 0.25;
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fb);
    gl.viewport(0, 0, post.bw, post.bh);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, post.tex);
    this.fullscreen(this.bright, (u) => {
      gl.uniform1i(u.uTex, 0);
      gl.uniform2fv(u.uTexel, [1 / width, 1 / height]);
      gl.uniform1f(u.uDecode, post.decode);
      gl.uniform1f(u.uThreshold, 1.0);
      gl.uniform1f(u.uBloomStore, store);
    });
    for (let pass = 0; pass < 2; pass += 1) {
      /** @type {[{ fb: WebGLFramebuffer, tex: WebGLTexture }, { fb: WebGLFramebuffer, tex: WebGLTexture }, number[]][]} */
      const passes = [[bloomA, bloomB, [1, 0]], [bloomB, bloomA, [0, 1]]];
      for (const [source, target, dir] of passes) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
        gl.bindTexture(gl.TEXTURE_2D, source.tex);
        this.fullscreen(this.blur, (u) => {
          gl.uniform1i(u.uTex, 0);
          gl.uniform2fv(u.uTexel, [(1 + pass) / post.bw, (1 + pass) / post.bh]);
          gl.uniform2fv(u.uDir, dir);
        });
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, post.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomA.tex);
    gl.activeTexture(gl.TEXTURE0);
    const sun = sunScreen(cam, this.eye, this.sunGround);
    const atmo = scene.atmosphere;
    const glare = atmo && sun ? atmo.sunColor.map((value) => value * (1 - (atmo.coverage ?? 0) * 0.85)) : [0, 0, 0];
    this.fullscreen(this.composite, (u) => {
      gl.uniform1i(u.uTex, 0);
      gl.uniform1i(u.uBloom, 1);
      gl.uniform2fv(u.uTexel, [1 / width, 1 / height]);
      gl.uniform1f(u.uDecode, post.decode);
      gl.uniform1f(u.uBloomGain, 0.9 / store);
      gl.uniform1f(u.uExposure, scene.exposure ?? 1);
      gl.uniform3fv(u.uSunScreen, sun ? [sun[0], sun[1], sun[2] * Math.max(0, 1 - (scene.night ?? 0) * 1.5)] : [0, 0, 0]);
      gl.uniform3fv(u.uGlare, glare);
      gl.uniform1f(u.uAspect, width / Math.max(1, height));
    });
    gl.depthMask(true);
  }

  /**
   * Reflets plans : les volumes visibles redessinés en miroir sous le plan de
   * l'eau (altitude waterLevel, repère des volumes), à mi-résolution, éclairés
   * comme les vrais (normales et positions d'origine), sans les effets coûteux.
   */
  renderMirror(scene, cam, width, height) {
    const gl = this.gl;
    const level = scene.waterLevel;
    if (!scene.water || level === null || level === undefined || !Number.isFinite(level)) return false;
    const mw = Math.max(1, Math.ceil(width / 2));
    const mh = Math.max(1, Math.ceil(height / 2));
    if (!this.mirror || this.mirror.w !== mw || this.mirror.h !== mh) {
      this.freeTarget(this.mirror);
      this.mirror = this.renderTarget(mw, mh, gl.UNSIGNED_BYTE, true, true);
      if (!this.mirror) return false;
    }
    const model = mul4(scene.model, mirrorMatrix(level));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mirror.fb);
    gl.viewport(0, 0, mw, mh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    // La brume se compte sur le trajet œil → eau, pas jusqu'au bâtiment virtuel sous l'eau.
    const fogRange = this.fogRange;
    this.fogRange = [fogRange[0] * 1.8, fogRange[1] * 1.8];
    this.drawBuildings(scene, cam, model, this.visibleChunks(mul4(cam, model), scene.playerModel, false), { cheap: true, hdr: 1 });
    this.fogRange = fogRange;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    return true;
  }

  /** Volumes (bâtiments, base, décor, fourgon) avec leur éclairage complet. */
  drawBuildings(scene, cam, model, list, { cheap = false, hdr = this.hdr } = {}) {
    const gl = this.gl;
    const { camera } = scene;
    const info = this.buildings;
    const u = info.uniforms;
    const toModel = invert4(scene.model);
    const eyeModel = toModel ? transformPoint(toModel, this.eye) : [0, 0, 1e4];
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(info.program);
    gl.uniformMatrix4fv(u.uCam, false, cam);
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3fv(u.uLight, scene.light);
    gl.uniform1f(u.uNight, scene.night);
    gl.uniform3fv(u.uFog, this.fogVec);
    gl.uniform2fv(u.uFogRange, this.fogRange);
    gl.uniform3fv(u.uPlayer, cheap ? [-1e4, -1e4, 1] : scene.player ?? [-1e4, -1e4, 1]);
    gl.uniform1f(u.uPxPerMeter, (scene.pixelsPerMeter ?? 1) * (camera.zoom ?? 1));
    this.lightUniforms(info, scene, cheap);
    gl.uniform3fv(u.uEyeModel, eyeModel);
    gl.uniform3fv(u.uSkyZenith, scene.skyLook?.zenith ?? [0.4, 0.55, 0.75]);
    gl.uniform3fv(u.uSkyHorizon, scene.skyLook?.horizon ?? [0.7, 0.75, 0.78]);
    gl.uniform1f(u.uHdr, hdr);
    for (const { buffer, count } of list) {
      if (count <= 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      this.bindAttributes(info, [["aPos", 3], ["aNormal", 3], ["aFacade", 2], ["aTone", 1]], 9);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }
    this.unbind(info);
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
   *   chunks?: { key: string, mesh: () => Float32Array, lod?: () => Float32Array, always?: boolean }[],
   *   playerModel?: number[], model: Float32Array,
 *   vehicleKey?: string, vehicleMesh?: () => Float32Array,
   *   light: number[], night: number, fog: string | number[], figures: any[],
   *   atmosphere?: any, rig?: { ambient: number[], sun: number[], dir: number[] }, overcast?: number,
   *   toWorld?: Float32Array, groundWorld?: Float32Array, cameraWorld?: number[], cloudAmbient?: number[],
   *   wind?: number[], time?: number, flash?: number, stars?: number, daylight?: number[],
   *   shadowKey?: string, shadowCenter?: number[],
   *   water?: { mask: HTMLCanvasElement, key: number } | null,
   *   skyLook?: { zenith: number[], horizon: number[], cloud: number[], waveAmp?: number, rain?: number },
   *   pixelsPerMeter?: number, player?: number[] | null,
   *   waterLevel?: number | null, exposure?: number, post?: boolean, volumetric?: boolean,
   *   detail?: { canvas: HTMLCanvasElement, matrix: Float32Array } | null,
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
    // Scène rendue hors écran (HDR) quand c'est possible, puis post-traitée.
    const post = scene.post === false ? null : this.ensurePost(width, height);
    this.target = post?.fb ?? null;
    this.hdr = post ? 1 / post.decode : 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const cam = cameraClipMatrix(camera);
    // Direction du soleil dans le repère du sol (pixels), pour le relief fin et l'éblouissement.
    const m = scene.model;
    const sg = [0, 1, 2].map((row) => m[row] * scene.light[0] + m[4 + row] * scene.light[1] + m[8 + row] * scene.light[2]);
    const sgl = Math.hypot(...sg) || 1;
    this.sunGround = sg.map((value) => value / sgl);
    // Œil de la caméra (pixels du sol) : centre de projection, noyau de la matrice.
    const inverse = invert4(cam);
    this.eye = inverse && Math.abs(inverse[11]) > 1e-9 ? [inverse[8] / inverse[11], inverse[9] / inverse[11], inverse[10] / inverse[11]] : [0, 0, 1e4];
    const fog = Array.isArray(scene.fog) ? scene.fog : hexToVec(scene.fog);
    // Brume du milieu du champ jusqu'au bord lointain du sol (w = 1 au survivant).
    const farW = camera.farW ?? 1 + camera.anchorY * camera.k;
    const atmo = scene.atmosphere;
    const fogRange = [1 + (farW - 1) * (0.4 - 0.38 * (atmo?.fog ?? 0)), farW * (1 - 0.35 * (atmo?.fog ?? 0))];
    this.fogVec = fog;
    this.fogRange = fogRange;
    gl.disable(gl.DEPTH_TEST);
    if (atmo) this.renderSky(scene, cam, fog, width, height);
    gl.enable(gl.DEPTH_TEST);

    // Maillages des volumes (bâtiments OSM, base, décor) puis carte d'ombre.
    this.syncChunks(scene.chunks ?? []);
    // Fourgon : petit maillage refait seulement quand il bouge.
    if (this.vehicleKey !== (scene.vehicleKey ?? "none")) {
      const mesh = scene.vehicleMesh?.() ?? new Float32Array(0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vehicleBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.DYNAMIC_DRAW);
      this.vehicleCount = mesh.length / 9;
      this.vehicleKey = scene.vehicleKey ?? "none";
    }
    this.renderShadows(scene, width, height);
    const mirrorOn = this.renderMirror(scene, cam, width, height);

    // Sol drapé.
    gl.bindTexture(gl.TEXTURE_2D, this.groundTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // Le grand sol (loin) n'est renvoyé qu'au changement de vue ou une image sur
    // trois : ses animations lointaines peuvent attendre, le sol fin proche non.
    this.frame += 1;
    if (this.groundKey !== scene.terrainKey || !scene.detail || this.frame % 3 === 0) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene.ground);
      this.clampLinear();
      this.groundKey = scene.terrainKey;
    }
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
    gl.uniform1i(this.terrain.uniforms.uDetail, 1);
    gl.uniform1f(this.terrain.uniforms.uDetailOn, scene.detail ? 1 : 0);
    gl.uniformMatrix3fv(this.terrain.uniforms.uDetailMat, false, scene.detail?.matrix ?? new Float32Array(9));
    this.lightUniforms(this.terrain, scene);
    this.waterUniforms(scene, cam);
    const tu = this.terrain.uniforms;
    gl.uniform1f(tu.uHdr, this.hdr);
    gl.uniform3fv(tu.uSunGround, this.sunGround);
    const toModel = invert4(scene.model);
    gl.uniform3fv(tu.uEyeModel, toModel ? transformPoint(toModel, this.eye) : [0, 0, 1e4]);
    gl.uniform2fv(tu.uGroundTexel, [1 / Math.max(1, scene.ground.width), 1 / Math.max(1, scene.ground.height)]);
    gl.uniform2fv(tu.uDetailTexel, scene.detail ? [1 / Math.max(1, scene.detail.canvas.width), 1 / Math.max(1, scene.detail.canvas.height)] : [0, 0]);
    gl.uniform1f(tu.uReflOn, mirrorOn ? 1 : 0);
    gl.uniform2fv(tu.uViewport, [width, height]);
    gl.uniform1i(tu.uRefl, 4);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, mirrorOn ? this.mirror.tex : null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.detailTexture);
    if (scene.detail) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene.detail.canvas);
      this.clampLinear();
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, this.terrainCount);
    this.unbind(this.terrain);

    const visible = this.visibleChunks(mul4(cam, scene.model), scene.playerModel, true);
    this.drawBuildings(scene, cam, scene.model, [...visible, { buffer: this.vehicleBuffer, count: this.vehicleCount }]);

    this.renderFigures(scene, cam);
    gl.depthMask(true);
    if (post) this.renderPost(scene, cam, width, height);
  }

  /** Masque, vagues et reflets de l'eau (sol drapé). */
  waterUniforms(scene, cam) {
    const gl = this.gl;
    const u = this.terrain.uniforms;
    const water = scene.water;
    gl.uniform1f(u.uWaterOn, water ? 1 : 0);
    if (!water) return;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.waterTexture);
    if (this.waterKey !== water.key) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, water.mask);
      this.clampLinear();
      this.waterKey = water.key;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.uWater, 3);
    gl.uniform2fv(u.uWaterTexel, [1 / Math.max(1, water.mask.width), 1 / Math.max(1, water.mask.height)]);
    gl.uniform3fv(u.uEye, this.eye);
    gl.uniformMatrix3fv(u.uToWorld, false, scene.toWorld ?? new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    gl.uniform1f(u.uTime, scene.time ?? 0);
    const look = scene.skyLook ?? { zenith: [0.4, 0.55, 0.75], horizon: [0.7, 0.75, 0.78], cloud: [0.8, 0.8, 0.8] };
    gl.uniform3fv(u.uSkyZenith, look.zenith);
    gl.uniform3fv(u.uSkyHorizon, look.horizon);
    gl.uniform3fv(u.uCloudColor, look.cloud);
    gl.uniform1f(u.uWaveAmp, look.waveAmp ?? 1);
    gl.uniform1f(u.uRain, look.rain ?? 0);
  }

  /**
   * Met les morceaux de volumes à jour : ceux qui ne sont plus demandés sont
   * libérés, les nouveaux envoyés au GPU (deux tuiles par image au plus, pour
   * ne pas saccader pendant le streaming ; la base et le décor sans attendre).
   */
  syncChunks(specs) {
    const gl = this.gl;
    const wanted = new Set(specs.map((spec) => spec.key));
    for (const [key, chunk] of this.chunks) {
      if (wanted.has(key)) continue;
      gl.deleteBuffer(chunk.buffer);
      if (chunk.lodBuffer) gl.deleteBuffer(chunk.lodBuffer);
      this.chunks.delete(key);
      this.chunkVersion += 1;
    }
    let uploads = 0;
    for (const spec of specs) {
      if (this.chunks.has(spec.key) || (!spec.always && uploads >= 2)) continue;
      const mesh = spec.mesh();
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
      this.chunks.set(spec.key, { buffer, count: mesh.length / 9, bounds: meshBounds(mesh), always: Boolean(spec.always), lod: spec.lod, lodBuffer: null, lodCount: 0 });
      if (!spec.always) uploads += 1;
      this.chunkVersion += 1;
    }
  }

  /**
   * Morceaux à dessiner pour une matrice (caméra ou soleil) : hors du champ,
   * ils sont ignorés ; au-delà de LOD_DISTANCE, leur version allégée sert.
   * @param {Float32Array} matrix repère des volumes → espace de découpe
   * @param {number[] | undefined} player survivant (repère des volumes)
   */
  visibleChunks(matrix, player, count) {
    const gl = this.gl;
    const list = [];
    let lod = 0;
    for (const chunk of this.chunks.values()) {
      if (!chunk.always && !chunkVisible(matrix, chunk.bounds)) continue;
      const far = player && !chunk.always && chunk.lod && boundsDistance(chunk.bounds, player) > LOD_DISTANCE;
      if (far) {
        if (!chunk.lodBuffer) {
          const mesh = chunk.lod();
          chunk.lodBuffer = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, chunk.lodBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
          chunk.lodCount = mesh.length / 9;
        }
        list.push({ buffer: chunk.lodBuffer, count: chunk.lodCount });
        lod += 1;
      } else list.push({ buffer: chunk.buffer, count: chunk.count });
    }
    if (count) this.stats = { chunks: this.chunks.size, drawn: list.length, lod };
    return list;
  }

  /** Éclairage (ciel, soleil, ombre des nuages) commun au sol et aux volumes. */
  lightUniforms(info, scene, cheap = false) {
    const gl = this.gl;
    const u = info.uniforms;
    // Ombres douces et brume volumétrique (coupées pour les reflets).
    gl.uniform1f(u.uCheap, cheap ? 1 : 0);
    gl.uniform1f(u.uShadowSoft, 1.5 * (0.03 + 0.09 * (scene.atmosphere?.coverage ?? 0)));
    const length = Math.hypot(...scene.light) || 1;
    gl.uniform3fv(u.uSunModel, scene.light.map((value) => value / length));
    const volume = volumeParams(scene.atmosphere, scene.rig ?? { sun: [0, 0, 0] });
    gl.uniform1f(u.uFogDensity, scene.volumetric === false ? 0 : volume.density);
    gl.uniform3fv(u.uScatter, volume.scatter);
    const atmo = scene.atmosphere;
    const rig = scene.rig ?? { ambient: [0.5, 0.5, 0.5], sun: [0.55, 0.55, 0.55], dir: scene.light };
    gl.uniform3fv(u.uAmbient, rig.ambient);
    gl.uniform3fv(u.uSunLight, rig.sun);
    gl.uniform3fv(u.uSunDir, rig.dir);
    gl.uniform1f(u.uNight, scene.night);
    gl.uniform1f(u.uCoverage, atmo?.coverage ?? 0);
    gl.uniform2fv(u.uWind, scene.wind ?? [0, 0]);
    gl.uniform1f(u.uCloudMid, atmo ? (atmo.bottom + atmo.top) / 2 : 0);
    // Ombre franche sous des nuages épars ; diffuse (déjà dans la lumière) par ciel couvert.
    gl.uniform1f(u.uShadowStrength, atmo ? 0.75 * Math.min(1, atmo.density) * (1 - atmo.coverage * 0.6) : 0);
    gl.uniformMatrix3fv(u.uGroundWorld, false, scene.groundWorld ?? new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    const shadowOn = this.shadowReady && Boolean(scene.shadowKey);
    gl.uniform1f(u.uShadowOn, shadowOn ? 1 : 0);
    gl.uniformMatrix4fv(u.uLightMat, false, this.lightMatrix);
    gl.uniform1f(u.uShadowTexel, 1 / this.shadowSize);
    gl.uniform1i(u.uShadowMap, 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    gl.activeTexture(gl.TEXTURE0);
    if (u.uGroundModel) gl.uniformMatrix4fv(u.uGroundModel, false, invert4(scene.model) ?? new Float32Array(16));
  }

  /**
   * Carte d'ombre des volumes vue du soleil, refaite seulement quand le soleil,
   * les maillages ou la zone couverte changent (repère des volumes, fixe au monde).
   */
  renderShadows(scene, width, height) {
    const gl = this.gl;
    if (!this.shadowReady || !scene.shadowKey || !scene.shadowCenter) return;
    const key = `${scene.shadowKey}|${this.chunkVersion}|${this.vehicleKey}`;
    if (key === this.shadowKey) return;
    this.shadowKey = key;
    this.lightMatrix = shadowMatrix(scene.light, scene.shadowCenter, SHADOW_RADIUS, SHADOW_RADIUS * 1.5);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.depth.program);
    gl.uniformMatrix4fv(this.depth.uniforms.uLightMat, false, this.lightMatrix);
    for (const { buffer, count } of [...this.visibleChunks(this.lightMatrix, scene.playerModel, false), { buffer: this.vehicleBuffer, count: this.vehicleCount }]) {
      if (count <= 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      this.bindAttributes(this.depth, [["aPos", 3], ["aNormal", 3], ["aFacade", 2], ["aTone", 1]], 9);
      gl.drawArrays(gl.TRIANGLES, 0, count);
      this.unbind(this.depth);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
  }

  /** Ciel et nuages à mi-résolution, puis recopiés sur tout l'écran (derrière le sol). */
  renderSky(scene, cam, fog, width, height) {
    const gl = this.gl;
    const atmo = scene.atmosphere;
    const inverse = invert4(cam);
    if (!inverse) return;
    const sw = Math.max(1, Math.ceil(width / 2));
    const sh = Math.max(1, Math.ceil(height / 2));
    gl.bindTexture(gl.TEXTURE_2D, this.skyTexture);
    if (this.skySize[0] !== sw || this.skySize[1] !== sh) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.clampLinear();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyFramebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.skyTexture, 0);
      this.skySize = [sw, sh];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyFramebuffer);
    gl.viewport(0, 0, sw, sh);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    const info = this.sky;
    const u = info.uniforms;
    gl.useProgram(info.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    this.bindAttributes(info, [["aPos", 2]], 2);
    gl.uniformMatrix4fv(u.uInvCam, false, inverse);
    gl.uniformMatrix3fv(u.uToWorld, false, scene.toWorld);
    gl.uniform4fv(u.uRect, [-1, -1, 1, 1]);
    gl.uniform3fv(u.uCamPos, scene.cameraWorld);
    gl.uniform3fv(u.uSunDir, atmo.sun);
    gl.uniform3fv(u.uMoon, atmo.moon);
    gl.uniform3fv(u.uSunColor, atmo.sunColor);
    gl.uniform3fv(u.uSkyAmbient, scene.cloudAmbient);
    gl.uniform3fv(u.uFog, fog);
    gl.uniform1f(u.uHaze, atmo.haze);
    gl.uniform1f(u.uOvercast, scene.overcast);
    gl.uniform1f(u.uCoverage, atmo.coverage);
    gl.uniform1f(u.uDensity, atmo.density);
    gl.uniform1f(u.uBottom, atmo.bottom);
    gl.uniform1f(u.uTop, atmo.top);
    gl.uniform2fv(u.uWind, scene.wind ?? [0, 0]);
    gl.uniform1f(u.uTime, scene.time ?? 0);
    gl.uniform1f(u.uFlash, scene.flash ?? 0);
    gl.uniform1f(u.uStars, scene.stars ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.unbind(info);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.blit.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    this.bindAttributes(this.blit, [["aPos", 2]], 2);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.skyTexture);
    gl.uniform1i(this.blit.uniforms.uTex, 0);
    gl.uniform2fv(this.blit.uniforms.uTexel, [1 / sw, 1 / sh]);
    gl.uniform1f(this.blit.uniforms.uHdr, this.hdr);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.unbind(this.blit);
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
    gl.uniform3fv(u.uDaylight, scene.daylight ?? [1, 1, 1]);
    gl.uniform1f(u.uHdr, this.hdr);
    // Contre-jour : le soleil bas en face de la caméra (vue vers −gy) traverse les silhouettes.
    const sg = this.sunGround ?? [0, 0, 1];
    const facing = Math.max(0, -sg[1] / (Math.hypot(sg[0], sg[1]) || 1));
    const low = sg[2] > 0 ? Math.min(1, sg[2] * 8) * (1 - Math.min(1, sg[2]) * 0.6) : 0;
    const rig = scene.rig ?? { sun: [0, 0, 0] };
    gl.uniform3fv(u.uBacklight, rig.sun.map((value) => value * facing * low * (1 - (scene.night ?? 0))));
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
      gl.uniform2fv(u.uTexel, [1 / Math.max(1, iw), 1 / Math.max(1, ih)]);
      gl.uniform1f(u.uFoliage, figure.tree ? 1 : 0);
      gl.uniform3fv(u.uEmissive, frame.emissive ?? [0, 0, 0]);
      gl.uniform1f(u.uBright, frame.bright ?? 1);
      if (figure.player) {
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1f(u.uAlpha, 0.35);
        quad(points);
        gl.enable(gl.DEPTH_TEST);
      }
      // Un arbre entre la caméra et le survivant devient translucide.
      gl.uniform1f(u.uAlpha, figure.tree && figure.y > camera.anchorY + 4 ? 0.4 : 1);
      quad(points);
    }
    this.unbind(this.sprites);
  }

  unbind(info) {
    for (const location of Object.values(info.attribs)) if (location >= 0) this.gl.disableVertexAttribArray(location);
  }
}
