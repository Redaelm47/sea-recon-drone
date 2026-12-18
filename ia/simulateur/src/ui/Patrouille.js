// Les seules inscriptions du journal proviennent des alertes complètes de la chaîne.
export class Patrouille {
  constructor(app, root) {
    this.app=app;
    this.plaques=new Set();
    this.etat=document.createElement('section');
    this.etat.className='hud patrouille';
    this.etat.innerHTML=`
      <div class="pat-depart">
        <button type="button" class="carte-route">Voir la route <kbd>C</kbd></button>
        <button type="button" class="lancer-route">Lancer la patrouille <kbd>Entrée</kbd></button>
      </div>
      <div class="pat-suivi">
        <span class="pat-phase"></span>
        <ol aria-label="Immatriculations lues"></ol>
      </div>`;
    this.etat.querySelector('.lancer-route').onclick=()=>app.lancerPatrouille();
    this.etat.querySelector('.carte-route').onclick=()=>app.map.toggle(true);
    this.phase=this.etat.querySelector('.pat-phase');
    this.liste=this.etat.querySelector('ol');
    this.etat.hidden=!app.presentation;
    this.note=document.createElement('div');
    this.note.className='hud lecture-confirmee';
    this.note.setAttribute('role','status');
    this.note.innerHTML=`<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14"/><path d="m9 16 5 5 9-10" pathLength="1"/></svg>
      <div><small>Immatriculation lue</small><strong></strong></div>`;
    this.note.hidden=true;
    root.append(this.etat,this.note);
    this.actualiser();
  }

  lire(m) {
    if(m.complete!==true || typeof m.immatriculation!=='string') return;
    const numero=m.immatriculation.trim().toUpperCase().replace(/\s+/g,' ');
    if(!numero || this.plaques.has(numero)) return;
    this.plaques.add(numero);
    const ligne=document.createElement('li');
    ligne.textContent=numero;
    this.liste.append(ligne);
    if(this.liste.children.length>3) this.liste.firstElementChild.remove();
    this.note.querySelector('strong').textContent=numero;
    this.note.hidden=false;
    this.note.classList.remove('lue');
    void this.note.offsetWidth;
    this.note.classList.add('lue');
    clearTimeout(this.delai);
    this.delai=setTimeout(()=>{this.note.hidden=true;},3900);
  }

  actualiser() {
    const a=this.app;
    if(!a.presentation) return;
    const u=a.usv;
    this.etat.classList.toggle('avant',a.enAttente);
    this.etat.querySelector('.lancer-route').disabled=a.bridge.enabled && a.bridge.status!=='connected';
    // Sans chaîne IA (version en ligne), la patrouille tourne quand même : pas de « IA déconnectée ».
    const texte=a.bridge.enabled && a.bridge.status!=='connected' ? 'IA déconnectée' :
      u.mode==='external' ? 'Approche en cours' :
      u.mode==='mission' ? (a.time<this.reprise ? 'Route reprise' : 'Route · point '+(u.wp+1)+' sur '+u.route.length) :
      u.mode==='manual' ? 'Pilotage manuel' : 'Navigation';
    if(this.phase.textContent!==texte) this.phase.textContent=texte;
  }
}
