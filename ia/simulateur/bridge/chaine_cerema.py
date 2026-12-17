"""
Branche la chaîne IA du projet (ia/suivi et ia/chaine) sur le simulateur.

    simulateur (image de la caméra du drone, autant d'images que la chaîne peut en traiter)
        -> suivi : ia/suivi, le même que sur le Pi : détecteur (best4_2 de Guillaume par défaut, détection sûre à
           55 %), associateur ByteTrack, numéros de pistes                                     contrat 1
        -> confirmation : 5 détections sûres d'affilée avant de lancer un expert (règle de Guillaume)
        -> décision et experts : ia/chaine (qualité, type DINOv2, OCR, approche, garde-fous)
        -> messages du contrat 3 : alertes, décisions, état              contrat 3
    et en retour vers le simulateur : boîtes de la chaîne (cadres blancs, verts après lecture), alertes, et consignes
    de cap et de vitesse quand la chaîne décide une approche. Journaux dans bridge/runs/ (ignoré par git).
    Au-delà de 1,2 m de houle, réglages « mer forte » (voir MER_FORTE plus bas).

Lancer depuis la racine du dépôt, avec le Python du dépôt (ultralytics, OpenCV, ONNX Runtime) :

    .venv/bin/python ia/simulateur/bridge/chaine_cerema.py
    # option : --depot ../autre-copie        pour tester la chaîne d'une autre copie du dépôt (worktree)
    # option : --station http://localhost:8000  pour alimenter aussi la page de la station sol
    # option : --detecteur yolo11n             pour le modèle COCO qui tourne aujourd'hui sur l'IMX500
    # option : --appareil cpu                  détecteur sur le processeur (par défaut : la carte graphique si possible)
    # option : --double-lecture                réexaminer en 1024 px les détections faibles (patrouille de démonstration)

Le plus simple pour une démonstration : python3 ia/simulateur/lancer.py (simulateur, chaîne et navigateur ensemble).

Puis ouvrir le simulateur avec /?bridge=1 (ou cliquer sur l'icône « lien »).
"""
import argparse
from copy import copy
import asyncio
import json
import math
import struct
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path

ICI = Path(__file__).resolve().parent
DEPOT = ICI.parents[2]  # ia/simulateur/bridge -> racine du dépôt

# Mer forte : la caméra, à 45 cm de l'eau, perd le navire derrière les vagues. Mesuré le 16/12/2026 sur la patrouille
# simulée (coup de vent, houle significative 2,5 m) : navire détecté sur une image sur deux seulement, parfois plus
# du tout pendant 8 s, boîte réduite à la passerelle quand la coque est cachée. Avec les réglages de mer calme, la piste changeait de
# numéro, l'approche était abandonnée (« le navire s'éloigne ») et la plaque, lisible seulement sur les crêtes,
# n'avait que 6 essais. Au-delà de cette houle, la chaîne garde ses pistes plus longtemps et essaie plus souvent.
HOULE_FORTE_M = 1.2
MER_FORTE = {"delai_perte_s": 15.0, "delai_reprise_s": 6.0, "delai_eloignement_s": 45.0, "max_tentatives_ocr": 15}
MER_FORTE_SUIVI = {"memoire_s": 12.0, "portee_par_s": 0.5, "rapport_taille_max": 3.0}
# Mer forte, drone qui pivote (coin de route, début d'approche) : un navire vu pour la première fois balaie l'image et
# changeait de numéro au moment où la caméra se stabilisait (patrouille du 16/12, 22 h 30 : approche lancée sur le
# premier numéro, perdu 10 s plus tard, alerte partielle en double). Ses nouvelles pistes n'entrent dans la chaîne
# qu'une seconde après la fin du pivot ; les navires déjà suivis continuent normalement.
PIVOT_DEG_S = 4.0
APRES_PIVOT_S = 1.0


def preparer_chemins(depot: Path) -> None:
    sys.path.insert(0, str(depot / "ia"))
    try:
        import websockets  # noqa: F401
    except ImportError:
        # websockets n'est pas dans l'environnement du dépôt : on prend celui du simulateur, sans rien installer
        for sp in sorted((ICI / ".venv" / "lib").glob("python3*/site-packages")):
            sys.path.append(str(sp))


def modele_detecteur(choix: str, depot: Path) -> str | Path:
    """Modèle à charger : un nom de ia/suivi/detecteur.py (best4_2, best4, yolo11n) ou un fichier .pt.

    Les poids de best4 et best4_2 sont dans ia/detection/best4 ; s'ils manquent dans la copie de travail, on les lit
    dans git (origin/main) sans toucher à la copie.
    """
    from suivi.detecteur import PROFILS
    if choix not in PROFILS:
        return Path(choix).expanduser()
    if PROFILS[choix].poids.exists():
        return choix
    dest = ICI / "modeles" / f"{choix}.pt"
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        data = subprocess.run(["git", "-C", str(depot), "show", f"origin/main:ia/detection/best4/{choix}.pt"],
                              check=True, capture_output=True).stdout
        dest.write_bytes(data)
    return dest


