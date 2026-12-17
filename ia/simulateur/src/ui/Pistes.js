import { TYPE_FR } from './ChainPanel.js';

// Une piste est exclusivement alimentée par les messages de la passerelle.
// Seule la distance provient de la simulation, si la passerelle a une correspondance.
const PERTE_MS = 480;
const FAIBLE_MS = 900;

export class Pistes {
  constructor() {
    this.pistes = new Map();
    this.dernier = 0;
  }

  recevoir(boites, t, cap) {
    const vues = new Set();
    for (const [i, d] of boites.entries()) {
      if (!d || !Array.isArray(d.bbox) || d.bbox.length !== 4 || !d.bbox.every(Number.isFinite)) continue;
      const [x,y,X,Y] = d.bbox;
      if (X <= x || Y <= y) continue;
      const id = d.id_piste ?? ('sans-id-' + i);
      let p = this.pistes.get(id);
      const faible = d.images_sures === 0;
      const continu = p && d.id_piste != null && t-p.t < PERTE_MS && p.ecran === !!d.bbox_display;
      if (faible) {
        // Une observation faible peut prolonger une piste sûre, jamais en créer une.
        if (!continu || t-p.sure > FAIBLE_MS) continue;
        const [l,h,r,b]=p.but;
        const intersection=Math.max(0,Math.min(r,X)-Math.max(l,x))*Math.max(0,Math.min(b,Y)-Math.max(h,y));
        if (intersection < .35*Math.max((r-l)*(b-h),(X-x)*(Y-y))) {
          this.pistes.delete(id);
          continue;
        }
      }
      vues.add(id);
      if (!continu || Math.abs(x-p.but[0]) > X-x || Math.abs(y-p.but[1]) > Y-y) {
        p = {b:d.bbox.slice(), ecran:!!d.bbox_display, suivie:d.id_piste != null};
        this.pistes.set(id,p);
      }
      p.but = d.bbox.slice();
      if (Number.isFinite(cap) && Math.abs(Math.sin(cap-p.cap)) > .015) p.b = d.bbox.slice();
      p.cap = cap;
      p.t = t;
      p.faible = faible;
      p.absente = false;
      if (faible) continue;
      p.sure = t;
      const plaque = typeof d.immatriculation === 'string' ? d.immatriculation.trim() : '';
      p.couleur = plaque ? '#8cf1af' : '#ffffff';
      const pistes = Array.isArray(d.types) ? d.types : [];
      const types = pistes.length ? (TYPE_FR[pistes[0]] || pistes[0]) + (pistes.length>1 ? ' ?' : '') : '';
      const infos = [types || 'Navire'];
      if (Number.isFinite(d.distance_m) && d.distance_m >= 0) infos.push(Math.round(d.distance_m)+' m sim.');
      if (Number.isFinite(d.score)) infos.push(Math.round(d.score*100)+' %');
      if (plaque) infos.push(plaque);
      p.texte = infos.join('  ·  ');
    }
    for (const [id,p] of this.pistes) {
      if (vues.has(id)) continue;
      if (!p.suivie || t-p.t >= PERTE_MS || t-p.sure > FAIBLE_MS) this.pistes.delete(id);
      else p.absente = true;
    }
  }

  dessiner(ctx,w,h,format,t,cap,fov) {
    const gain = 1-Math.exp(-Math.max(0,t-this.dernier)/42);
    this.dernier=t;
    ctx.save();
    ctx.beginPath(); ctx.rect(0,0,w,h); ctx.clip();
    ctx.font = '500 12px -apple-system, system-ui, sans-serif';
    ctx.lineJoin = 'miter';
    const etiquettes=[];
    for (const [id,p] of this.pistes) {
      const age=t-p.t;
      if (age >= PERTE_MS || t-p.sure > FAIBLE_MS) {this.pistes.delete(id);continue;}
      const perdu=p.absente || age>230;
      const texte=perdu ? 'Dernière position' : p.faible ? 'Suivi incertain' : p.texte;
      const couleur=perdu || p.faible ? '#e2e8e9' : p.couleur;
      ctx.globalAlpha=perdu ? Math.min(.74,(PERTE_MS-age)/260) : p.faible ? .84 : 1;
      ctx.setLineDash(perdu ? [4,4] : []);
      for(let j=0;j<4;j++) p.b[j]+=(p.but[j]-p.b[j])*gain;
      const sx=p.ecran?1:w/format.w,sy=p.ecran?1:h/format.h;
      let l=p.b[0]*sx,r=p.b[2]*sx;
      const b=p.b[3]*sy,y=p.b[1]*sy;
      // Entre la photo et le rendu de la réponse, la caméra a pu pivoter.
      if (Number.isFinite(p.cap) && Number.isFinite(cap) && fov>0 && !p.ecran) {
        const f=w/(2*Math.tan(fov*Math.PI/360));
        const centre=(l+r)/2;
        const rayon=Math.atan2(centre-w/2,f)+p.cap-cap;
        if (Math.cos(rayon)<=0) continue;
        const dx=w/2+f*Math.tan(rayon)-centre;
        l+=dx; r+=dx;
        if (r<0 || l>w) continue;
      }
      const n=Math.min(18,(r-l)*.27,(b-y)*.34);
      ctx.beginPath();
      ctx.moveTo(l+n,y); ctx.lineTo(l,y); ctx.lineTo(l,y+n);
      ctx.moveTo(r-n,y); ctx.lineTo(r,y); ctx.lineTo(r,y+n);
      ctx.moveTo(l+n,b); ctx.lineTo(l,b); ctx.lineTo(l,b-n);
      ctx.moveTo(r-n,b); ctx.lineTo(r,b); ctx.lineTo(r,b-n);
      ctx.strokeStyle='rgba(0,15,19,.58)'; ctx.lineWidth=3.4; ctx.stroke();
      ctx.strokeStyle=couleur; ctx.lineWidth=1.65; ctx.stroke();
      const largeur=Math.min(w-8,ctx.measureText(texte).width+16);
      const x=Math.max(4,Math.min(w-largeur-4,l));
      const libre=haut=>haut>=2 && haut<=h-25 && !etiquettes.some(e=>
        x<e.fin+4 && x+largeur>e.x-4 && Math.abs(haut-e.haut)<26);
      const haut=[y-29,b+6,y-55,b+32].find(libre);
      if(haut==null) continue;
      etiquettes.push({x,fin:x+largeur,haut});
      ctx.fillStyle='rgba(8,19,23,.76)';
      ctx.beginPath(); ctx.roundRect(x,haut,largeur,23,4); ctx.fill();
      ctx.fillStyle=couleur;
      ctx.fillText(texte,x+8,haut+16,largeur-16);
    }
    ctx.restore();
  }
}
