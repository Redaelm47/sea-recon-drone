import test from 'node:test';
import assert from 'node:assert/strict';
import { Pistes } from '../src/ui/Pistes.js';

const boite = { id_piste: 7, bbox: [20, 90, 180, 122], images_sures: 6, score: .67,
  types: ['peche', 'vedette'], distance_m: 55.2, immatriculation: 'BR 521347' };

test('une piste faible ne déplace pas une plaque reconnue sur la côte', () => {
  const suivi = new Pistes();
  suivi.recevoir([boite], 100);
  assert.match(suivi.pistes.get(7).texte, /pêche \?.*55 m sim\..*67 %.*BR 521347/);
  const faible = {...boite, images_sures: 0, score: .23};
  suivi.recevoir([faible], 195);
  assert.equal(suivi.pistes.get(7).sure, 100);
  suivi.recevoir([{...faible, bbox:[250, 40, 310, 75]}], 220);
  assert.equal(suivi.pistes.size, 0);
  suivi.recevoir([boite], 300);
  suivi.recevoir([faible], 490);
  assert.equal(suivi.pistes.get(7).faible,true);
  suivi.recevoir([faible], 1240);
  assert.equal(suivi.pistes.size, 0);
});

test('pas de plaque candidate, de distance inventée ou de boîte vide', () => {
  const suivi = new Pistes();
  suivi.recevoir([null, {bbox:[5,9,0,10]}, {bbox:[0,0,1,2], lecture:'BR 123456'}], 10);
  assert.equal(suivi.pistes.size, 1);
  assert.equal([...suivi.pistes.values()][0].texte,'Navire');
  suivi.recevoir([], 120);
  assert.equal(suivi.pistes.size, 0);
});

test('deux étiquettes proches restent distinctes et expirent sans nouveau message', () => {
  const suivi = new Pistes(), positions=[];
  suivi.recevoir([boite,{...boite, id_piste: 8, bbox:[190,90,330,135]}], 20);
  const ctx=new Proxy({measureText:()=>({width:220}),fillText:(s,x,y)=>positions.push(y)},
    {get:(obj,key)=>obj[key] ?? (()=>{})});
  suivi.dessiner(ctx,600,400,{w:600,h:400},30);
  assert.equal(new Set(positions).size,2);
  suivi.dessiner(ctx,600,400,{w:600,h:400},700);
  assert.equal(suivi.pistes.size,0);
});

test('une perte brève reste signalée sans afficher une plaque ou un score périmés',()=>{
  const suivi=new Pistes(), labels=[];
  const ctx=new Proxy({measureText:()=>({width:115}),fillText:s=>labels.push(s)},
    {get:(obj,key)=>obj[key] ?? (()=>{})});
  const draw=t=>suivi.dessiner(ctx,600,400,{w:600,h:400},t);
  suivi.recevoir([boite],10);
  suivi.recevoir([],110);draw(120);
  suivi.recevoir([{...boite,images_sures:0,bbox:[22,90,182,122]}],210);draw(220);
  assert.deepEqual(labels,['Dernière position','Suivi incertain']);
  suivi.recevoir([boite],300);draw(310);
  assert.match(labels.at(-1),/BR 521347/);
  draw(781);
  assert.equal(suivi.pistes.size,0);
});

test('une rotation de la caméra sort le dernier cadre du champ',()=>{
  const suivi=new Pistes(), labels=[];
  const ctx=new Proxy({measureText:()=>({width:115}),fillText:s=>labels.push(s)},
    {get:(obj,key)=>obj[key] ?? (()=>{})});
  suivi.recevoir([boite],10,0);
  suivi.dessiner(ctx,600,400,{w:600,h:400},30,Math.PI/2,65);
  assert.deepEqual(labels,[]);
  suivi.dessiner(ctx,600,400,{w:600,h:400},60,0,65);
  assert.equal(labels.length,1);
});