def lacet_camera_deg(q) -> float:
    """Cap (0 = nord, sens horaire) de l'axe optique, depuis le quaternion three.js (x est, y haut, z sud)."""
    x, y, z, w = q
    fx = -(2 * (x * z + w * y))
    fz = -(1 - 2 * (x * x + y * y))
    return (math.degrees(math.atan2(fx, -fz)) + 360) % 360


def iou(a, b) -> float:
    """Recouvrement de deux boîtes [x0, y0, x1, y1]."""
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def compenser_rotation(meta, precedent, pistes, t=None, figee_apres_s=0.5):
    """Reprojeter les pistes dans le nouveau champ horizontal lors d'un virage.

    Avec `t` : la position prédite des pistes cachées depuis plus de `figee_apres_s` (le suivi ne les fait plus avancer)
    suit aussi la rotation. C'est elle qui sert à associer les détections : sans cela, un navire caché pendant que le
    drone pivotait reparaissait loin de sa prédiction et recevait un second numéro (mer forte, 16/12/2026).
    """
    q = meta.get("camera", {}).get("quaternion")
    if not q:
        return None, False
    cap = math.radians(lacet_camera_deg(q))
    if precedent is None:
        return cap, False
    delta = math.remainder(cap - precedent, 2 * math.pi)
    fx, cx = meta["intrinsics"]["fx"], meta["intrinsics"]["cx"]
    visibles = []
    for p in pistes:
        gauche, haut, largeur, hauteur = p.boite
        rayon = math.atan2(gauche + largeur / 2 - cx, fx) - delta
        if abs(rayon) >= math.pi / 2:
            continue
        x = cx + fx * math.tan(rayon) - largeur / 2
        if -largeur < x < meta["width"]:
            if t is not None and p.centre_predit is not None and t - p.vue > figee_apres_s:
                p.centre_predit[0] += x - gauche
            p.boite = (x, haut, largeur, hauteur)
            visibles.append(p)
    pistes[:] = visibles
    return cap, abs(delta) > math.radians(1)


def double_lecture(image, principal, detail, pistes, t):
    """Réexaminer les propositions faibles sur la même photo, sans utiliser les métadonnées."""
    boites = principal.detecter(image)
    seuil = principal.confiance

    def coins(b):
        x, y, w, h = b[:4]
        return x, y, x + w, y + h

    recentes = [coins(p.boite) for p in pistes if t - p.vue <= 0.45]
    faibles = {i for i, b in enumerate(boites)
               if b[4] < seuil and any(iou(coins(b), r) >= 0.5 for r in recentes)}
    if not faibles:
        return boites

    # Une détection haute résolution ne peut ni créer seule une piste,
    # ni renforcer deux propositions, ni remplacer une détection déjà sûre.
    for haute in detail.detecter(image):
        if haute[4] < seuil:
            continue
        overlap, i = max((iou(coins(haute), coins(b)), k) for k, b in enumerate(boites))
        if overlap >= 0.5 and i in faibles:
            faibles.remove(i)
            boites[i] = haute
    return boites


def detections_plausibles(boites, pistes, t, seuil):
    """Mer forte : une détection faible ne garde que son rôle, prolonger une piste vue à la même place, à la même taille.

    Mesuré le 16/12/2026 (coup de vent, houle 2,5 m) : quand une vague cache la coque, le détecteur ne voit plus que la
    passerelle (boîte faible, deux fois plus étroite) ; prise par la piste, elle faussait sa taille (abandon « le
    navire s'éloigne ») et le navire, revenu sur la crête suivante, recevait un nouveau numéro (alerte partielle en
    double). Et une piste cachée plus d'une seconde, dont la portée grandit, prenait une boîte faible sur une vague à
    600 px de là : le drone tournait vers rien. Sont donc écartées les détections faibles plus étroites que 70 % de la
    piste, ou loin d'elle en largeur, ou dont la piste n'a pas été vue depuis 2 s. Une détection sûre n'est jamais
    écartée : elle seule peut retrouver un navire caché longtemps.
    """
    def plausible(b):
        x, _, largeur, _ = b[:4]
        centre = x + largeur / 2
        for p in pistes:
            px, _, pl, _ = p.boite
            if t - p.vue <= 2.0 and largeur >= 0.7 * pl and px - 0.25 * pl <= centre <= px + 1.25 * pl:
                return True
        return False
    return [b for b in boites if b[4] >= seuil or plausible(b)]


