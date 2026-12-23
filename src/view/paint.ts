import * as THREE from 'three';

/**
 * One cheap shader draws the whole city. Light, fog and colour are worked out per corner instead of
 * per pixel, so a basic computer (or one with no graphics card at all) only has to fill in flat colour.
 */
export const MAX_TONES = 32;
export const MAX_PROPS = 64;

/** Special values for the `tone` attribute; 0 and up index the palette. */
export const OWN_COLOR = -1;
export const GLOWING = -2;

export const shared = {
  /** rgb = colour now, a = how much the surface glows (lit windows). */
  palette: { value: Array.from({ length: MAX_TONES }, () => new THREE.Vector4(1, 1, 1, 0)) },
  /** How far each prop has grown in, 0 to 1. */
  grown: { value: new Array<number>(MAX_PROPS).fill(0) },
  sunDir: { value: new THREE.Vector3(-0.37, 0.78, 0.5).normalize() },
  sunColor: { value: new THREE.Color() },
  skyColor: { value: new THREE.Color() },
  earthColor: { value: new THREE.Color() },
  fogColor: { value: new THREE.Color() },
  fogRange: { value: new THREE.Vector2(90, 260) },
  shadowMap: { value: null as THREE.Texture | null },
};

/** The part of the ground that receives baked shadows: half sizes in x and z. */
export const SHADOW_AREA = new THREE.Vector2(118, 64);

const placement = /* glsl */ `
#ifdef PROPS
  attribute float grow;
  attribute float base;
  uniform float grown[${MAX_PROPS}];
#endif
vec4 placed() {
  vec3 p = position;
  #ifdef PROPS
    if (grow >= 0.0) {
      float g = grown[int(grow + 0.5)];
      p = g < 0.01 ? vec3(0.0, -50.0, 0.0) : vec3(p.x, base + (p.y - base) * g, p.z);
    }
  #endif
  vec4 w = vec4(p, 1.0);
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
  return modelMatrix * w;
}`;

const vertexShader = /* glsl */ `
${placement}
#ifdef TONES
  attribute float tone;
  uniform vec4 palette[${MAX_TONES}];
#endif
uniform vec3 sunDir, sunColor, skyColor, earthColor, fogColor;
uniform vec2 fogRange;
varying vec3 vColor2;
#ifdef GROUND
  varying vec2 vShade;
  varying vec3 vShadow;
#endif
// Filmic curve (ACES fit) and screen gamma, done here so the pixel step stays trivial.
vec3 finish(vec3 c) {
  c *= 0.82;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return pow(c, vec3(1.0 / 2.2));
}
void main() {
  vec4 world = placed();
  vec4 view = viewMatrix * world;
  gl_Position = projectionMatrix * view;

  vec3 n = normal;
  #ifdef USE_INSTANCING
    n = mat3(instanceMatrix) * n;
  #endif
  n = normalize(mat3(modelMatrix) * n);

  vec3 c = vec3(1.0);
  float glow = 0.0;
  #ifdef USE_COLOR
    c = color;
  #endif
  #ifdef TONES
    if (tone >= -0.5) { vec4 t = palette[int(tone + 0.5)]; c = t.rgb; glow = t.a; }
    else if (tone < -1.5) glow = 1.6;
  #endif
  #ifdef USE_INSTANCING_COLOR
    c *= instanceColor;
  #endif

  vec3 ambient = mix(earthColor, skyColor, n.y * 0.5 + 0.5);
  vec3 sun = sunColor * max(dot(n, sunDir), 0.0);
  float fog = smoothstep(fogRange.x, fogRange.y, -view.z);
  vec3 lit = c * (ambient + sun + glow);
  vColor2 = finish(mix(lit, fogColor, fog));
  #ifdef GROUND
    vShade = vec2(world.x, world.z) / vec2(${SHADOW_AREA.x.toFixed(1)}, ${SHADOW_AREA.y.toFixed(1)}) * vec2(0.5, -0.5) + 0.5;
    vShadow = finish(mix(c * ambient, fogColor, fog));
  #endif
}`;

const fragmentShader = /* glsl */ `
varying vec3 vColor2;
uniform float opacity;
#ifdef GROUND
  varying vec2 vShade;
  varying vec3 vShadow;
  uniform sampler2D shadowMap;
#endif
void main() {
  #ifdef GROUND
    float s = texture2D(shadowMap, vShade).r;
    gl_FragColor = vec4(mix(vColor2, vShadow, s), 1.0);
  #else
    gl_FragColor = vec4(vColor2, opacity);
  #endif
}`;

interface PaintOptions { tones?: boolean; props?: boolean; ground?: boolean; colors?: boolean; opacity?: number }

const definesFor = (o: PaintOptions) => ({
  ...(o.tones ? { TONES: '' } : {}), ...(o.props ? { PROPS: '' } : {}), ...(o.ground ? { GROUND: '' } : {}),
});

export function paint(o: PaintOptions = {}): THREE.ShaderMaterial {
  const clear = o.opacity !== undefined;
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    defines: definesFor(o),
    vertexColors: Boolean(o.colors),
    transparent: clear,
    depthWrite: !clear,
    // Uniform objects are shared, so one update reaches every material.
    uniforms: { ...shared, opacity: { value: o.opacity ?? 1 } },
  });
}

/** Presses an object flat along the sun's direction, to draw its shadow into the ground picture. */
export function shadowPaint(props = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: definesFor({ props }),
    side: THREE.DoubleSide,
    depthTest: false,
    uniforms: { ...shared },
    vertexShader: `${placement}
uniform vec3 sunDir;
void main() {
  vec4 w = placed();
  w.xz -= sunDir.xz / sunDir.y * max(w.y, 0.0);
  gl_Position = vec4(w.x / ${SHADOW_AREA.x.toFixed(1)}, -w.z / ${SHADOW_AREA.y.toFixed(1)}, 0.0, 1.0);
}`,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
  });
}

/** Give a geometry one colour or tone everywhere, ready for merging. */
export function tag(geo: THREE.BufferGeometry, color: THREE.Color, tone: number, grow = -1, base = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position!.count;
  g.deleteAttribute('uv');
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('tone', new THREE.BufferAttribute(new Float32Array(n).fill(tone), 1));
  g.setAttribute('grow', new THREE.BufferAttribute(new Float32Array(n).fill(grow), 1));
  g.setAttribute('base', new THREE.BufferAttribute(new Float32Array(n).fill(base), 1));
  return g;
}
