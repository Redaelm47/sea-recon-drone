import * as THREE from 'three';

// La caméra virtuelle regarde la scène depuis l'autre côté du plan de marée.
// Le fond est transparent. Le matériau de la mer y substitue le ciel, par pixel.
export class Reflets {
  constructor(uniforms) {
    this.camera = new THREE.PerspectiveCamera();
    this.cible = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.matrice = new THREE.Matrix4();
    this.direction = new THREE.Vector3();
    this.plan = new THREE.Plane();
    this.coin = new THREE.Vector4();
    this.couleur = new THREE.Color();
    uniforms.uMiroir = { value: this.cible.texture };
    uniforms.uProjectionMer = { value: this.matrice };
  }

  resize(w, h) {
    const ratio = Math.min(0.55, 960 / w);
    this.cible.setSize(Math.ceil(w * ratio), Math.ceil(h * ratio));
  }

  render(app, niveau) {
    const { camera: vue, renderer: r, scene, ocean, sky, rain } = app;
    const cam = this.camera;
    cam.position.copy(vue.position);
    cam.position.y = 2 * niveau - Math.max(vue.position.y, niveau + 0.04);
    vue.getWorldDirection(this.direction);
    this.direction.y *= -1;
    cam.up.set(0, 1, 0).applyQuaternion(vue.quaternion);
    cam.up.y *= -1;
    cam.lookAt(this.direction.add(cam.position));
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(vue.projectionMatrix);
    const p = cam.projectionMatrix.elements;
    // Champ élargi pour garder les reflets déviés près des bords de l'écran.
    p[0] *= 0.83;
    p[5] *= 0.83;
    // Plan de coupe oblique, pour éviter de réfléchir la partie immergée des coques.
    this.plan.normal.set(0, 1, 0);
    this.plan.constant = -niveau;
    this.plan.applyMatrix4(cam.matrixWorldInverse);
    const n = this.plan.normal;
    const q = this.coin.set(Math.sign(n.x) / p[0], Math.sign(n.y) / p[5], -1, (1 + p[10]) / p[14]);
    const d = n.x * q.x + n.y * q.y + n.z * q.z + this.plan.constant * q.w;
    if (d > 0.0001) {
      const k = 2 / d;
      p[2] = n.x * k; p[6] = n.y * k; p[10] = n.z * k + 1; p[14] = this.plan.constant * k;
    }
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    this.matrice.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const fond = r.getClearAlpha(), cible = r.getRenderTarget(), pluie = rain.mesh.visible;
    const mer = ocean.mesh.visible, ciel = sky.background.visible;
    r.getClearColor(this.couleur);
    ocean.mesh.visible = sky.background.visible = rain.mesh.visible = false;
    r.setRenderTarget(this.cible);
    r.setClearColor(0, 0);
    try {
      r.render(scene, cam);
    } finally {
      r.setRenderTarget(cible);
      r.setClearColor(this.couleur, fond);
      ocean.mesh.visible = mer;
      sky.background.visible = ciel;
      rain.mesh.visible = pluie;
    }
  }
}
