# Iroise, simulateur 3D du drone de surface

**[▶ Jouer dans le navigateur](https://redaelm47.github.io/sea-recon-drone/)** : la patrouille de démonstration en ligne, avec les réglages de la démo, sans rien installer : `C` pour voir la route, `Entrée` pour partir. Sans la chaîne IA, donc sans détection.

Iroise montre, dans le navigateur, ce que voit la caméra d'un petit drone de surface (USV) qui patrouille dans le Goulet et la rade de Brest, et l'envoie en temps réel à une chaîne de vision (détection, suivi, identification). La chaîne renvoie ses détections, ses alertes et ses consignes de pilotage : le drone simulé s'approche du navire, la chaîne lit l'immatriculation, puis le drone reprend sa route. Toute la boucle tourne sur un seul ordinateur, sans sortir en mer.

La géographie est réelle : relief LiDAR HD et orthophotos de l'IGN, bathymétrie EMODnet, chenaux d'accès au port. La mer, le ciel, la pluie et les défauts de la caméra sont simulés pour mettre la vision en difficulté de façon reproductible.

![Patrouille par coup de vent : la chaîne IA repère un chalutier, le drone s'en approche à travers la houle et la chaîne lit BR 521347](../../docs/media/simulateur-patrouille.gif)

*Patrouille de démonstration, chaîne IA du dépôt branchée (accéléré) : départ, approche à travers la houle, immatriculation lue, reprise de la route.*

Projet d'école IMT Atlantique pour le Cerema (2026-2027), licence MIT comme le reste du dépôt. Questions : Reda El Mekkaoui, [reda.el-mekkaoui@imt-atlantique.net](mailto:reda.el-mekkaoui@imt-atlantique.net). Les modèles 3D et les données ont leurs propres licences : voir [CREDITS.md](CREDITS.md).

## Sommaire

1. [À quoi ça sert](#à-quoi-ça-sert)
2. [Installer](#installer)
3. [Lancer](#lancer)
4. [Commandes](#commandes)
5. [Scénarios](#scénarios)
6. [Paramètres d'URL](#paramètres-durl)
7. [Brancher une chaîne de vision](#brancher-une-chaîne-de-vision)
8. [Campagnes : des centaines d'épisodes en temps simulé](#campagnes--des-centaines-dépisodes-en-temps-simulé)
9. [Plan du code : où modifier quoi](#plan-du-code--où-modifier-quoi)
10. [Ce qui est simulé](#ce-qui-est-simulé)
11. [Limites connues](#limites-connues)
12. [Données géographiques](#données-géographiques)

## À quoi ça sert

- **Tester la chaîne de vision de bout en bout**, comme sur le drone : images de la caméra au ras de l'eau, décisions prises à bord, approche, lecture de la plaque, alerte vers la station sol.
- **Mettre la vision en difficulté** : houle qui cache les coques, contre-jour, brume, pluie, gouttes et buée sur l'objectif, navires qui passent sous l'horizon ou derrière une pointe.
- **Mesurer** : chaque image arrive avec sa vérité terrain (boîte de chaque navire visible, distance, relèvement) et l'AIS simulé. Le mode campagne rejoue des centaines d'épisodes tirés au hasard, en temps simulé, et compte détections, hallucinations et plaques lues.
- **Montrer** : la patrouille de démonstration lance tout en une commande.

Le simulateur ne remplace pas les essais en mer. Ce qui est simulé et ce qui ne l'est pas est détaillé plus bas.

## Installer

| Outil | Version | Pour quoi |
|---|---|---|
| Node.js et npm | Node 20.19 ou plus (ou 22.12 ou plus), exigence de Vite 8 ; essayé avec Node 25.2 et npm 11.6 | le simulateur |
| Navigateur | WebGL 2 : Chrome conseillé (celui des essais) ; Edge et Safari affichent aussi la scène ; Firefox n'a pas été essayé | le simulateur |
| Python | 3.10 ou plus ; essayé avec 3.11.9 | la chaîne IA, le lanceur, les scripts de données |

Le simulateur seul, depuis la racine du dépôt :

```bash
cd ia/simulateur
npm ci
```

`npm ci` installe exactement les versions de `package-lock.json` : three.js (la seule bibliothèque livrée dans la page) et Vite (le serveur de développement et la compilation).

La chaîne IA du dépôt, dans un environnement Python à la racine du dépôt (quelques Go avec PyTorch) :

```bash
python3 -m venv .venv
.venv/bin/pip install -r ia/chaine/requirements.txt -r ia/chaine/requirements-outils.txt -r ia/simulateur/bridge/requirements.txt
cd ia && ../.venv/bin/python -m chaine.outils.telecharger_modeles && cd ..    # une fois : réseau DINOv2 de l'expert type, environ 100 Mo
```

Sous Windows, remplacer `.venv/bin/` par `.venv\Scripts\`. Les poids du détecteur (`ia/detection/best4/best4_2.pt`) et ceux de l'OCR sont déjà dans le dépôt.

## Lancer

### En une commande : simulateur et chaîne IA

```bash
cd ia/simulateur
python3 lancer.py                       # patrouille de démonstration, avec la chaîne IA
python3 lancer.py --scenario large      # « En mer d'Iroise », avec la chaîne IA
python3 lancer.py --sans-ia             # le simulateur seul
```

`npm run lancer` fait la même chose que la première ligne (`npm run lancer -- --scenario large` pour passer une option). Le script compile le simulateur s'il a changé, le sert sur `127.0.0.1`, démarre la chaîne (`bridge/chaine_cerema.py`), attend qu'elle soit prête et ouvre la page. Ctrl+C, ou fermer le terminal, arrête tout. Il cherche le Python de la chaîne dans `--python`, puis la variable `PYTHON`, puis `.venv` à la racine du dépôt. Si la chaîne ne démarre pas (paquet ou modèle manquant), il l'écrit et ouvre le simulateur sans détection. `python3 lancer.py --help` liste les options (`--detecteur`, `--station`, `--sans-navigateur`, `--compiler`).

Dans la patrouille, le drone attend en vue extérieure. `C` montre la route et les deux chalutiers, `Entrée` lance la mission en vue embarquée. Recharger la page (ou « Relancer la simulation » dans le menu `I`) repart de zéro ; chaque patrouille a son journal dans `bridge/runs/patrouille/`.

![Patrouille : le drone attend le départ en vue extérieure](docs/patrouille-depart.jpg)

### Pour développer : serveur Vite et chaîne à part

```bash
cd ia/simulateur && npm run dev                                                  # 1. simulateur, http://127.0.0.1:5173
.venv/bin/python ia/simulateur/bridge/chaine_cerema.py                           # 2. chaîne IA, depuis la racine du dépôt
```

Puis ouvrir http://127.0.0.1:5173/?scenario=patrouille&bridge=1 (ou cliquer sur « Chaîne IA » dans les réglages). Le serveur de développement recharge la page à chaque modification du code. Après une modification de la chaîne, l'arrêter (Ctrl+C) et la relancer suffit : le simulateur se reconnecte tout seul toutes les 2,5 s. Le port 5173 est fixe : s'il est pris, un autre serveur tourne déjà.

Pour la patrouille de démonstration, la chaîne a été réglée avec `--double-lecture` (voir plus bas) : `.venv/bin/python ia/simulateur/bridge/chaine_cerema.py --double-lecture`.

Pour alimenter aussi la station sol : `cd station_sol && python3 serveur.py` (page sur http://localhost:8000), puis ajouter `--station http://localhost:8000` à la chaîne.

### Autres commandes

```bash
npm run build      # compile dans dist/ ; doit passer après chaque modification
npm run preview    # sert dist/ sur le port 5173
npm test           # tests JavaScript hors réseau (pont, affichage des pistes)
python3 -m unittest discover -s tests     # tests Python du pont (double lecture, rotation), depuis ia/simulateur
```

`demo/` contient l'ancien lanceur macOS de la démo du tuteur et sa vérification sans écran ([demo/README.md](demo/README.md)) ; `campagne/` le lancement des campagnes sur un cluster Slurm ([campagne/README.md](campagne/README.md)).

La version publiée sur GitHub Pages est la branche `gh-pages` : le contenu de `dist/` après `npm run build`. Les chemins sont relatifs (`base: './'` dans `vite.config.js`), la page marche donc aussi dans un sous-dossier. La branche contient aussi `media/sea-recon-drone-demo.mp4`, le film de démonstration lié depuis le README racine : le garder quand on publie une nouvelle version.

## Commandes

| Touche | Action |
|---|---|
| `Entrée` | patrouille : lancer la mission |
| `I` ou bouton ☰ | menu : vues, météo, réglages, trafic, carte, relancer la simulation |
| `C`, ou clic sur la mini-carte | carte plein écran (voir plus bas) ; `C` la referme |
| `1` `2` `3` `4` | caméra embarquée, poursuite (derrière le drone), vue libre, cinéma (suit un navire) |
| flèches, `Z` `S` (ou `W` `S`) | gaz avant et arrière ; prend la main au pilote automatique |
| flèches, `Q` `D` (ou `A` `D`) | cap à bâbord et à tribord (poussée différentielle) |
| `M`, ou « Prendre la main » | prendre la main, ou la rendre au pilote automatique (reprise de la route) |
| `Espace` | arrêt du drone, en pilotage manuel |
| glisser la souris | orienter la caméra (tourelle, orbite ou vue libre) ; molette : distance en poursuite et en cinéma |
| double-clic | recentrer la caméra embarquée vers l'avant |
| `R` | scènes `large`, `patrouille`, `dellec`, `iroise` : temps suivant (couchant, pluie, grain, clair), puis retour à celui du scénario |
| `B` | boîtes de vérité terrain, en orange |
| `H` | masquer l'interface (image de la caméra seule) |
| `P` | capture PNG de l'image |
| `F` | plein écran |
| `Échap` | fermer un panneau |

En vue libre : `Z` `Q` `S` `D` pour se déplacer, `E` et `X` pour monter et descendre, `Maj` pour aller dix fois plus vite.

Manette (Xbox, PlayStation, 8BitDo…) : stick gauche vertical pour les gaz, stick droit (ou gauche) horizontal pour le cap, gâchettes pour avancer et reculer, `A` ou croix pour prendre ou rendre la main, `B` ou rond pour stopper, `Y` ou triangle pour changer de vue. Toucher un stick prend la main.

Le menu `I` ouvre aussi :

- **Météo** : huit préréglages (Clair, Pluie, Grain, Nuageux, Couvert, Brume, Coup de vent, Couchant) et les curseurs heure, mois, vent, direction du vent, houle, nuages, brume, pluie, buée sur l'objectif, marée ;
- **Réglages** : densité du trafic, champ de vision, exposition, stabilisation de la caméra, grain et défauts d'optique, gouttes sur l'objectif, démo autonome (détection simulée à partir de la vérité terrain, sans chaîne IA), boîtes de vérité terrain, connexion à la chaîne IA ;
- **Trafic** : la liste AIS des navires ; « Observer » les suit en vue cinéma, « Approcher » y envoie le drone ;
- le panneau **Chaîne IA**, en haut à gauche, qui suit le navire de la chaîne en six étapes : détecté, confirmé, type, approche, lecture, alerte envoyée.

### Les cadres de la chaîne

![Scène « En mer d'Iroise » : la chaîne IA suit un chalutier au couchant et lit son immatriculation](docs/au-large-plaque-lue.jpg)

Les cadres à quatre angles sont les pistes renvoyées par la chaîne, jamais la vérité terrain. Le pourcentage est la confiance du détecteur ; un point d'interrogation signale plusieurs hypothèses de type ; l'immatriculation et le vert apparaissent quand la chaîne l'a lue. Une détection faible peut prolonger une piste sûre pendant 900 ms (« Suivi incertain ») ; sans nouvelle observation, le cadre passe en pointillés (« Dernière position ») et disparaît au bout de 480 ms. La distance « m sim. » est celle du navire simulé qui correspond à la piste ; elle est omise sans correspondance.

### La carte

![Carte de la patrouille : route du drone en boucle et deux chalutiers](docs/patrouille-carte.jpg)

`C` ouvre la carte sur l'orthophoto de l'IGN, avec les noms de lieux (communes, lieux-dits, pointes, plages, ports, phares, forts, plans d'eau) qui apparaissent selon le zoom. La simulation continue pendant ce temps.

- **Chercher un lieu** : le champ en haut à droite centre la carte ; « Y aller » y téléporte le drone (au point d'eau le plus proche).
- **Déplacer le drone** : clic sur l'eau ; garder le clic et glisser choisit son cap.
- **Ajouter un navire** : choisir le type (chalutier, voilier, vedette, remorqueur, passagers, porte-conteneurs, vraquier, frégate) et la vitesse, puis cliquer sur l'eau ; glisser pour le cap. Un navire posé en eau trop peu profonde est déplacé vers l'eau libre.
- **Fiche d'un navire** (clic dessus) : vitesse et cap, « Tracer une route » (clics successifs, `Entrée` ou double-clic pour finir, « Boucle » pour la répéter), « Approcher avec le drone », « Supprimer » (ou `Suppr`). Glisser un navire le déplace.
- **Tracer la route du drone** : un clic par point de passage, `Entrée` ou double-clic pour la lancer. Le drone la suit en boucle, comme une mission ArduPilot. Quand la chaîne décide une approche, elle prend la main ; à la fin de l'approche, le drone reprend sa route.
- Clic droit : raccourcis (téléporter ici, poser un navire ici, centrer ici).

Les navires posés gardent leur cap ou suivent leur route et s'arrêtent avant la côte ; ils figurent dans l'AIS envoyé à la chaîne comme les autres.

## Scénarios

Un scénario est un fichier JSON de `public/scenarios/`, chargé par `?scenario=nom` : météo, heure, position et route du drone, navires. Le même fichier sert pour une démonstration et pour une campagne (`?campagne=1&scenario=nom`), qui le rejoue alors à l'identique.

| Scénario | Ce qu'il montre |
|---|---|
| `large` | « En mer d'Iroise » : au couchant, le drone et le chalutier BR 521347 naviguent côte à côte à 5 nœuds en mer d'Iroise, à l'ouest du Goulet ; la caméra regarde sur tribord (double-clic pour regarder devant) |
| `patrouille` | scène par défaut (page sans paramètre, version en ligne comprise). Patrouille de démonstration : coup de vent (houle 2,2 m), route carrée en boucle, deux chalutiers (BR 521347 et GV 384112). L'écran montre 128° en largeur, la chaîne voit le champ de la vraie caméra (70°). Attend `Entrée` |
| `demo-tuteur` | le drone patrouille devant Le Dellec par mer calme, vire vers l'ouest et découvre un petit chalutier à 150 m ; la chaîne l'approche, lit sa plaque et repart |
| `iroise` | « Le retour du chalutier » : un chalutier suit une route dans le Goulet au couchant ; à regarder en vue cinéma (`?view=travelling`, ou touche `4`) |
| `dellec` | plage du Dellec : neuf navires au mouillage dans l'anse, sur la tuile de relief à 50 cm |

Les scénarios et les immatriculations sont fictifs.

![Patrouille : la chaîne a lu BR 521347 et le drone reprend sa route](docs/patrouille-plaque-lue.jpg)

### Écrire un scénario

```json
{
  "title": "Mon essai",
  "description": "Affichée au chargement",
  "weather": "Brume", "hour": 9.5, "month": 11,
  "wind": 6, "windDir": 250, "swell": 0.8, "clouds": 0.7, "haze": 0.9, "rain": 0, "fog": 0.2, "tide": 1.5,
  "fov": 50, "ev": 0, "ai_hfov": 70,
  "auto_traffic": false,
  "drone": { "lat": 48.3477, "lon": -4.5694, "heading_deg": 190, "patrol_kn": 3,
             "route": [[48.3479, -4.5694], [48.3461, -4.5775]], "loop": true },
  "ships": [
    { "kind": "trawler", "model": "trawler-breton.glb", "name": "BR 521347",
      "lat": 48.3443, "lon": -4.5788, "heading_deg": 90, "speed_kn": 4,
      "route": [[48.3443, -4.5788], [48.3443, -4.5650]], "loop": true }
  ]
}
```

| Champ | Sens |
|---|---|
| `weather` | un des huit préréglages ; les champs qui suivent le précisent |
| `hour`, `month` | heure locale (décimale) et mois : position du soleil à Brest |
| `wind`, `windDir` | vent en m/s, direction d'où il vient en degrés |
| `swell` | houle d'ouest, hauteur en m ; la mer du vent s'y ajoute |
| `clouds`, `haze`, `rain`, `fog` | couverture nuageuse, brume, pluie, buée sur l'objectif, de 0 à 1 |
| `tide` | marée en m par rapport au niveau moyen |
| `fov` | champ de vision vertical de l'écran, en degrés |
| `ev` | correction d'exposition, en IL |
| `ai_hfov` | champ horizontal de l'image envoyée à la chaîne, en degrés (voir « Champ de la caméra IA ») ; absent : la chaîne voit l'écran |
| `auto_traffic` | `false` : pas de trafic automatique, seulement les navires du fichier |
| `drone` | position (`lat`, `lon`), cap, `speed_kn` (vitesse de départ), `patrol_kn` (vitesse sur la route, 5 nœuds au plus), `route` et `loop` |
| `ships[]` | `kind` (`trawler`, `sailboat`, `motorboat`, `tug`, `ferry`, `container`, `bulk`, `frigate`), position en `lat`/`lon` (ou `x`/`z` en mètres locaux), `heading_deg`, `speed_kn`, `route`, `loop` ; `model` fixe le modèle 3D (fichier de `public/models/`, ou `"procedural"`), `name` l'immatriculation ou le nom peint |

Pour placer un drone et des navires, le plus simple est de les poser sur la carte (`C`), puis de lire leurs positions dans la console : `__sim.toLatLon(__sim.usv.pos.x, __sim.usv.pos.y)`, ou `__sim.traffic.vessels`.

## Paramètres d'URL

Ils s'ajoutent à l'adresse de la page, par exemple http://127.0.0.1:5173/?scenario=demo-tuteur&bridge=1&gt=1.

| Paramètre | Effet |
|---|---|
| `scenario=nom` | charge `public/scenarios/nom.json` |
| `bridge=1` | se connecte à la chaîne IA (`ws://127.0.0.1:8765` par défaut) |
| `ws=ws://hôte:port` | autre adresse pour la chaîne |
| `cam=2048x1152` | taille de l'image envoyée à la chaîne (2028×1520 par défaut, le mode de l'IMX500 dans `ia/suivi/camera_pi.py`) ; `cam=ecran` : format de la fenêtre, environ 1,2 Mpx |
| `ia_fov=70` | champ horizontal de l'image envoyée à la chaîne, en degrés ; `ia_fov=0` : la chaîne voit l'écran |
| `ia_fps=5` | au plus 5 images par seconde vers la chaîne, comme le Raspberry Pi (par défaut, sans limite) |
| `view=onboard`, `chase`, `free`, `travelling` | vue au chargement |
| `weather=Couchant` | préréglage météo |
| `hour=20.5&month=6` | heure et mois |
| `fov=60` | champ de vision vertical, en degrés |
| `pan=40` | orientation de la tourelle, en degrés vers tribord |
| `x=…&z=…`, `hdg=90`, `speed=3` | position de départ du drone (mètres locaux), cap, vitesse en m/s |
| `ships=0` | pas de trafic automatique |
| `models=0` | navires procéduraux seulement, sans les modèles 3D |
| `drops=0` | pas de gouttes sur l'objectif |
| `demo=1` | démo autonome sans chaîne : détection simulée et approche |
| `gt=1` | boîtes de vérité terrain affichées |
| `ui=0` | interface masquée |
| `map=1` | ouvre la carte au chargement |
| `dpr=1` | résolution fixe (sinon elle baisse toute seule pour rester fluide) |
| `campagne=1`, `graine`, `episodes`, `duree`, `img_s`, `chevauchement=0` | mode campagne (voir plus bas) |

Sans aucun paramètre, la page ouvre la patrouille de démonstration : `?scenario=patrouille&view=chase`.

## Brancher une chaîne de vision

Le simulateur est un **client WebSocket** : il se connecte à `ws://127.0.0.1:8765` (ou à l'adresse de `?ws=`) quand on ouvre la page avec `?bridge=1` ou qu'on clique sur « Chaîne IA ». Il n'envoie que l'image de la caméra embarquée (vue `1`) ; en vue poursuite, libre ou cinéma, et avant le départ d'une patrouille, l'envoi est suspendu. La même connexion porte les images dans un sens et les commandes dans l'autre. Le code côté navigateur est dans `src/bridge/Bridge.js` ; le contenu des messages est fabriqué par `frameMeta()` et lu par `onCommand()` dans `src/main.js`.

### Deux exemples à partir desquels écrire la sienne

- `bridge/pipeline_example.py` : une chaîne minimale et complète, sans dépendance lourde. Détection par la vérité terrain bruitée (ou un vrai réseau avec `--yolo yolov8n.pt`, il faut alors `ultralytics`), confirmation sur 3 images, alerte, approche au relèvement, maintien à distance :

  ```bash
  cd ia/simulateur
  python3 -m venv bridge/.venv
  bridge/.venv/bin/pip install -r bridge/requirements.txt
  bridge/.venv/bin/python bridge/pipeline_example.py
  ```

- `bridge/chaine_cerema.py` : la chaîne du dépôt (`ia/suivi` et `ia/chaine`) telle qu'elle tournera sur le Pi, branchée sur les images du simulateur.

### Simulateur vers chaîne : une image par message binaire

```
[uint32 little-endian : taille du JSON][JSON UTF-8][image JPEG]
```

Il n'y a pas de cadence imposée : une image part dès que la précédente est partie, la chaîne en reçoit autant qu'elle peut en traiter et doit ne garder que la plus récente pour ne jamais prendre de retard (`?ia_fps=` impose un maximum). Le JSON :

| Champ | Contenu |
|---|---|
| `type`, `t` | `"frame"`, temps simulé en s |
| `width`, `height` | taille de l'image en pixels |
| `intrinsics` | `fx`, `fy`, `cx`, `cy` en pixels ; `radial_k`, la distorsion en barillet appliquée à l'image |
| `camera` | `position` et `quaternion` (repère three.js : x vers l'est, y vers le haut, z vers le sud), `fov_deg` (vertical), `view` |
| `own` | le drone : `lat`, `lon`, `x`, `z`, `heading_deg`, `sog_mps`, `mode` du pilote (`mission`, `external`, `manual`, `heading`, `approach`…) |
| `ground_truth` | une entrée par navire visible : `id`, `mmsi`, `cls` (type : `fishing`, `cargo`, `sailboat`…), `label`, `name`, `bbox` `[x0, y0, x1, y1]` en pixels de l'image envoyée (distorsion comprise), `distance` en m, `bearing` en degrés, `length`, `lat`, `lon`, `cog_deg`, `sog_mps`, `truncated` (coupé par le bord), `hullDown` (coque en partie sous l'horizon). Un navire caché par le relief n'est pas listé |
| `ais` | tous les navires simulés : `id`, `mmsi`, `name`, `type`, `lat`, `lon`, `cog_deg`, `sog_mps`, `length_m` |
| `env` | `sun_elevation_deg`, `wind_mps`, `wind_from_deg`, `hs_m` (hauteur significative), `clouds`, `haze`, `rain`, `lens_fog` |

La vérité terrain et l'AIS servent à mesurer ou à simuler un capteur ; une chaîne qui veut se comporter comme sur le drone ne doit pas s'en servir pour détecter.

### Chaîne vers simulateur : messages texte JSON

| Message | Effet |
|---|---|
| `{"type":"detections","boxes":[{"bbox":[x0,y0,x1,y1],"label":"bateau","score":0.8}]}` | cadres affichés sur l'image ; **à envoyer une fois par image traitée**, même vide (voir plus bas) |
| `{"type":"heading","heading_deg":250,"speed_mps":3}` | pilote : cap et vitesse |
| `{"type":"cmd","throttle":0.6,"rudder":-0.2}` | commande directe (gaz de -0,4 à 1, barre de -1 à 1) |
| `{"type":"goto","lat":48.34,"lon":-4.58,"speed_mps":2}` | rallier un point |
| `{"type":"approach","target_id":12,"standoff_m":60}` | approche d'un navire (`id` de l'AIS ou `mmsi`), arrêt à `standoff_m` |
| `{"type":"route","points":[{"lat":48.346,"lon":-4.577}],"loop":true,"speed_mps":1.5}` | nouvelle route du drone |
| `{"type":"mission"}` | reprise de la route (fin d'approche) |
| `{"type":"stop"}` | arrêt, cap tenu |
| `{"type":"alert","text":"Navire détecté","detail":"…"}` | bandeau d'alerte |
| `{"type":"alert","complete":true,"immatriculation":"BR 521347","types":["peche"],"id_piste":5,"confiance_immatriculation":0.92}` | alerte complète : immatriculation affichée et ajoutée au journal de la patrouille (carte « Navire identifié » dans les autres scènes) ; `complete:false` pour une alerte partielle |

Champs facultatifs d'une boîte de `detections`, lus par l'affichage des pistes et le panneau « Chaîne IA » : `id_piste`, `etat` (`nouvelle`, `confirmee`, `en_approche`, `alertee`, `perdue`, `ecartee`), `images_sures`, `images_confirmation`, `types`, `confiance_type`, `immatriculation`, `lecture` (lecture pas encore validée), `essais_ocr`, `cible`, et pour la cible `distance_m`, `distance_arret_m`. Le message peut porter `camera_yaw_rad`, le cap de la caméra pour l'image traitée, qui recale les cadres pendant un virage.

Les commandes de pilotage sont ignorées tant que l'opérateur a la main (`M`, flèches, manette) : il passe toujours avant la chaîne.

### Champ de la caméra IA

La caméra du drone (IMX500) couvre environ 70° en largeur. Quand l'écran montre plus large (128° dans la patrouille, pour le spectacle), `ai_hfov` dans le scénario ou `?ia_fov=70` dans l'adresse donne à la chaîne une image à part, au champ de la vraie caméra : même pose, même objectif, même exposition, navires aussi gros en pixels que sur le drone. Elle est dessinée juste avant la vue affichée et n'apparaît jamais à l'écran ; `intrinsics`, `camera.fov_deg` et `ground_truth` la décrivent, et les cadres renvoyés sont ramenés dans la vue affichée. Elle n'est dessinée que si la chaîne la traitera : au plus deux images envoyées sans réponse `detections` (une seconde au plus si une réponse se perd). C'est pourquoi une chaîne branchée sur un scénario qui utilise `ai_hfov` doit répondre `detections` à chaque image.

### La chaîne du dépôt : `bridge/chaine_cerema.py`

Elle reçoit les images comme le Pi les recevrait de la caméra : détection et suivi de `ia/suivi` (détecteur `best4_2` par défaut, détection sûre à 55 %, experts lancés après 5 détections sûres d'affilée), décision et experts de `ia/chaine` (qualité, type par DINOv2, OCR de la plaque, approche, garde-fous). Pendant une approche, elle reçoit la distance réelle au navire, mesurée dans le simulateur comme le ferait un AIS ou un télémètre.

| Option | Effet |
|---|---|
| `--detecteur yolo11n` | le modèle COCO qui tourne aujourd'hui sur l'IMX500 ; `best4` ; ou un fichier `.pt` |
| `--double-lecture` | réexamine en 1024 px les détections faibles qui tombent sur une piste vue dans les 450 dernières ms ; compense la rotation de la caméra avant l'association. Réglage de la patrouille |
| `--station http://localhost:8000` | envoie aussi les messages à la station sol, avec des champs facultatifs en plus : position du drone et navire approché dans les états, photo du navire (JPEG) et sa position dans les alertes. Le journal local les garde sans photo |
| `--depot CHEMIN` | prend `ia/suivi` et `ia/chaine` dans une autre copie du dépôt (un worktree d'une autre branche) |
| `--appareil cpu` | détecteur sur le processeur (par défaut la carte graphique NVIDIA ou Apple, avec les mêmes boîtes) |
| `--port`, `--host` | adresse du serveur WebSocket (8765 et 127.0.0.1 par défaut) |
| `--journal-par-patrouille` | un dossier de journaux par patrouille (page rechargée) dans `bridge/runs/patrouille/` |
| `--campagne DOSSIER` | mode campagne |

Au-delà de 1,2 m de houle, la chaîne passe en réglages « mer forte » (constantes `MER_FORTE` et `MER_FORTE_SUIVI` en tête du fichier) : la caméra, à 45 cm de l'eau, perd alors le navire derrière les vagues une image sur deux et parfois plusieurs secondes de suite. Les pistes sont gardées plus longtemps, la plaque est essayée plus souvent, les détections faibles qui ne ressemblent pas à la piste sont écartées, les nouvelles pistes sont retenues pendant un pivot du drone, et une piste qui apparaît à la place de la cible d'une approche est prise pour la cible. Avec ces réglages, la patrouille a donné 5 patrouilles sur 5 avec les deux plaques lues et aucune alerte partielle (16/12/2026, Chrome sans fenêtre, Mac à puce Apple).

Les journaux (décisions, messages du contrat 3) vont dans `bridge/runs/`, ignoré par git ; `bridge/runs/apercu.jpg` montre la dernière image vue avec les boîtes de la chaîne. Une seule connexion est traitée à la fois : quand la page se recharge, la plus récente remplace l'ancienne.

## Campagnes : des centaines d'épisodes en temps simulé

Pour mesurer la chaîne sur beaucoup d'heures de patrouille. Depuis la racine du dépôt :

```bash
.venv/bin/python ia/simulateur/bridge/chaine_cerema.py --campagne resultats/essai         # 1. la chaîne
# 2. le simulateur : http://127.0.0.1:5173/?campagne=1&graine=1000&episodes=20&duree=180&img_s=5&ui=0&dpr=1
.venv/bin/python ia/simulateur/bridge/bilan.py resultats/* --sortie bilan                  # 3. le bilan
```

- Chaque épisode est tiré de sa graine (la même graine redonne le même épisode) : météo parmi les huit préréglages, heure, vent, houle, 0 à 3 navires (un épisode sur cinq sans navire, pour compter les hallucinations), types et vitesses, position du drone sur l'une des 5 routes de patrouille vérifiées sur le relief. `scenario=nom` rejoue un scénario fixe à la place.
- Temps simulé : physique par pas de 1/30 s, une image toutes les 1/`img_s` s (5 par défaut, comme le Pi), et le simulateur attend la réponse de la chaîne (message `{"type":"pas"}`) avant d'avancer. Le résultat ne dépend pas de la machine, seule la durée en dépend.
- Chevauchement : le simulateur dessine l'image suivante pendant que la chaîne traite la précédente ; ses commandes s'appliquent avec une image de retard (0,2 s), comme sur un vrai drone. `chevauchement=0` revient à une image à la fois.
- Messages en plus : `{"type":"episode_debut","numero":…,"graine":…,"scenario":…}`, `{"type":"episode_fin"}`, `{"type":"campagne_fin"}`.
- La chaîne compare chaque image à la vérité terrain et écrit une ligne par épisode dans `episodes.jsonl` (navires vus, détectés, alertés, plaques lues justes ou fausses, hallucinations, approches, délais et distances de détection) ; elle s'arrête seule après le dernier épisode (`CAMPAGNE FINIE`). `bilan.py` rassemble plusieurs campagnes : `bilan.md`, `episodes.csv` et des graphes.
- Le navigateur ralentit beaucoup une page cachée : lancer la campagne dans Chrome sans fenêtre, avec un profil à part (exemple pour macOS) :

  ```bash
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --user-data-dir=/tmp/chrome-campagne \
    --window-size=2028,1520 --force-device-scale-factor=1 --disable-background-timer-throttling \
    --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-first-run \
    "http://127.0.0.1:5173/?campagne=1&graine=1000&episodes=20&duree=180&img_s=5&ui=0&dpr=1"
  ```

  L'état de la campagne est lisible dans la page (`window.campagne`). Sur un cluster Slurm, `campagne/lancer.py` fait tout cela.
- Débit mesuré sur un Mac à puce Apple : 4,5 heures simulées par heure (Chrome sans fenêtre, détecteur sur la carte graphique, chevauchement), contre 0,28 dans un onglet caché.

## Plan du code : où modifier quoi

```
ia/simulateur/
├── index.html, vite.config.js, package.json   page, compilation (base './'), dépendances et scripts npm
├── lancer.py                                   lanceur : compilation, serveur local, chaîne IA, navigateur
├── src/                                        le simulateur (JavaScript, three.js, shaders GLSL)
├── public/                                     servi tel quel : data/ (relief, photos, lieux), models/ (navires 3D), scenarios/
├── bridge/                                     côté Python : chaînes branchées sur le simulateur, campagnes, bilans
├── tests/                                      tests hors réseau (node --test, unittest)
├── tools/                                      scripts qui régénèrent public/data/ depuis l'IGN et EMODnet
├── campagne/                                   campagnes sur un cluster Slurm
├── demo/                                       ancien lanceur macOS de la démo du tuteur, vérification sans écran
└── docs/                                       images de ce README
```

| Fichier | Rôle | Y aller pour… |
|---|---|---|
| `src/main.js` | l'application : réglages et préréglages météo, chargement des scénarios, clavier, caméras, boucle (`frame` → `avancerMer`, `simuler`, `dessiner`), image de la caméra IA, messages du pont (`frameMeta`, `onCommand`) | un paramètre d'URL, un préréglage météo, une touche, un champ du protocole, l'ordre de dessin |
| `src/bridge/Bridge.js`, `jpeg.worker.js` | client WebSocket, paquet binaire, cadence, compression JPEG sur un fil à part | le transport des images |
| `src/ocean/` | `spectrum.js` (spectre JONSWAP et houle), `OceanFFT.js` (FFT sur le GPU, 3 cascades), `OceanSurface.js` (maillage et paramètres), `Mer.js` (shader : reflets, écume, pluie), `Reflets.js` (caméra miroir), `OceanSampler.js` (hauteur de la mer relue sur le CPU pour faire flotter les coques) | l'aspect ou la physique de la mer |
| `src/sky/` | `SkySystem.js` (atmosphère, nuages, brume), `atmosphereGLSL.js`, `cloudsGLSL.js`, `sun.js` (position du soleil à Brest) | le ciel, la lumière, la brume |
| `src/terrain/` | `Terrain.js` (relief, orthophotos, tuile du Dellec, `heightAt`), `Rivage.js` (bord de mer de la tuile du Dellec) | la côte |
| `src/ships/` | `ShipFactory.js` (modèles 3D, navires procéduraux, immatriculations), `hull.js` (coques procédurales), `shipMaterial.js` (peinture usée, coque mouillée), `Vessel.js` (tenue à la mer, route), `Traffic.js` (trafic automatique, chenaux, navires posés) | un type de navire, le trafic, les noms peints |
| `src/usv/USV.js` | le drone : géométrie, caméra sur son mât, manœuvre, pilote (cap, route, approche, reprise) | le drone ou son pilote automatique |
| `src/fx/` | `Wake.js` (sillages), `Averse.js` (pluie), `Embruns.js` (embruns d'étrave), `LensDrops.js` et `Dome.js` (gouttes et buée sur le dôme) | les effets d'eau |
| `src/post/CameraFX.js` | le capteur : exposition automatique, halo, distorsion, aberration chromatique, vignettage, réponse AgX, bruit, gouttes, buée | les défauts de la caméra |
| `src/sim/` | `GroundTruth.js` (boîtes vraies, visibilité derrière le relief et sous l'horizon), `Campagne.js` (mode campagne), `Travelling.js` (vue cinéma) | la vérité terrain, les campagnes |
| `src/ui/` | `HUD.js` (interface, réglages, alertes), `Passerelle.js` (bandeau, menu `I`, liste AIS), `Patrouille.js` (départ et suivi de la patrouille), `Pistes.js` (cadres de la chaîne), `ChainPanel.js` (panneau « Chaîne IA »), `MapView.js` (carte et mini-carte), `style.css` et `Navigation.css` | l'interface |
| `public/scenarios/*.json` | les scénarios | un nouveau scénario |
| `public/models/models.json` | échelle, axes et ligne de flottaison de chaque modèle 3D | ajouter un modèle (CC BY ou CC0, à créditer dans `public/models/ATTRIBUTION.md` et `CREDITS.md`) |
| `bridge/chaine_cerema.py` | la chaîne du dépôt sur le simulateur, réglages « mer forte » | les réglages de la chaîne en simulation |
| `bridge/pipeline_example.py` | chaîne d'exemple minimale | écrire sa propre chaîne |
| `bridge/campagne.py`, `bilan.py` | mesures par épisode, bilan de plusieurs campagnes | une nouvelle mesure |
| `tools/*.py` | `fetch.py`, `build.py`, `places.py`, `labels.py`, `preview.py`, `dellec.py` | régénérer les données (ne pas modifier `public/data/` à la main) |

Règles qui évitent les régressions :

- Après chaque modification visible : ouvrir la page, vérifier que la console est vide, regarder une capture, puis `npm run build` et `npm test`.
- Rester au-dessus d'environ 42 images/s sur un portable récent, sans allocation dans la boucle de rendu.
- Un changement de protocole se fait des deux côtés en même temps : `src/bridge/Bridge.js`, `frameMeta` et `onCommand` dans `src/main.js`, les scripts de `bridge/`, ce README.
- Les chemins des ressources restent relatifs (`data/`, `models/`, `scenarios/`), pour que la version compilée marche dans un sous-dossier.
- Après un changement du rendu (mer, ciel, caméra), les images reçues par la chaîne changent : refaire les mesures de détection avant de comparer deux campagnes.
- Code, commentaires et textes de l'interface sont en français.

## Ce qui est simulé

![Au couchant, la chaîne lit l'immatriculation du chalutier ; puis pluie, grain avec gouttes sur l'objectif, et le drone vu de l'arrière](../../docs/media/simulateur-couchant-grain.gif)

- **Mer** : océan spectral de Tessendorf, 3 cascades de FFT 256² calculées sur le GPU (mer du vent JONSWAP selon le vent et le fetch, plus une houle d'ouest), vagues déferlantes repérées par le jacobien, écume persistante, sillages, déferlement selon la profondeur réelle. Fresnel exact, reflet du ciel, des coques et du relief par caméra miroir, impacts de pluie. Les coques flottent sur la même surface que celle qui est dessinée.
- **Ciel** : atmosphère physique de Hillaire (diffusion de Rayleigh et de Mie, ozone, diffusion multiple), cumulus volumétriques avec ombres portées sur la mer et la côte, cirrus, brume, perspective aérienne. Soleil à sa vraie position pour Brest, à la date et à l'heure choisies.
- **Côte** : relief LiDAR HD de l'IGN à 4 m du Goulet jusqu'à Brest et à 15 m au-delà, orthophotos à 2,5 m et 8 m, tuile à 50 cm et 20 cm autour du Dellec, bathymétrie EMODnet, courbure de la Terre (les navires lointains passent sous l'horizon).
- **Navires** : 9 modèles 3D sous licence CC BY 4.0 (chalutier côtier, chalutier hauturier, voilier, semi-rigide, vedette, cargo, porte-conteneurs, remorqueur, navette à passagers) et des navires procéduraux (dont la frégate) ; noms et immatriculations peints sur la coque, lisibles par l'OCR ; feux de navigation au crépuscule. Chaque coque suit la houle (pilonnement, tangage, roulis amortis selon sa taille). Les navires de commerce et la Marine suivent les chenaux réels ; les autres évitent la côte.
- **Drone** : micro catamaran de 0,92 m, deux propulseurs en différentiel, 5 nœuds au plus (2,6 m/s). Il épouse chaque vague. La caméra est sur un petit mât, à environ 45 cm de l'eau : les crêtes masquent l'horizon par moments, comme en vrai.
- **Caméra** : non stabilisée par défaut, exposition automatique, halo, distorsion en barillet, aberration chromatique, vignettage, réponse film AgX, bruit de capteur ; gouttes sur le dôme quand une vague touche l'avant, film d'eau quand elle le recouvre ; buée réglable.
- **Pluie** : gouttes en traînées poussées par le vent, impacts sur la mer, visibilité réduite, côte mouillée, gouttes qui coulent sur le dôme.

  ![Grain : gouttes sur le dôme de la caméra, la chaîne suit encore le chalutier](docs/au-large-grain.jpg)

- **Trafic et AIS** : navires simulés, avec MMSI, nom, type, cap et vitesse, envoyés à chaque image.
- **Performances** : sur un MacBook Air M4, environ 12 ms de calcul par image en 1075×1053 et 12 à 13 ms en 2,2 Mpx ; pendant la patrouille, 60 images/s affichées, environ 25 images/s envoyées à la chaîne, qui en traite environ 15 avec `--double-lecture` (Chrome sans fenêtre, 17/12/2026). La résolution baisse toute seule sur une machine plus faible (sauf chaîne branchée ou `?dpr=`).

## Limites connues

- **Pas de nuit éclairée** : les feux des navires s'allument au crépuscule, mais la côte reste noire. Pas de vagues de sillage de Kelvin (seulement l'écume et la traînée lisse) ; les crêtes d'étrave et les embruns sont des effets visuels, sans effet sur les forces.
- **Le drone** a un modèle de manœuvre simple (cavalement et lacet du premier ordre), et ses dimensions sont une hypothèse (moins d'un mètre) : à ajuster quand la coque sera figée.
- **La caméra tangue** de 4 à 5° en écart type même par mer calme : d'une image à l'autre, un navire lointain monte ou descend de plus que sa hauteur. Par coup de vent, la houle le cache souvent plusieurs secondes ; la chaîne a des réglages « mer forte » pour cela.
- **Réglages de la chaîne** : ils ont été mis au point sur la patrouille (coup de vent). Sur `demo-tuteur` (mer calme), un essai du 17/12/2026 a donné l'alerte complète BR 521347 à 35 s, mais aussi trois alertes partielles (« piste perdue », « s'éloigne ») : à mesurer et à régler avant de s'en servir comme référence.
- **Géographie** : profondeurs des bassins portuaires trop faibles (cellules EMODnet de 115 m), Roche Mengant absente du relief, chenaux illustratifs (pas validés sur carte SHOM), bâtiments des sites militaires absents (masqués par l'IGN). Ne pas utiliser pour naviguer.
- **Modèles** : pas de frégate libre et propre (elle reste procédurale) ; la navette est un ferry de Hong Kong, le voilier a un mât un peu court.
- **Trafic et AIS** sont simulés. Un flux AIS réel (par exemple aisstream.io, avec une clé) pourrait placer les vrais navires du moment.
- **Une page cachée** (onglet en arrière-plan, fenêtre réduite, écran en veille) est ralentie environ dix fois par le navigateur : garder la page au premier plan, ou utiliser Chrome sans fenêtre pour les mesures.

## Données géographiques

Les fichiers de `public/data/` (relief, orthophotos, noms de lieux, tuile du Dellec, environ 47 Mo) et `public/models/` (49 Mo) sont versionnés pour que le simulateur se lance sans téléchargement. Ils sont produits par les scripts de `tools/` (Python avec numpy, scipy, pillow et requests ; environ 860 Mo de téléchargements mis en cache dans `tools/cache/`, ignoré par git) :

```bash
python3 tools/fetch.py && python3 tools/build.py && python3 tools/places.py && python3 tools/labels.py && python3 tools/preview.py
python3 tools/dellec.py --telecharger && python3 tools/dellec.py      # tuile locale du Dellec (50 cm)
```

Sources et licences : [CREDITS.md](CREDITS.md).