def classe_drone_simulateur(DroneSimule):
    """Le drone de la chaîne, branché sur le simulateur.

    Même interface que DroneSimule (c'est lui que l'expert approche commande), mais la distance au navire
    approché est mesurée dans le simulateur, comme le ferait un AIS ou un télémètre, au lieu d'être déduite
    d'une longueur supposée. La position et le cap du drone sont ceux du simulateur.
    """

    class DroneSimulateur(DroneSimule):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self.distance_mesuree_m = None
            self.position_m = None
            self.cap_deg = None
            self.mesurer = None          # numéro de piste -> distance réelle en mètres (donné par le pont)
            self.distance_min_m = 30.0

        def approcher(self, id_piste, distance_m, distance_arret_m):
            d = self.mesurer(id_piste) if self.mesurer else None
            if d:
                # la distance d'arrêt garde le même rapport à la distance, mais sur la distance mesurée
                if distance_arret_m > self.distance_min_m:
                    distance_arret_m = max(distance_arret_m * d / max(distance_m, 1e-6), self.distance_min_m)
                distance_m = d
            super().approcher(id_piste, distance_m, distance_arret_m)

        def avancer(self, t):
            super().avancer(t)
            if self.cible is not None and self.distance_mesuree_m is not None:
                self.distance_m = max(self.distance_mesuree_m, 0.1)

        def contexte(self, t):
            c = super().contexte(t)
            c.position_m, c.cap_deg = self.position_m, self.cap_deg
            c.distance_navire_m = self.distance_mesuree_m if self.cible is not None else None
            return c

    return DroneSimulateur


class EmetteurSimulateur:
    """Garde les messages du contrat 3 pour les traduire en messages du simulateur."""

    def __init__(self):
        self.nouveaux = []
        self.tous = []

    def envoyer(self, message):
        self.nouveaux.append(message)
        self.tous.append(message)

    def fermer(self):
        pass


class EmetteurStation:
    """Messages pour la station sol, complétés de ce que sait le simulateur (champs facultatifs du contrat 3, voir
    station_sol/contrat.py) : position du drone et navire approché dans les états, photo et position du navire dans
    les alertes. Le journal local garde les messages sans photo."""

    def __init__(self, emetteur, pont):
        self.emetteur, self.pont = emetteur, pont

    def envoyer(self, message):
        try:
            message = self.pont.pour_la_station(message)
        except Exception:
            traceback.print_exc()   # un champ facultatif en moins, jamais un message perdu
        self.emetteur.envoyer(message)

    def fermer(self):
        self.emetteur.fermer()


