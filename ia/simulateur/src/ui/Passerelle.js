const traits = {
  relancer: '<path d="M3 4v6h6M3.3 10a9 9 0 1 1 1.2 7"/>',
  onboard: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M8 6l1-2h6l1 2"/><circle cx="12" cy="13" r="4"/>',
  chase: '<path d="M2 13l10-4 10 4-4 6H6zM7 11V6h10v5M12 9v9M4 22h16"/>',
  free: '<path d="M3 11L21 3l-7 18-3-7zM11 14L21 3"/>',
  travelling: '<rect x="2" y="5" width="14" height="14" rx="3"/><path d="M16 10l6-3v10l-6-3"/>',
  meteo: '<path d="M4 17h15a3 3 0 0 0 0-6h-1a6 6 0 0 0-11.7 1A2.6 2.6 0 0 0 4 17zM7 21h10"/>',
  soleil: '<path d="M2 17h20M6 21h12M5 17a7 7 0 0 1 14 0M12 3v3M2 7l2 2M22 7l-2 2"/>',
  pluie: '<path d="M5 14a4 4 0 0 1 1-8 6 6 0 0 1 11 1 3.5 3.5 0 0 1 2 7M8 13l-2 6M13 14l-2 7M18 16l-1 3"/>',
  ais: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12L19 5"/><circle cx="7" cy="16" r="1"/>',
  vent: '<path d="M2 8h11a3 3 0 1 0-3-3M4 12h15a2.5 2.5 0 1 0-2-4M2 16h10a3 3 0 1 1-3 3"/>',
  mer: '<path d="M2 9q2 3 5 0t5 0 5 0 5 0M2 15q2 3 5 0t5 0 5 0 5 0"/>',
  fermer: '<path d="M6 6l12 12M6 18L18 6"/>',
};
const icone = nom => `<svg aria-hidden="true" viewBox="0 0 24 24">${traits[nom]}</svg>`;
export const marque = `<svg class="marque" viewBox="0 0 48 36" aria-hidden="true"><path fill="currentColor" d="M3 22 30 1l-9 19-9 2zm22-3L32 5l9 15zM0 26q14-6 28-2t20-1q-6 9-21 6T0 26zm6 5q8-2 20 1t17-1q-6 7-20 4T6 31z"/></svg>`;

