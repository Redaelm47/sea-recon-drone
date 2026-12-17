import * as THREE from 'three';

// Gerbes balistiques au brion des coques proches. Les particules restent en
// coordonnées monde après émission, même si le navire change de cap.
const N = 2400;
export class Embruns {
  constructor() {
    this.position = new Float32Array(3*N);
    this.vitesse = new Float32Array(3*N);
    this.vie = new Float32Array(N);
    this.index = 0;
    this.reste = 0;
    this.graine = 8531;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.position,3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('vie', new THREE.BufferAttribute(this.vie,1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      depthWrite: false, transparent: true,
      uniforms: { focale: {value:1}, teinte: {value:new THREE.Vector3()} },
      vertexShader: /* glsl */ `
        attribute float vie;
        uniform float focale;
        varying float alpha;
        void main(){
          vec4 p = viewMatrix*vec4(position,1.);
          float rayon = mix(.065,.012,smoothstep(.04,.52,vie));
          gl_PointSize = clamp(focale*rayon/max(.2,-p.z),1.,22.);
          gl_Position = projectionMatrix*p;
          alpha = .62*smoothstep(.0,.32,vie)*smoothstep(.2,2.,-p.z);
          if(vie<=0.) gl_Position=vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 teinte;
        varying float alpha;
        void main(){
          vec2 uv=gl_PointCoord*2.-1.;
          gl_FragColor=vec4(teinte,alpha*exp(-3.8*dot(uv,uv)));
        }`,
    });
    this.mesh = new THREE.Points(geo,mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  hasard() {
    this.graine = (Math.imul(this.graine,1664525)+1013904223) >>> 0;
    return this.graine/4294967296;
  }

  update(app, dt, vent) {
    const p = this.position, v = this.vitesse;
    const wx = Math.sin(vent)*app.settings.wind, wz = -Math.cos(vent)*app.settings.wind;
    let actifs = 0;
    for (let i=0; i<N; i++) {
      if (this.vie[i]<=0) continue;
      const j = 3*i;
      v[j] += (wx-v[j])*.46*dt;
      v[j+1] -= 9.81*dt;
      v[j+2] += (wz-v[j+2])*.46*dt;
      p[j] += v[j]*dt; p[j+1] += v[j+1]*dt; p[j+2] += v[j+2]*dt;
      this.vie[i] -= dt;
      actifs++;
    }
    const cam = app.camera.position;
    for (const b of app.traffic.vessels) {
      if (b.speed<1.6 || Math.hypot(b.pos.x-cam.x,b.pos.y-cam.z)>95+b.L*.5) continue;
      const fx = Math.sin(b.heading), fz = -Math.cos(b.heading);
      const choc = THREE.MathUtils.clamp(-b.dof.heave.v-b.dof.pitch.v*b.L*.4,0,2.4);
      const energie = Math.min(1.7,(b.speed-1.6)*.23 + choc*.58);
      this.reste += dt*energie*(700+choc*840);
      while (this.reste>=1) {
        this.reste--;
        const i = this.index, j = 3*i;
        this.index = (i+1)%N;
        const signe = this.hasard()>.5 ? 1 : -1;
        const u = this.hasard();
        const dx = (.46-.18*u)*b.L, dz = signe*(.17+.28*u)*b.B;
        p[j] = b.pos.x+dx*fx-dz*fz;
        p[j+2] = b.pos.y+dx*fz+dz*fx;
        p[j+1] = b.waterY+.05+.13*this.hasard();
        const avant = b.speed*(.27+.54*this.hasard()), cote = signe*(.6+this.hasard()*2.2)*energie;
        v[j] = avant*fx-cote*fz;
        v[j+2] = avant*fz+cote*fx;
        v[j+1] = (.55+2.35*this.hasard())*energie;
        this.vie[i] = .24+.17*v[j+1];
        actifs++;
      }
    }
    this.mesh.visible = actifs>0;
    if (!actifs) return;
    const u = this.mesh.material.uniforms;
    u.focale.value = app.renderSize.h*app.camera.projectionMatrix.elements[5]*.5;
    u.teinte.value.setScalar(Math.max(.02,app.fx.avgLum)*2.65).addScaledVector(app.sky.sunColor,.105);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.vie.needsUpdate = true;
  }
}
