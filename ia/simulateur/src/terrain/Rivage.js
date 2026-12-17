import * as THREE from 'three';
import { makeShipMaterial } from '../ships/shipMaterial.js';

function cale() {
  // 9,15 % de pente sur le profil central du MNT, joints entre dalles.
  const g=new THREE.Group(),angle=Math.atan(.0915);
  g.position.set(-515,5.23,-1016.9);
  g.rotation.y=-Math.atan(.085);
  const beton=makeShipMaterial({color:0xb8b3a5,roughness:.86,grime:.52});
  const algues=makeShipMaterial({color:0x656350,roughness:.43,grime:.42});
  const geom=new THREE.BoxGeometry(3.62,1.65,4.22);
  for(let i=0;i<20;i++) {
    const x=(i+.5)*3.6;
    const dalle=new THREE.Mesh(geom,i<13?beton:algues);
    dalle.rotation.z=-angle;
    dalle.position.set(x,-x*.091-.76,0);
    g.add(dalle);
  }
  return g;
}

export function construireRivage(terrain) {
  const rampe=cale();
  terrain.group.add(rampe);
  return rampe;
}