class Pont:
    def __init__(self, args):
        import cv2
        import numpy as np
        from chaine.chaine import Chaine
        from chaine.experts import DroneSimule, ExpertApprocheSimulee
        from chaine.experts.ocr import ExpertOCR
        from chaine.experts.qualite import FiltreQualite
        from chaine.experts.type import ExpertType
        from chaine.journal import Journal
        from chaine.messages import Emetteurs, creer_emetteur
        from chaine.reglages import Reglages
        from suivi.detecteur import DetecteurYolo
        from suivi.suivi import Suivi

        self.args = args
        self.cv2, self.np = cv2, np
        self.Chaine, self.DroneSimule, self.ExpertApprocheSimulee = Chaine, DroneSimule, ExpertApprocheSimulee
        self.Journal, self.Emetteurs, self.creer_emetteur, self.Suivi = Journal, Emetteurs, creer_emetteur, Suivi
        # le suivi du Pi, image par image : détecteur, détection sûre selon le modèle, associateur ByteTrack
        appareil = {} if args.appareil == "auto" else {"appareil": args.appareil}
        self.detecteur = DetecteurYolo(modele_detecteur(args.detecteur, args.depot), taille=640, **appareil)
        self.detail = None
        if args.double_lecture:
            self.detail = copy(self.detecteur)  # même réseau, deux dimensions d'entrée
            self.detail.taille = 1024
            print("Seconde lecture des propositions faibles en 1024 px", flush=True)
        self.nom_detecteur = self.detecteur.nom
        self.appareil = getattr(self.detecteur, "appareil", "cpu")
        self.reglages = Reglages()
        self.reglages.confiance_confirmation = Suivi(None, self.detecteur).confiance_confirmation
        self.mer_forte = False
        print(f"détecteur : {self.detecteur.nom} sur {self.appareil} (classes {self.detecteur.classes}), "
              f"détection sûre à {self.detecteur.confiance:.0%}, experts après {self.reglages.images_confirmation} détections sûres "
              f"d'affilée", flush=True)
        # experts chargés une fois (réseaux) ; l'approche dépend du drone, recréée à chaque épisode
        self.experts_fixes = [FiltreQualite(self.reglages), ExpertType(fils=args.fils, reseau=args.reseau_type),
                              ExpertOCR(self.reglages, fils=args.fils)]
        self.dossier = Path(args.campagne) / "journaux" if args.campagne else ICI / "runs"
        self.derniere_meta = {}
        self.premiere = True
        if args.double_lecture and not args.campagne:
            self.dossier = self.dossier / "double-lecture"
        self.dossier.mkdir(parents=True, exist_ok=True)
        self.taille_image = None
        self.mesures = None
        self.journal = None
        self.nouvel_episode()

    def nouvel_episode(self, numero: int | None = None) -> None:
        """Chaîne remise à zéro : suivi, fiches, drone, journal (un épisode de campagne, ou la session entière)."""
        if self.journal is not None:
            self.journal.fermer()
            self.emetteurs.fermer()
        if not self.args.campagne and self.args.journal_par_patrouille:
            # Recharger la page (« Relancer la simulation ») ne doit pas écraser le journal précédent.
            self.dossier = ICI / "runs" / "patrouille" / (time.strftime("%Y%m%d-%H%M%S-") + str(time.time_ns() % 10**9))
            self.dossier.mkdir(parents=True, exist_ok=True)
        self.suivi = self.Suivi(None, self.detecteur)
        self.regler_le_suivi()
        self.cap_camera = None
        self.dernier_virage = -math.inf
        self.alias = {}              # mer forte : numéro du suivi -> fiche de la cible d'approche qu'il continue
        self.lacet = None            # (cap de la caméra en degrés, t) de l'image précédente
        self.dernier_pivot = -math.inf
        self.images_pivot = 0
        # le drone du simulateur va au plus à 5 nœuds ; sa distance au navire approché est mesurée
        self.drone = classe_drone_simulateur(self.DroneSimule)(vitesse_m_s=2.5)
        self.drone.mesurer = self.distance_piste
        self.drone.distance_min_m = self.reglages.distance_min_m
        suffixe = "" if numero is None else f"_{numero:04d}"
        self.journal = self.Journal(self.dossier / f"journal{suffixe}.jsonl")
        self.sortie = EmetteurSimulateur()
        emetteurs = [self.creer_emetteur(str(self.dossier / f"messages{suffixe}.jsonl")), self.sortie]
        if self.args.station:
            emetteurs.append(EmetteurStation(self.creer_emetteur(self.args.station.rstrip("/") + "/message"), self))
        self.photos = {}             # numéro de piste -> (surface de la boîte, t, photo) : la plus grande vue du navire
        self.image = None
        self.emetteurs = self.Emetteurs(emetteurs)
        experts = [self.ExpertApprocheSimulee(self.drone, self.reglages)] + self.experts_fixes
        self.chaine = self.Chaine(experts, self.reglages, self.journal, self.emetteurs, self.drone)
        self.cible_precedente = None
        self.t = 0.0
        self.images = 0
        self.debut = time.perf_counter()

    def garder_la_cible(self, obs):
        """Mer forte, pendant une approche : une piste nouvelle pour la chaîne, à la place de la cible, est la cible.

        La houle cache le navire approché plusieurs secondes, le pilonnement déplace sa boîte de toute sa hauteur : le
        suivi lui donnait parfois un second numéro, que la chaîne ne pouvait pas raccrocher (recouvrement trop faible).
        Le second numéro devenait une seconde fiche, perdue ensuite : alerte partielle en double sur un navire identifié
        (patrouilles du 16/12/2026). Le drone sait où il va : la boîte qui apparaît à la place de sa cible (même
        position en largeur, taille comparable) garde le numéro de la cible, tant que cette fiche existe.
        """
        fiches = self.chaine.fiches
        self.alias = {i: c for i, c in self.alias.items() if c in fiches}
        cible = fiches.get(self.drone.cible) if self.drone.cible is not None else None
        retenues = {}
        for p in obs["pistes"]:
            i = p["id_piste"]
            if i not in fiches and i not in self.alias and cible is not None:
                x, _, l, _ = cible.suivi.boite
                bx, _, bl, _ = p["boite"]
                if x - 0.25 * l <= bx + bl / 2 <= x + 1.25 * l and 0.5 * l <= bl <= 2 * l:
                    self.alias[i] = cible.id_piste
                    print(f"piste {i} : même navire que la cible {cible.id_piste}", flush=True)
            if i in self.alias:
                p = dict(p, id_piste=self.alias[i])
            garde = retenues.get(p["id_piste"])
            if garde is None or p["confiance"] > garde["confiance"]:
                retenues[p["id_piste"]] = p
        return dict(obs, pistes=list(retenues.values()))

    def regler_pour_la_mer(self, hs) -> None:
        """Réglages de mer forte (voir HOULE_FORTE_M) ou de mer calme, selon la houle annoncée par le simulateur."""
        forte = hs is not None and hs >= HOULE_FORTE_M
        if forte == self.mer_forte:
            return
        self.mer_forte = forte
        from chaine.reglages import Reglages
        calme = Reglages()
        for cle, valeur in MER_FORTE.items():
            setattr(self.reglages, cle, valeur if forte else getattr(calme, cle))
        self.regler_le_suivi()
        print(f"houle {hs:.1f} m : réglages de mer {'forte' if forte else 'calme'}", flush=True)

    def regler_le_suivi(self) -> None:
        from suivi.associateur import ReglagesSuivi
        calme, r = ReglagesSuivi(), self.suivi.associateur.reglages
        for cle, valeur in MER_FORTE_SUIVI.items():
            setattr(r, cle, valeur if self.mer_forte else getattr(calme, cle))

    def fin_episode(self) -> dict:
        """Clôt l'épisode (alertes partielles des navires en cours) et rend ses résultats."""
        self.chaine.cloturer(self.t)
        self.traduire_messages()
        resultat = self.mesures.resumer(self.sortie.tous, list(self.journal.lignes), self.t)
        self.mesures = None
        return resultat

    def adapter_a_l_image(self, meta):
        """Les seuils de la chaîne sont pensés pour l'image de 4056 px de l'IMX500 : on garde la même part."""
        w = meta["width"]
        fx = meta["intrinsics"]["fx"]
        self.reglages.champ_horizontal_deg = math.degrees(2 * math.atan(w / 2 / fx))
        self.reglages.seuil_ocr_px = 600.0 * w / 4056
        self.reglages.largeur_image_px = w
        print(f"image {w}x{meta['height']}, champ horizontal {self.reglages.champ_horizontal_deg:.0f}°, "
              f"seuil OCR {self.reglages.seuil_ocr_px:.0f} px", flush=True)

    def traiter(self, buf: bytes):
        n = struct.unpack_from("<I", buf, 0)[0]
        meta = json.loads(buf[4:4 + n].decode("utf-8"))
        image = self.cv2.imdecode(self.np.frombuffer(buf[4 + n:], self.np.uint8), self.cv2.IMREAD_COLOR)
        if image is None:
            return []
        if self.premiere or (meta["width"], meta["height"]) != self.taille_image:
            self.adapter_a_l_image(meta)
            self.taille_image = (meta["width"], meta["height"])
            self.premiere = False
        t = float(meta["t"])
        # Le rechargement du navigateur redémarre le temps simulé. Ne jamais
        # hériter des fiches et des plaques de la session précédente.
        if not self.args.campagne and self.images and t < self.t - 0.1:
            self.nouvel_episode()
        self.t = t
        self.regler_pour_la_mer(meta.get("env", {}).get("hs_m"))
        own = meta.get("own", {})
        if "x" in own:
            self.drone.position_m = (own["x"], -own["z"])  # est, nord
        self.drone.cap_deg = own.get("heading_deg")
        self.derniere_meta = meta
        self.drone.distance_mesuree_m = self.distance_piste(self.drone.cible)
        q = meta.get("camera", {}).get("quaternion")
        if q:
            cap = lacet_camera_deg(q)
            if self.lacet is not None and t > self.lacet[1]:
                if abs(math.remainder(cap - self.lacet[0], 360)) / (t - self.lacet[1]) > PIVOT_DEG_S:
                    self.dernier_pivot = t
            self.lacet = (cap, t)
        # contrat 1 : détection + suivi, puis un pas de la chaîne
        if self.detail:
            self.cap_camera, virage = compenser_rotation(meta, self.cap_camera, self.suivi.associateur.pistes,
                                                         t if self.mer_forte else None)
            if virage:
                self.dernier_virage = t
        detections = (double_lecture(image, self.detecteur, self.detail, self.suivi.associateur.pistes, t)
                      if self.detail else None)
        if self.mer_forte:
            if detections is None:
                detections = self.detecteur.detecter(image)
            detections = detections_plausibles(detections, self.suivi.associateur.pistes, t, self.detecteur.confiance)
        obs = self.suivi.pas(t, image, detections=detections)
        t = obs["t"]  # le contrat 1 arrondit le temps : on compare avec la même valeur que les fiches
        self.t = t
        if self.mer_forte:
            obs = self.garder_la_cible(obs)
        if self.mer_forte and t - self.dernier_pivot < APRES_PIVOT_S:
            self.images_pivot += 1
            obs = dict(obs, pistes=[p for p in obs["pistes"] if p["id_piste"] in self.chaine.fiches])
        # La reprise par simple recouvrement en pixels n'est valide que dans le même champ.
        delai = self.reglages.delai_reprise_s
        self.image = image
        try:
            self.reglages.delai_reprise_s = min(delai, t - self.dernier_virage)
            self.chaine.pas(obs, image)
        finally:
            self.reglages.delai_reprise_s = delai
        if self.args.station:
            self.garder_photos(t)
        self.images += 1
        if self.mesures is not None:
            self.mesures.observer(meta, t, self.chaine)
        elif self.images % 10 == 0:
            self.ecrire_apercu(image, t)
        cadres = self.boites(t)
        if self.cap_camera is not None:
            cadres["camera_yaw_rad"] = self.cap_camera
        sortie = [cadres]
        sortie += self.traduire_messages()
        sortie += self.piloter(meta, t, image.shape[1])
        if self.images % 50 == 0:
            ips = self.images / (time.perf_counter() - self.debut)
            if self.mesures is None:
                pivot = f" · pivot {self.images_pivot / self.images:.0%} des images" if self.mer_forte else ""
                print(f"{self.images} images · {ips:.1f} img/s · {len(obs['pistes'])} pistes · mode {self.drone.mode}{pivot}",
                      flush=True)
        return sortie

    def garder_photos(self, t):
        """Garde, pour chaque navire vu sur cette image, sa plus grande vue : c'est elle qui part avec l'alerte."""
        for id_piste, fiche in self.chaine.fiches.items():
            if fiche.suivi.derniere_vue != t:
                continue
            _, _, w, h = fiche.suivi.boite
            garde = self.photos.get(id_piste)
            if garde is None or w * h > garde[0] * 1.05 or (w * h > garde[0] * 0.8 and t - garde[1] > 2.0):
                photo = self.recadrer(fiche.suivi.boite)
                if photo is not None:
                    self.photos[id_piste] = (w * h, t, photo)

    def recadrer(self, boite, marge=0.18):
        if self.image is None:
            return None
        x, y, w, h = boite
        H, W = self.image.shape[:2]
        x0, y0 = max(0, int(x - marge * w)), max(0, int(y - marge * h))
        x1, y1 = min(W, int(x + w * (1 + marge))), min(H, int(y + h * (1 + marge)))
        if x1 - x0 < 8 or y1 - y0 < 8:
            return None
        return self.image[y0:y1, x0:x1].copy()

    def jpeg(self, image, largeur_max=520):
        import base64
        h, w = image.shape[:2]
        if w > largeur_max:
            image = self.cv2.resize(image, (largeur_max, max(1, round(h * largeur_max / w))), interpolation=self.cv2.INTER_AREA)
        ok, octets = self.cv2.imencode(".jpg", image, [self.cv2.IMWRITE_JPEG_QUALITY, 82])
        return "data:image/jpeg;base64," + base64.b64encode(octets.tobytes()).decode() if ok else None

    def verite_piste(self, id_piste):
        """Le navire du simulateur qui correspond à une piste (position, distance), comme le donnerait un AIS."""
        fiche = self.chaine.fiches.get(id_piste) if id_piste is not None else None
        if fiche is None:
            return None
        x, y, w, h = fiche.suivi.boite
        boite = [x, y, x + w, y + h]
        meilleur, verite = 0.2, None
        for v in self.derniere_meta.get("ground_truth", []):
            r = iou(boite, v["bbox"])
            if r > meilleur:
                meilleur, verite = r, v
        return verite

    def pour_la_station(self, message):
        """Le message complété pour la station sol (voir EmetteurStation)."""
        own = self.derniere_meta.get("own", {})
        if message.get("genre") == "etat":
            if own.get("lat") is not None:
                message = {**message, "position": {"lat": round(own["lat"], 7), "lon": round(own["lon"], 7),
                                                   "cap_deg": round(own.get("heading_deg") or 0.0, 1)}}
            cible = self.drone.cible if self.drone.mode == "approche" else None
            v = self.verite_piste(cible)
            if v and v.get("lat") is not None:
                message = {**message, "cible": {"id_piste": cible, "lat": round(v["lat"], 7), "lon": round(v["lon"], 7),
                                                "distance_m": None if v.get("distance") is None else round(v["distance"], 1)}}
        elif message.get("genre") == "alerte":
            id_piste = message.get("id_piste")
            fiche = self.chaine.fiches.get(id_piste)
            if fiche is not None and fiche.suivi.derniere_vue == self.t:
                self.garder_photos(self.t)
            garde = self.photos.get(id_piste)
            photo = self.jpeg(garde[2]) if garde is not None else None
            if photo:
                message = {**message, "images": {"navire": photo}}
            v = self.verite_piste(id_piste)
            if v and v.get("lat") is not None:
                message = {**message, "position": {"lat": round(v["lat"], 7), "lon": round(v["lon"], 7)}}
            elif own.get("lat") is not None:
                message = {**message, "position": {"lat": round(own["lat"], 7), "lon": round(own["lon"], 7)}}
        return message

    def distance_piste(self, id_piste):
        """Distance réelle au navire d'une piste : sa boîte rapprochée de la vérité terrain du simulateur."""
        fiche = self.chaine.fiches.get(id_piste) if id_piste is not None else None
        if fiche is None:
            return None
        meta = self.derniere_meta
        x, y, w, h = fiche.suivi.boite
        boite = [x, y, x + w, y + h]
        meilleur, distance = 0.2, None
        for v in meta.get("ground_truth", []):
            r = iou(boite, v["bbox"])
            if r > meilleur:
                meilleur, distance = r, v.get("distance")
        return distance

    def ecrire_apercu(self, image, t):
        """runs/apercu.jpg : la dernière image reçue, avec ce que voit la chaîne (pour contrôle)."""
        cv2 = self.cv2
        vue = image.copy()
        for f in self.chaine.fiches.values():
            if f.suivi.derniere_vue != t:
                continue
            x, y, w, h = (int(v) for v in f.suivi.boite)
            cv2.rectangle(vue, (x, y), (x + w, y + h), (255, 200, 120), 2)
            txt = f"#{f.id_piste} {'/'.join(f.experts.types)} {f.experts.immatriculation or ''}"
            cv2.putText(vue, txt, (x, max(12, y - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 200, 120), 1, cv2.LINE_AA)
        cv2.imwrite(str(self.dossier / "apercu.jpg"), vue, [cv2.IMWRITE_JPEG_QUALITY, 85])

    def boites(self, t):
        """Ce que voit la chaîne : pistes confirmées ou non, avec le type et l'immatriculation dès qu'ils sont connus."""
        out = []
        for f in self.chaine.fiches.values():
            if f.suivi.derniere_vue != t:
                continue
            x, y, w, h = f.suivi.boite
            etiquette = f"#{f.id_piste}"
            if f.experts.types:
                etiquette += " " + "/".join(f.experts.types)
            if f.experts.immatriculation:
                etiquette += " " + f.experts.immatriculation
            etat = f.decision.etat.value if hasattr(f.decision.etat, "value") else str(f.decision.etat)
            if etat not in ("nouvelle", "confirmee"):
                etiquette += f" · {etat.replace('_', ' ')}"
            boite = {"bbox": [x, y, x + w, y + h], "label": etiquette, "score": f.suivi.confiance,
                     # champs facultatifs pour le panneau « Chaîne IA » du simulateur (de la détection à l'alerte)
                     "id_piste": f.id_piste, "etat": etat, "images_sures": f.suivi.images_sures,
                     "images_confirmation": self.reglages.images_confirmation,
                     "types": list(f.experts.types), "confiance_type": round(f.experts.confiance_type, 2),
                     "immatriculation": f.experts.immatriculation, "lecture": f.interne.lecture_candidate,
                     "essais_ocr": f.decision.tentatives.get("ocr", 0) + f.decision.tentatives.get("ocr_precoce", 0),
                     "cible": self.drone.cible == f.id_piste}
            # La distance simulée reste facultative. Jamais de distance d'une autre
            # piste, ni de valeur par défaut quand aucune coque ne correspond.
            distance = self.distance_piste(f.id_piste)
            if distance is not None:
                boite["distance_m"] = round(float(distance), 1)
            if boite["cible"]:
                boite["distance_arret_m"] = round(float(self.drone.distance_arret_m), 1)
            out.append(boite)
        return {"type": "detections", "boxes": out}

    def traduire_messages(self):
        out = []
        for m in self.sortie.nouveaux:
            if m.get("genre") == "alerte":
                types = ", ".join(m.get("types") or []) or "type inconnu"
                if m.get("complete"):
                    texte = f"Alerte complète · {m.get('immatriculation')}"
                else:
                    texte = "Alerte partielle" + (f" · {m['immatriculation']} ?" if m.get("immatriculation") else "")
                print(f"ALERTE piste {m['id_piste']} : {texte} ({types}) : {m.get('raison')}", flush=True)
                # champs facultatifs repris du contrat 3 : le simulateur anime l'alerte complète (carte de la plaque
                # envoyée à la station sol) et garde un bandeau discret pour la partielle
                out.append({"type": "alert", "text": texte, "detail": f"piste {m['id_piste']} · {types} · {m.get('raison')}", "duration_ms": 6000,
                            "complete": bool(m.get("complete")), "immatriculation": m.get("immatriculation"),
                            "confiance_immatriculation": m.get("confiance_immatriculation"), "types": list(m.get("types") or []),
                            "id_piste": m.get("id_piste"), "raison": m.get("raison")})
            elif m.get("genre") == "decision" and m.get("action") == "approche":
                out.append({"type": "alert", "text": f"Chaîne IA : approche du navire #{m['id_piste']}", "detail": m.get("raison", ""), "duration_ms": 4000})
        self.sortie.nouveaux.clear()
        return out

    def piloter(self, meta, t, largeur):
        """L'expert approche donne une cible : le drone du simulateur va vers elle, au relèvement de sa boîte."""
        cible = self.drone.cible
        own = meta["own"]
        if cible is None:
            if self.cible_precedente is not None:
                self.cible_precedente = None
                # fin d'approche : le drone reprend sa route (ou garde son cap s'il n'en a pas)
                print("fin d'approche : reprise de la route", flush=True)
                return [{"type": "mission", "speed_mps": 1.0}]
            return []
        self.cible_precedente = cible
        fiche = self.chaine.fiches.get(cible)
        if fiche is None or fiche.suivi.derniere_vue != t:
            return []
        x, _, w, _ = fiche.suivi.boite
        fx = meta["intrinsics"]["fx"]
        releve = (lacet_camera_deg(meta["camera"]["quaternion"]) + math.degrees(math.atan((x + w / 2 - largeur / 2) / fx))) % 360
        reste = None if self.drone.distance_m is None else self.drone.distance_m - self.drone.distance_arret_m
        vitesse = 2.5 if reste is None else max(0.0, min(2.5, reste / 8.0))  # ralentit sur les 20 derniers mètres
        return [{"type": "heading", "heading_deg": releve, "speed_mps": vitesse if reste is None or reste > 0.5 else 0.0}]

    def cloturer(self):
        self.chaine.cloturer(self.t)
        sortie = self.traduire_messages()
        self.journal.fermer()
        return sortie


async def servir(args):
    import websockets
    pont = Pont(args)
    boucle = asyncio.get_running_loop()
    arret = boucle.create_future()

    async def connexion_campagne(ws):
        """Mode campagne : toutes les images, dans l'ordre ; « pas » renvoyé après chacune."""
        from campagne import Campagne
        campagne = getattr(pont, "campagne", None) or Campagne(pont, Path(args.campagne))
        pont.campagne = campagne
        print("simulateur connecté (campagne)", flush=True)
        async for m in ws:
            if isinstance(m, str):
                if await boucle.run_in_executor(None, campagne.message, json.loads(m)) and not arret.done():
                    arret.set_result(True)
                continue
            for o in await boucle.run_in_executor(None, pont.traiter, m):
                await ws.send(json.dumps(o, ensure_ascii=False))
            await ws.send('{"type":"pas"}')

    # Quand la page se recharge, l'ancienne connexion peut encore envoyer quelques images pendant que la nouvelle
    # commence. Leurs horloges diffèrent : la chaîne rouvrait un épisode à chaque alternance, depuis deux fils à la
    # fois, et écrivait dans des journaux déjà fermés (« I/O operation on closed file »), ce qui coupait la connexion
    # en boucle. Désormais une seule image à la fois, et seule la connexion la plus récente est traitée.
    verrou = threading.Lock()
    courante = {"ws": None}

    def traiter_seul(m):
        with verrou:
            try:
                return pont.traiter(m)
            except Exception:
                traceback.print_exc()
                print("erreur sur une image : la chaîne repart d'un épisode neuf", flush=True)
                try:
                    pont.nouvel_episode()
                except Exception:
                    traceback.print_exc()
                return []

    async def connexion(ws):
        if args.campagne:
            return await connexion_campagne(ws)
        print("simulateur connecté", flush=True)
        courante["ws"] = ws
        derniere = {"m": None}
        nouvelle = asyncio.Event()
        fini = asyncio.Event()

        async def lire():
            try:
                async for m in ws:
                    if not isinstance(m, str) and courante["ws"] is ws:
                        derniere["m"] = m  # on ne garde que la plus récente : la chaîne ne prend jamais de retard
                        nouvelle.set()
            except websockets.ConnectionClosed:
                pass  # page rechargée ou fermée sans fermer la connexion : rien à signaler
            finally:
                fini.set()
                nouvelle.set()

        async def traiter():
            boucle = asyncio.get_running_loop()
            while not fini.is_set():
                await nouvelle.wait()
                nouvelle.clear()
                m, derniere["m"] = derniere["m"], None
                if m is None or courante["ws"] is not ws:
                    continue
                for o in await boucle.run_in_executor(None, traiter_seul, m):
                    try:
                        await ws.send(json.dumps(o, ensure_ascii=False))
                    except Exception:
                        return

        await asyncio.gather(lire(), traiter())
        print("simulateur déconnecté", flush=True)

    async with websockets.serve(connexion, args.host, args.port, max_size=64 * 1024 * 1024):
        print(f"chaîne IA prête, en attente du simulateur sur ws://{args.host}:{args.port}", flush=True)
        try:
            await arret      # en campagne : jusqu'au dernier épisode ; sinon jusqu'à Ctrl+C
        finally:
            if not args.campagne:
                with verrou:
                    pont.cloturer()


def main():
    ap = argparse.ArgumentParser(description="Chaîne IA Cerema branchée sur le simulateur")
    ap.add_argument("--depot", type=Path, default=DEPOT,
                    help="copie du dépôt qui contient ia/chaine et ia/suivi (par défaut, celle-ci)")
    ap.add_argument("--detecteur", default="best4_2",
                    help="best4_2 (défaut, modèle de Guillaume), best4, yolo11n (COCO, celui de l'IMX500) ou un fichier .pt")
    ap.add_argument("--double-lecture", action="store_true", help="réexaminer les boîtes faibles en 1024 px")
    ap.add_argument("--appareil", default="auto",
                    help="où tourne le détecteur : auto (carte graphique NVIDIA ou Apple si elle existe), cpu, mps, cuda:0")
    ap.add_argument("--reseau-type", default="dinov2", choices=["dinov2", "dinov3"])
    ap.add_argument("--fils", type=int, default=None, help="fils d'ONNX Runtime")
    ap.add_argument("--station", help="adresse de la station sol, par exemple http://localhost:8000")
    ap.add_argument("--campagne", metavar="DOSSIER",
                    help="mode campagne (simulateur ouvert avec ?campagne=1) : résultats par épisode dans DOSSIER, "
                         "arrêt après le dernier épisode")
    ap.add_argument("--journal-par-patrouille", action="store_true",
                    help="un dossier de journaux par patrouille (page rechargée) dans bridge/runs/patrouille/")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()
    args.depot = args.depot.expanduser().resolve()
    if not (args.depot / "ia" / "chaine").is_dir():
        sys.exit(f"ia/chaine introuvable dans {args.depot} : donner avec --depot une copie du dépôt à jour de main")
    preparer_chemins(args.depot)
    try:
        asyncio.run(servir(args))
    except KeyboardInterrupt:
        print("\narrêt", flush=True)


if __name__ == "__main__":
    main()
