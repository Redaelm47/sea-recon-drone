import * as THREE from 'three';

// Caméra d'observation indépendante du pilote et de la caméra embarquée.
export class Travelling {
  constructor() {
    this.cible = new THREE.Vector3();
    this.azimut = -73;
    this.elevation = 0;
    this.zoom = 1;
    this.phase = 0;
  }

  update(cam, navire, dt, niveau) {
    this.phase += dt;
    const t = this.phase;
    const largeur = Math.max(navire.L, 4);
    const angle = navire.heading + THREE.MathUtils.degToRad(this.azimut + 23*Math.sin(.096*t));
    const hauteur = .15 + .22*(1.-Math.cos(.145*t)) + this.elevation;
    cam.fov = 33;
    cam.near = .08;
    const recul = largeur * this.zoom * (1.65+.19*Math.cos(t*.124)) * Math.max(1,1.65/cam.aspect);
    const y = Math.max(niveau,navire.waterY);
    const x = navire.pos.x, z = navire.pos.y;
    cam.position.set(x+Math.sin(angle)*recul,
      Math.max(y+.6,niveau+largeur*hauteur+.12*Math.sin(.82*t)),z-Math.cos(angle)*recul);
    const avance = largeur*.072;
    this.cible.set(x+avance*Math.sin(navire.heading),niveau+.134*largeur+.18*(y-niveau),z-avance*Math.cos(navire.heading));
    cam.lookAt(this.cible);
  }
}