export function installer(h, el, icons) {
  const a = h.app, root = h.root;
  const q = s => root.querySelector(s);
  function bouton(parent, nom, titre, action, texte='') {
    const b = el('button','outil',(icons[nom] || icone(nom)) + (texte ? `<span>${texte}</span>` : ''));
    b.title = titre;
    b.setAttribute('aria-label',titre);
    b.onclick = action;
    parent.append(b);
    return b;
  }

  const bandeau = el('header','hud bandeau',`
    <div class="actions"></div>`);
  root.append(bandeau);
  const actions = q('.actions');
  if (!a.campagne) {
    const relancer = bouton(actions,'relancer','Relancer la simulation',()=>location.reload(),'Relancer la simulation');
    relancer.classList.add('relancer');
  }
  h.meteo = bouton(actions,'soleil','Météo et heure',()=>h.panneau('meteo'),'Couchant');
  h.meteo.insertAdjacentHTML('beforeend','<time id="clock"></time>');
  h.meteo.classList.add('meteo');
  h.setBtn = bouton(actions,'sliders','Réglages de la simulation',()=>h.panneau('reglages'));
  bouton(actions,'full','Plein écran (F)',()=>a.toggleFullscreen());
  bouton(actions,'eye','Masquer les instruments (H)',()=>h.toggleHidden());

  const nav = el('section','hud navigation',`
    <button class="radar" title="Carte du goulet (C)" aria-label="Ouvrir la carte"><canvas width="400" height="400"></canvas><i>N</i><span class="scale"></span></button>
    <div class="mesures"><div class="legende">Drone <span id="t-mode"></span></div>
      <div class="lecture"><div id="t-hdg"></div><div id="t-sog"></div></div>
      <div class="coords"><span id="t-lat"></span> <span id="t-lon"></span></div>
      <button id="t-take"></button><span id="t-hint"></span>
      <div class="moteur"><span><i id="t-rud"></i></span><b id="t-thr"></b></div>
    </div>`);
  root.append(nav);
  q('#t-take').onclick = () => a.setManual(a.usv.mode !== 'manual');
  h.mm = q('.radar canvas');
  h.mmScale = q('.scale');
  h.mmRange = a.presentation ? 350 : 650;
  h.etatIA = el('span','etat-ia');
  q('.mesures').append(h.etatIA);
  const menu=el('button','hud menu','<svg viewBox="0 0 24 24"><path d="M4 8h16M4 15h16"/></svg>');
  menu.title='Commandes et caméras (I)';
  menu.setAttribute('aria-label',menu.title);
  menu.onclick=()=>h.commandes();
  root.append(menu);
  h.commandes = (etat=!root.classList.contains('commandes')) => {
    root.classList.toggle('commandes',etat);
    menu.setAttribute('aria-expanded',String(etat));
    if(!etat) h.panneau(null);
  };
  q('.radar').onclick = () => a.map.toggle(true);
  q('.radar').onwheel = e => {
    e.preventDefault();
    h.mmRange = Math.min(24000,Math.max(300,h.mmRange*(e.deltaY>0 ? 1.15 : .87)));
  };

  const vues = h.viewsEl = el('nav','hud objectifs');
  vues.setAttribute('aria-label','Position de la caméra');
  for (const [k,label,num] of [['onboard','Embarquée',1],['chase','Poursuite',2],['free','Libre',3],['travelling','Cinéma',4]]) {
    const b = bouton(vues,k,`${label} (${num})`,()=>a.setView(k),label);
    b.dataset.view = k;
    b.onclick = () => { a.setView(k); h.commandes(false); };
  }
  root.append(vues);
  const etat = el('div','hud conditions',`
    <div class="releves"><span>${icone('vent')} <b id="t-wind"></b></span><span>${icone('mer')} <b id="t-sea"></b></span></div>
    <div class="outils"></div>`);
  root.append(etat);
  const outils = q('.outils');
  h.aisBtn = bouton(outils,'ais','Trafic et cibles AIS',()=>h.panneau('ais'),'Trafic');
  h.mapBtn = bouton(outils,'map','Ouvrir la carte (C)',()=>{h.commandes(false); a.map.toggle(true);},'Carte');
  h.targetsEl = el('aside','hud volet trafic');
  h.drawer = el('aside','hud volet drawer');
  root.append(h.targetsEl,h.drawer);
  h.buildDrawer();
  const reglage = el('div','liaison');
  h.gtBtn = bouton(reglage,'box','Vérité terrain (B)',()=>h.toggleGT(),'Boîtes');
  h.bridgeBtn = bouton(reglage,'link','Connexion à la chaîne IA',()=>{ if(!a.bridge.enabled) a.setView('onboard'); a.bridge.enable(!a.bridge.enabled); },'Chaîne IA');
  h.drawer.querySelector('[data-section="reglages"]').after(reglage);
  for (const [volet,titre] of [[h.targetsEl,'Trafic AIS'],[h.drawer,'Conditions de mer']]) {
    const tete = el('div','entete',`<h3>${titre}</h3>`);
    bouton(tete,'fermer','Fermer (Échap)',()=>h.panneau(null));
    volet.prepend(tete);
  }
  h.liste = el('div','liste');
  h.targetsEl.append(el('p','consigne','Observer change la caméra. Approcher déplace le drone.'),h.liste);
  h.liste.onclick = e => {
    const item = e.target.closest('[data-id]');
    if (!item) return;
    const navire = a.traffic.vessels.find(x=>x.id===Number(item.dataset.id));
    if (navire) {
      if (item.dataset.action === 'voir') {
        a.sujet = navire;
        a.setView('travelling');
      } else {
        a.setView('onboard'); a.operatorOverride = true; a.approach(navire);
      }
      h.commandes(false);
    }
  };
  a.canvas.addEventListener('pointerdown',()=>h.commandes(false));
  h.alertEl = el('div','hud alert','<i></i><span></span><small></small>');
  h.commandes(false);
  h.alertEl.setAttribute('role','status');
  root.append(h.alertEl);
}

export function actualiser(h) {
  const a=h.app, meteo=a.settings.weather;
  if (h.temps !== meteo) {
    h.temps=meteo;
    h.meteo.querySelector('span').textContent=meteo;
    h.meteo.querySelector('svg').outerHTML=icone(['Pluie','Grain'].includes(meteo)?'pluie':['Couchant','Clair'].includes(meteo)?'soleil':'meteo');
    for (const b of h.drawer.querySelectorAll('.chip')) b.classList.toggle('on',b.textContent===meteo);
  }
  h.etatIA.textContent = !a.bridge.enabled ? '' : a.bridge.status !== 'connected' ? 'IA · connexion…' :
    a.enAttente ? 'IA prête' : a.view !== 'onboard' ? 'IA en pause' : 'IA active';
  h.root.classList.toggle('manuel',a.usv.mode==='manual');
  const film=h.viewsEl.querySelector('[data-view="travelling"]');
  film.disabled = a.campagne || !a.traffic.vessels.length;
  h.bridgeBtn.querySelector('span').textContent = a.bridge.status==='connected' ? 'IA connectée' : a.bridge.enabled ? 'Connexion…' : 'Chaîne IA';
}
