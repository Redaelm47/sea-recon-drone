import * as THREE from 'three';

// Deux échelles de gouttes. Chaque événement produit une couronne très brève,
// suivie d'un train d'ondes amorti. Les impacts restent fixes dans le monde.
export const impacts = /* glsl */ `
vec3 impact(vec2 p,float t,float taux,float pas) {
  vec2 id = floor(p);
  float cycle = t + alea(id);
  vec2 cle = id + floor(cycle)*13.17;
  vec2 q = fract(p)-.5 + .31*(vec2(alea(cle+4.),alea(cle+8.))-.5);
  float r = length(q);
  float age = fract(cycle);
  float x = r-age*.34;
  float actif = step(alea(cle+17.),taux)*(1.-age)*(1.-smoothstep(.26,.34,r));
  float onde = sin(89.*x)*exp(-abs(x)*16.)*(1.-smoothstep(.02,.07,pas));
  float rebond = exp(-r*r*570.)*(1.-smoothstep(.01,.17,age));
  return actif*vec3(q/max(.001,r)*onde*.19,rebond*.86);
}
vec3 cercles(vec2 p,float t,float pluie,float pixel) {
  return impact(p*3.2,t*2.35,pluie,pixel*3.2)
       + impact(p*5.7+6.,t*3.1,pluie*.8,pixel*5.7)*.8;
}
`;

// Volume de précipitations autour de l'observateur. Chaque quadrilatère suit
// la trajectoire projetée de la goutte pendant le temps de pose.
export class Averse {
  constructor() {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex([0,1,2,2,1,3]);
    geo.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3));
    const graines = new Float32Array(36000*4);
    let etat = 71273;
    for (let i=0; i<graines.length; i++) {
      etat = (Math.imul(etat,1664525)+1013904223) >>> 0;
      graines[i] = etat / 4294967296;
    }
    geo.setAttribute('graine',new THREE.InstancedBufferAttribute(graines,4));
    this.u = {
      temps: {value:0}, vent: {value:new THREE.Vector3()}, lumiere: {value:new THREE.Vector3()},
      hauteur: {value:720}, niveau: {value:0},
    };
    const mat = new THREE.ShaderMaterial({
      uniforms:this.u, transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
      vertexShader: /* glsl */ `
        attribute vec4 graine;
        uniform vec3 vent;
        uniform float temps, hauteur, niveau;
        varying vec2 coord;
        varying float gain;
        void main() {
          float taille = graine.w;
          float volume = mix(13.,47.,step(.38,graine.z));
          vec3 vitesse = vec3(0.,-4.1-5.2*taille,0.)+vent*(.55+.33*taille);
          vec3 p = graine.xyz*vec3(1.,1.,2.618)*volume+temps*vitesse;
          p.x += .13*sin(temps*2.1+graine.y*90.);
          vec3 rel = mod(p-cameraPosition+.5*volume,volume)-.5*volume;
          vec3 centre = (mat3(viewMatrix)*rel);
          float d = -centre.z;
          vec3 trajet = mat3(viewMatrix)*vitesse*(.0028+.003*taille);
          vec2 axe = trajet.xy+centre.xy*trajet.z/max(.1,d);
          vec2 perp = normalize(vec2(-axe.y,axe.x)+.000001);
          float pixel = 2.*max(.1,d)/(hauteur*projectionMatrix[1][1]);
          float flou = .001+.003*(1.-smoothstep(.3,2.,d));
          float rayon = max(.88*pixel,flou);
          centre += trajet*position.y;
          centre.xy += perp*rayon*position.x;
          gain = (.21+.55*taille)*min(1.,.003/rayon)*smoothstep(.18,1.3,d)
            *(1.-smoothstep(.36,.5,length(rel)/volume))*smoothstep(-.05,.08,rel.y+cameraPosition.y-niveau);
          coord = position.xy;
          gl_Position = projectionMatrix*vec4(centre,1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 lumiere;
        varying vec2 coord;
        varying float gain;
        void main() {
          float a = exp(-3.2*coord.x*coord.x)*(1.-coord.y*coord.y);
          gl_FragColor = vec4(lumiere,gain*a);
        }`,
    });
    this.mesh = new THREE.Mesh(geo,mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  update(temps, pluie, vers, vent, luminosite, hauteur, niveau) {
    this.mesh.visible = pluie > 0;
    this.mesh.geometry.instanceCount = Math.round(pluie*36000);
    this.u.temps.value = temps;
    this.u.vent.value.set(Math.sin(vers)*vent,0,-Math.cos(vers)*vent);
    this.u.lumiere.value.set(2.1,2.24,2.41).multiplyScalar(luminosite);
    this.u.hauteur.value = hauteur;
    this.u.niveau.value = niveau;
  }
}
