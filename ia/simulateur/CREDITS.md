# Crédits et licences du simulateur Iroise

Le code du simulateur est sous licence MIT, comme le reste du dépôt ([LICENSE](../../LICENSE)). Les éléments ci-dessous viennent d'ailleurs et gardent leur propre licence. Toute réutilisation doit garder ces mentions.

Aucun son n'est utilisé. Aucune police n'est livrée : l'interface utilise les polices du système (`-apple-system`, Helvetica Neue, Arial, `ui-monospace`, Menlo).

## Bibliothèques

### Livrées dans la page

| Bibliothèque | Version | Licence | Lien |
|---|---|---|---|
| three.js (avec ses modules `three/addons` : chargeur glTF, `FullScreenQuad`…) | 0.187.0 | MIT | https://github.com/mrdoob/three.js |

C'est la seule dépendance qui part dans `dist/`.

### Outils de développement (non livrés)

| Outil | Version | Licence | Lien |
|---|---|---|---|
| Vite | 8.3.8 | MIT | https://github.com/vitejs/vite |

Ses dépendances (rolldown, lightningcss, postcss…) sont sous licences MIT, ISC, BSD-3-Clause, Apache-2.0, MPL-2.0 (lightningcss) et 0BSD ; la liste exacte et les versions sont dans `package-lock.json`.

### Python (installés par pip, non versionnés)

| Paquet | Licence | Utilisé par |
|---|---|---|
| websockets | BSD-3-Clause | `bridge/` : serveur WebSocket de la chaîne |
| NumPy | BSD-3-Clause (et licences des composants inclus) | `bridge/`, `tools/` |
| Pillow | MIT-CMU | `bridge/`, `tools/` |
| SciPy | BSD-3-Clause | `tools/` |
| Requests | Apache-2.0 | `tools/places.py` |
| Ultralytics (YOLO, tire PyTorch) | **AGPL-3.0** | la chaîne du dépôt (`ia/suivi`), et `pipeline_example.py --yolo` |
| ONNX Runtime | MIT | la chaîne du dépôt (`ia/chaine`) |
| OpenCV | Apache-2.0 | la chaîne du dépôt |

