import test from 'node:test';
import assert from 'node:assert/strict';
import { Bridge } from '../src/bridge/Bridge.js';

test('la caméra reste bornée à une capture en vol et conserve la pose de la photo',async()=>{
  const lien=new Bridge(), paquets=[];
  lien.status='connected';
  lien.ws={readyState:1,bufferedAmount:0,send:buf=>paquets.push(buf)};
  lien._compat=true;
  let fin, prises=0;
  lien.capturer=()=>new Promise(resolve=>{fin=resolve; prises++});
  const capture=t=>lien.maybeSend({},t,()=>({t}));
  capture(100); capture(250);
  assert.equal(prises,1);
  fin(new Uint8Array([5,6]));
  await Promise.resolve();
  const vue=new DataView(paquets[0].buffer);
  const n=vue.getUint32(0,true);
  assert.equal(JSON.parse(new TextDecoder().decode(paquets[0].slice(4,4+n))).t,100);
  assert.deepEqual([...paquets[0].slice(4+n)],[5,6]);
  capture(300);
  lien.ws={...lien.ws};
  fin(new Uint8Array([9]));
  await Promise.resolve();
  assert.equal(paquets.length,1);
  lien.ws.bufferedAmount=20;
  capture(500);
  assert.equal(prises,2);
});
