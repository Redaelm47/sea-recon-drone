import * as THREE from 'three';
import { mer } from './Mer.js';
import { subgridSlopeVariance } from './spectrum.js';

export const EARTH_CURV = 1 / (2 * 6371000 * (7 / 6)); // with standard refraction

function buildRadialGrid(segments, rings, rMax, s0) {
  // find growth q so that rings reach rMax
  let lo = 1e-4, hi = 0.2;
  for (let i = 0; i < 60; i++) {
    const q = (lo + hi) / 2;
    const r = (s0 * (Math.pow(1 + q, rings) - 1)) / q;
    if (r > rMax) hi = q; else lo = q;
  }
  const q = (lo + hi) / 2;
  const pos = new Float32Array((1 + rings * segments) * 3);
  pos[0] = 0; pos[1] = 0; pos[2] = 0;
  let k = 3;
  for (let i = 1; i <= rings; i++) {
    const r = (s0 * (Math.pow(1 + q, i) - 1)) / q;
    for (let j = 0; j < segments; j++) {
      const a = ((j + (i % 2) * 0.5) / segments) * Math.PI * 2;
      pos[k++] = Math.cos(a) * r;
      pos[k++] = 0;
      pos[k++] = Math.sin(a) * r;
    }
  }
  const idx = [];
  for (let j = 0; j < segments; j++) idx.push(0, 1 + ((j + 1) % segments), 1 + j);
  for (let i = 1; i < rings; i++) {
    const a0 = 1 + (i - 1) * segments, a1 = 1 + i * segments;
    for (let j = 0; j < segments; j++) {
      const j1 = (j + 1) % segments;
      idx.push(a0 + j, a0 + j1, a1 + j);
      idx.push(a0 + j1, a1 + j1, a1 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), rMax);
  return { geometry: g, q };
}

const oceanVS = /* glsl */ `
uniform sampler2D uDisp0;
uniform sampler2D uDisp1;
uniform sampler2D uDisp2;
uniform vec3 uL;
uniform vec2 uCenter;
uniform float uSeaLevel;
uniform float uCurv;
uniform float uQ;
uniform float uS0;
uniform sampler2D uDem;
uniform vec4 uDemRect;
uniform sampler2D uDemNear;
uniform sampler2D uSol;
uniform vec4 uZone;
uniform vec4 uDemNearRect;
uniform float uHasDem;
uniform vec3 uShipShadow[8];
uniform vec4 uShipShadowDir[8];
uniform float uVitesse[8];
uniform int uShipShadowCount;
varying float vBrisant;
varying vec2 vPente;
varying vec3 vWorld;
varying vec2 vXZ;
varying float vDepth;

float lodFor(float spacing, float L) { return max(0.0, log2(spacing / (L / 256.0)) + 1.0); }

void main() {
  vec2 local = position.xz;
  float r = length(local);
  float spacing = uS0 + r * uQ;
  vec2 xz = local + uCenter;
  float depth = 60.0;
  if (uHasDem > 0.5) {
    vec2 duv = (xz - uDemRect.xy) / uDemRect.zw;
    if (all(greaterThan(duv, vec2(0.0))) && all(lessThan(duv, vec2(1.0)))) {
      depth = uSeaLevel - textureLod(uDem, duv, 0.0).r;
    }
    vec2 nuv = (xz - uDemNearRect.xy) / uDemNearRect.zw;
    float e = min(min(nuv.x, nuv.y), min(1.0 - nuv.x, 1.0 - nuv.y));
    if (e > 0.0) depth = mix(depth, uSeaLevel - textureLod(uDemNear, nuv, 0.0).r, smoothstep(0.0, 0.015, e));
  }
  vec2 tuile=(xz-uZone.xy)/uZone.zw;
  if(all(greaterThanEqual(tuile,vec2(0.))) && all(lessThan(tuile,vec2(1.)))) {
    depth=uSeaLevel-textureLod(uSol,tuile,0.).r;
  }
  // waves shoal and die out over the last metres of depth
  float amp = clamp(depth / 6.0, 0.08, 1.0);
  vec3 d = vec3(0.0);
  d += textureLod(uDisp0, xz / uL.x, lodFor(spacing, uL.x)).xyz;
  d += textureLod(uDisp1, xz / uL.y, lodFor(spacing, uL.y)).xyz;
  d += textureLod(uDisp2, xz / uL.z, lodFor(spacing, uL.z)).xyz;
  d *= amp;
  vec3 wp = vec3(xz.x + d.x, uSeaLevel + d.y, xz.y + d.z);
  // Deux crêtes divergentes partent de l'étrave. La longueur d'onde
  // dépend de la vitesse, le train de vagues s'amortit derrière le navire.
  vBrisant = 0.;
  vPente = vec2(0.);
  if (r<230.) for (int i=0; i<4; i++) {
    if (i>=uShipShadowCount) break;
    float vitesse = uVitesse[i];
    vec4 axe = uShipShadowDir[i];
    if (vitesse<1.5 || axe.z<1.5) continue;
    vec2 delta = wp.xz-uShipShadow[i].xy;
    vec2 droite = vec2(-axe.y,axe.x);
    float arriere = .92*axe.z-dot(delta,axe.xy);
    if (arriere<0. || arriere>min(95.,axe.z*9.)) continue;
    float bord = dot(delta,droite);
    float e = abs(bord)-.41*axe.w-.354*arriere;
    float largeur = clamp(.115*axe.w+.065*vitesse,.34,1.8);
    float k = 9.81/max(2.25,vitesse*vitesse)*2.2;
    float a = min(.38,.009*vitesse*vitesse)*smoothstep(0.,largeur*3.,arriere)
      *exp(-arriere/max(5.,axe.z*3.))*exp(-abs(e)/largeur*.64)
      *(1.-smoothstep(120.,230.,r))*(1.-smoothstep(6.,9.,arriere/axe.z));
    float vague = a*cos(k*e);
    wp.y += vague;
    vPente -= (a*k*sin(k*e)+vague*.64*sign(e)/largeur)*(.354*axe.xy+sign(bord)*droite);
    vBrisant = max(vBrisant,smoothstep(.035,.17,vague));
  }
  vWorld = wp;
  vXZ = xz;
  vDepth = depth;
  vec2 dc = wp.xz - cameraPosition.xz;
  wp.y -= dot(dc, dc) * uCurv;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

export class OceanSurface {
  constructor(fft, sky) {
    this.fft = fft;
    const { geometry, q } = buildRadialGrid(512, 440, 80000, 0.2);
    const black = new THREE.DataTexture(new Float32Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    black.needsUpdate = true;
    const zeroDem = new THREE.DataTexture(new Float32Array([-60]), 1, 1, THREE.RedFormat, THREE.FloatType);
    zeroDem.needsUpdate = true;
    this.uniforms = {
      ...sky.uniforms,
      uDisp0: { value: null }, uDisp1: { value: null }, uDisp2: { value: null },
      uDeriv0: { value: null }, uDeriv1: { value: null }, uDeriv2: { value: null },
      uSlope20: { value: null }, uSlope21: { value: null }, uSlope22: { value: null },
      uL: { value: new THREE.Vector3(...fft.lengths) },
      uCenter: { value: new THREE.Vector2() },
      uSeaLevel: { value: 0 },
      uCurv: { value: EARTH_CURV },
      uQ: { value: q },
      uS0: { value: 0.2 },
      uSubVar: { value: subgridSlopeVariance(fft.sea.windSpeed) },
      uVent: { value: new THREE.Vector2(1, 0) },
      uTime: { value: 0 },
      uWake: { value: black },
      uWakeRect: { value: new THREE.Vector3(-1e6, -1e6, 1) },
      uDem: { value: zeroDem },
      uDemRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uDemNear: { value: zeroDem },
      uDemNearRect: { value: new THREE.Vector4(-1e7, -1e7, 1, 1) },
      uSol: { value: zeroDem }, uZone: { value: new THREE.Vector4(1e7,1e7,1,1) },
      uHasDem: { value: 0 },
      uShipShadow: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
      uShipShadowDir: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uVitesse: { value: new Float32Array(8) },
      uShipShadowCount: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: oceanVS,
      fragmentShader: mer,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  setWind(windSpeed) {
    this.uniforms.uSubVar.value = subgridSlopeVariance(windSpeed);
  }

  update(camera, time) {
    const u = this.uniforms;
    for (let i = 0; i < 3; i++) {
      const t = this.fft.tex(i);
      u['uDisp' + i].value = t.disp;
      u['uDeriv' + i].value = t.deriv;
      u['uSlope2' + i].value = t.slope2;
    }
    u.uCenter.value.set(camera.position.x, camera.position.z);
    u.uTime.value = time;
  }
}