Ultralytics et les poids YOLO11 (dont les détecteurs `best4` affinés à partir d'eux) sont sous AGPL-3.0 : une chaîne qui les distribue ou les sert sur un réseau doit respecter cette licence. Le simulateur lui-même ne dépend pas d'Ultralytics.

## Modèles 3D de navires

Neuf modèles publiés sur Sketchfab par leurs auteurs sous licence [Creative Commons Attribution 4.0 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/), téléchargés depuis le miroir public [Objaverse 1.0](https://huggingface.co/datasets/allenai/objaverse), puis modifiés (conversion des matériaux, textures en JPEG, optimisation glTF-Transform, simplification pour `trawler-stern.glb`). Les auteurs ne cautionnent pas ce projet. Détail des modifications : [`public/models/ATTRIBUTION.md`](public/models/ATTRIBUTION.md) ; échelle et ligne de flottaison : `public/models/models.json`.

| Fichier | Titre original | Auteur | Source |
|---|---|---|---|
| `trawler-breton.glb` | « Fishing boat » | Aurélien Duval | https://sketchfab.com/3d-models/fishing-boat-2f894eb760ca49eca14c38c2d49058a1 |
| `trawler-stern.glb` | « Trawler » | Carlos.Maciel | https://sketchfab.com/3d-models/trawler-510e4b530c7d4e17842235d2fe018a49 |
| `sailboat-sloop.glb` | « Sailboat 1 » | masterjack20 | https://sketchfab.com/3d-models/sailboat-1-048ca9ab42b0453ab344a0691fbd5058 |
| `motorboat-rescue-rib.glb` | « Fast Rescue Craft Mako 655 » | Pixel | https://sketchfab.com/3d-models/fast-rescue-craft-mako-655-8ea6bfc85e5d43b881dec5d224583f19 |
| `motorboat-cruiser.glb` | « Small Yacht » | Miguelangelo Rosario | https://sketchfab.com/3d-models/small-yacht-09a9fc4a0061464fba1bc3ba76848869 |
| `cargo-general.glb` | « Cargo ship » | hungry_drifter | https://sketchfab.com/3d-models/cargo-ship-b7c97df584824ca682d26daabf401f87 |
| `cargo-container-feeder.glb` | « Small Cargo Ship » | Styx | https://sketchfab.com/3d-models/small-cargo-ship-6362d3e9b11e4396aaafa854c3aa6f06 |
| `tug-asd.glb` | « Rastar 3200 tugboat » | Brout | https://sketchfab.com/3d-models/rastar-3200-tugboat-1bbadbe4ab0a4b2599cd3f450942e6fe |
| `ferry-star.glb` | « Star Ferry » | chrisw225 | https://sketchfab.com/3d-models/star-ferry-7b0f363137e94d688db63da2b4e0b376 |

Leurs textures sont incluses dans les fichiers `.glb` et suivent la même licence. Le drone, la frégate et les navires procéduraux sont dessinés par le code du simulateur (`src/usv/USV.js`, `src/ships/`), sans modèle extérieur.

## Données géographiques (`public/data/`)

| Données | Producteur | Licence | Fichiers |
|---|---|---|---|
| LiDAR HD, modèle numérique de surface (MNS) et de terrain (MNT) | IGN, Géoplateforme | [Licence Ouverte Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) | `dem_far.bin`, `dem_near.bin`, `dellec.bin.gz` |
| RGE ALTI (MNT) | IGN | Licence Ouverte 2.0 | estran et trous du LiDAR dans `dem_*.bin` |
| Orthophotographies (BD ORTHO) | IGN | Licence Ouverte 2.0 | `ortho_far.jpg`, `ortho_near.jpg`, `dellec.jpg` |
| Plan IGN v2 | IGN | Licence Ouverte 2.0 | sert seulement à séparer terre et mer, non livré |
| Toponymes (BD TOPO, service de géocodage) | IGN | Licence Ouverte 2.0 | `places.json`, `labels.json` |
| Bathymétrie EMODnet, DTM 2024 | EMODnet Bathymetry Consortium (2024) : EMODnet Digital Bathymetry (DTM 2024) | CC BY 4.0 ; ne pas utiliser pour la navigation | fonds dans `dem_*.bin` |

Services : https://data.geopf.fr (IGN) et https://ows.emodnet-bathymetry.eu (EMODnet). Les noms des plans d'eau (Goulet, rade, anses) et quatre entrées de port sont placés à la main par l'équipe ; les chenaux de navigation sont calculés par `tools/places.py` sur le relief. Mention à garder : « Source : IGN, LiDAR HD, RGE ALTI, BD ORTHO, BD TOPO ; EMODnet Bathymetry Consortium (2024) ».

## Algorithmes et bouts de code repris

| Élément | Où | Origine | Licence |
|---|---|---|---|
| Générateur pseudo-aléatoire mulberry32 | `src/ocean/spectrum.js`, `src/sim/Campagne.js` | Tommy Ettinger, 2017, https://gist.github.com/tommyettinger/46a874533244883189143505d203312c | domaine public (dédicace de l'auteur) |
| Fonctions de hachage « Hash without Sine » (constantes 0.1031, 33.33) | `src/ocean/Mer.js`, `src/ships/shipMaterial.js`, `src/sky/cloudsGLSL.js`, `src/terrain/Terrain.js`, `src/post/CameraFX.js`, `src/fx/Wake.js` | David Hoskins, Shadertoy, https://www.shadertoy.com/view/4djSRW | **à vérifier** : souvent citée sous licence MIT, non confirmé sur la page d'origine |
| Rendu de tons AgX, version minimale (polynôme de contraste, bornes -12,47 et 4,03 IL, matrices) | `src/post/CameraFX.js` | Benjamin Wrensch, « Minimal AgX implementation », https://iolite-engine.com/blog_posts/minimal_agx_implementation, d'après l'AgX de Troy Sobotka | **à vérifier** : le même polynôme est repris dans three.js (MIT) ; licence de la page d'origine non confirmée |
| Bruit à gradient entrelacé (constantes 52.9829189, 0.06711056, 0.00583715) | `src/sky/SkySystem.js` | Jorge Jimenez, « Next Generation Post Processing in Call of Duty: Advanced Warfare », SIGGRAPH 2014 | formule publiée dans une présentation |

Méthodes suivies, d'après les publications (aucune source de code n'est indiquée dans les fichiers concernés) :

- océan spectral par FFT : J. Tessendorf, « Simulating Ocean Water », 2001 ; spectres directionnels : C. Horvath, « Empirical directional wave spectra for computer graphics », 2015 (`src/ocean/`) ;
- atmosphère : S. Hillaire, « A Scalable and Production Ready Sky and Atmosphere Rendering Technique », 2020 (`src/sky/atmosphereGLSL.js`) ;
- nuages volumétriques : A. Schneider, « The real-time volumetric cloudscapes of Horizon Zero Dawn », SIGGRAPH 2015 (`src/sky/cloudsGLSL.js`) ;
- éclairage de la mer : E. Bruneton, F. Neyret, N. Holzschuch, « Real-time Realistic Ocean Lighting using Seamless Transitions from Geometry to BRDF », 2010 (`src/ocean/`).

## Éléments dont l'origine n'est pas documentée

- Les icônes SVG de l'interface (tracés écrits dans `src/ui/HUD.js` et `src/ui/Passerelle.js`) et le logo de l'écran de chargement (`marque`, dans `Passerelle.js`) : aucune source n'est indiquée dans le code.

## Captures

Les images de `docs/` sont des captures du simulateur faites par l'équipe ; elles montrent des données IGN et des modèles 3D cités plus haut.
