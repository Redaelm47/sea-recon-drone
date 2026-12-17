#!/usr/bin/env python3
"""Lance le simulateur Iroise et la chaîne IA du dépôt en une seule commande.

Depuis ia/simulateur :

    python3 lancer.py                       # patrouille de démonstration (mer forte, deux chalutiers), avec la chaîne IA
    python3 lancer.py --scenario large      # « En mer d'Iroise » : navigation au couchant, caméra sur tribord, avec l'IA
    python3 lancer.py --sans-ia             # le simulateur seul, sans détection
    npm run lancer                          # comme la première ligne ; npm run lancer -- --scenario large

Ce que fait le script :
  1. compile le simulateur (npm ci, puis npm run build) si dist/ manque ou si une source est plus récente ;
  2. sert dist/ sur 127.0.0.1, sur un port libre ;
  3. démarre la chaîne IA du dépôt (bridge/chaine_cerema.py) sur un autre port libre et attend qu'elle soit prête ;
  4. ouvre la page dans le navigateur (Chrome s'il est installé sur macOS), reliée à la chaîne.
Ctrl+C, ou fermer le terminal, arrête le serveur et la chaîne.

Python de la chaîne : --python, sinon la variable PYTHON, sinon .venv/bin/python à la racine du dépôt, sinon le Python
qui exécute ce script. Il lui faut les paquets de la chaîne (voir le README du simulateur). Le script lui-même n'utilise
que la bibliothèque standard. Si la chaîne ne démarre pas, le simulateur s'ouvre quand même, sans détection.
"""
from __future__ import annotations

import argparse
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ICI = Path(__file__).resolve().parent          # ia/simulateur
DEPOT = ICI.parents[1]                         # racine du dépôt
DIST = ICI / "dist"

# Réglages des scénarios de démonstration, repris des lanceurs utilisés pour la recette du 17/12/2026.
#   vue     : vue au chargement (chase = derrière le drone, en attendant Entrée ; onboard = caméra du drone)
#   cam     : taille de l'image envoyée à la chaîne (2048x1152 = 16:9 ; ecran = format de la fenêtre, ~1,2 Mpx)
#   chaine  : options de bridge/chaine_cerema.py
SCENARIOS = {
    "patrouille": {"vue": "chase", "cam": "2048x1152",
                   "chaine": ["--double-lecture", "--fils", "2", "--journal-par-patrouille"]},
    "large": {"vue": "onboard", "cam": "ecran", "chaine": ["--fils", "2"]},
}


class PageLocale(SimpleHTTPRequestHandler):
    """Sert dist/ sans journal ; toujours revalider, pour ne jamais garder une ancienne version après une compilation."""

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def sources_plus_recentes() -> bool:
    """Vrai si dist/ manque ou si une source du simulateur a changé depuis la dernière compilation."""
    index = DIST / "index.html"
    if not index.is_file():
        return True
    compile_le = index.stat().st_mtime
    fichiers = [ICI / "index.html", ICI / "package.json", ICI / "vite.config.js"]
    for dossier in (ICI / "src", ICI / "public"):
        fichiers.extend(p for p in dossier.rglob("*") if p.is_file())
    return any(p.stat().st_mtime > compile_le for p in fichiers if p.exists())


def compiler(forcer: bool) -> None:
    if not forcer and not sources_plus_recentes():
        return
    npm = shutil.which("npm")
    if npm is None:
        if (DIST / "index.html").is_file():
            print("npm introuvable : la version déjà compilée (dist/) est utilisée telle quelle.")
            return
        sys.exit("npm introuvable. Installer Node.js 20.19 ou plus récent (https://nodejs.org), puis relancer.")
    if not (ICI / "node_modules").is_dir():
        print("Installation des dépendances (npm ci)…", flush=True)
        subprocess.run([npm, "ci"], cwd=ICI, check=True)
    print("Compilation du simulateur (npm run build)…", flush=True)
    subprocess.run([npm, "run", "build"], cwd=ICI, check=True)


def python_de_la_chaine(choix: str | None) -> str:
    if choix:
        return choix
    if os.environ.get("PYTHON"):
        return os.environ["PYTHON"]
    for venv in (DEPOT / ".venv" / "bin" / "python", DEPOT / ".venv" / "Scripts" / "python.exe"):
        if venv.is_file():
            return str(venv)
    return sys.executable


def port_libre() -> int:
    with socket.socket() as sonde:
        sonde.bind(("127.0.0.1", 0))
        return sonde.getsockname()[1]


def demarrer_chaine(args, reglages: dict) -> tuple[subprocess.Popen | None, int]:
    """Démarre bridge/chaine_cerema.py ; rend le processus (None s'il n'a pas démarré) et son port."""
    port = port_libre()
    python = python_de_la_chaine(args.python)
    commande = [python, "-u", str(ICI / "bridge" / "chaine_cerema.py"), "--port", str(port), *reglages["chaine"]]
    if args.detecteur:
        commande += ["--detecteur", args.detecteur]
    if args.station:
        commande += ["--station", args.station]
    env = dict(os.environ)
    paquets = DEPOT / ".lanceur" / "paquets"   # paquets d'appoint (websockets…), ignoré par git, comme demo/
    if paquets.is_dir():
        env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(paquets), env.get("PYTHONPATH")]))
    print(f"Chargement de la chaîne IA ({python})…", flush=True)
    try:
        chaine = subprocess.Popen(commande, cwd=ICI, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  text=True, encoding="utf-8", errors="replace")
    except OSError as erreur:
        print(f"Chaîne IA impossible à lancer : {erreur}")
        return None, port
    prete = threading.Event()

    def recopier_le_journal():
        for ligne in chaine.stdout:
            print(ligne, end="", flush=True)
            if "chaîne IA prête" in ligne:
                prete.set()
        prete.set()

    threading.Thread(target=recopier_le_journal, daemon=True).start()
    prete.wait(args.attente)
    if chaine.poll() is not None:
        print("La chaîne IA s'est arrêtée (voir les lignes au-dessus). Le simulateur s'ouvre sans détection.")
        return None, port
    return chaine, port


def ouvrir(url: str) -> None:
    chrome = Path("/Applications/Google Chrome.app")
    if sys.platform == "darwin" and chrome.is_dir():
        subprocess.run(["open", "-a", str(chrome), url], check=False)
    else:
        webbrowser.open(url)


def arreter(chaine: subprocess.Popen | None) -> None:
    if chaine is None or chaine.poll() is not None:
        return
    chaine.terminate()
    try:
        chaine.wait(timeout=5)
    except subprocess.TimeoutExpired:
        chaine.kill()
        chaine.wait()


def main() -> None:
    ap = argparse.ArgumentParser(description="Simulateur Iroise et chaîne IA du dépôt, en une commande")
    ap.add_argument("--scenario", default="patrouille",
                    help="scénario de public/scenarios/ (patrouille par défaut, large, demo-tuteur, iroise, dellec…)")
    ap.add_argument("--sans-ia", action="store_true", help="ne pas démarrer la chaîne IA")
    ap.add_argument("--sans-navigateur", action="store_true", help="écrire l'adresse sans ouvrir de navigateur")
    ap.add_argument("--compiler", action="store_true", help="recompiler dist/ même si rien n'a changé")
    ap.add_argument("--python", help="Python de la chaîne IA (par défaut : $PYTHON, puis .venv à la racine du dépôt)")
    ap.add_argument("--detecteur", help="détecteur de la chaîne : best4_2 (défaut), best4, yolo11n ou un fichier .pt")
    ap.add_argument("--station", help="alimenter aussi la station sol, par exemple http://localhost:8000")
    ap.add_argument("--attente", type=float, default=90, help="secondes d'attente maximale de la chaîne IA (90)")
    args = ap.parse_args()

    if not (ICI / "public" / "scenarios" / f"{args.scenario}.json").is_file():
        sys.exit(f"Scénario introuvable : public/scenarios/{args.scenario}.json")
    compiler(args.compiler)

    def quitter(*_):
        raise SystemExit
    for nom in ("SIGTERM", "SIGHUP"):
        if hasattr(signal, nom):
            signal.signal(getattr(signal, nom), quitter)

    reglages = SCENARIOS.get(args.scenario, {"vue": "onboard", "cam": None, "chaine": []})
    chaine = None
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(PageLocale, directory=str(DIST))) as serveur:
        try:
            url = f"http://127.0.0.1:{serveur.server_port}/?scenario={args.scenario}&view={reglages['vue']}"
            if not args.sans_ia:
                chaine, port = demarrer_chaine(args, reglages)
                if chaine is not None:
                    url += f"&bridge=1&ws=ws://127.0.0.1:{port}"
                    if reglages["cam"]:
                        url += f"&cam={reglages['cam']}"
            print(url, flush=True)
            if args.scenario == "patrouille":
                print("Patrouille : C pour voir la route, Entrée pour lancer la mission, recharger la page pour recommencer.")
            print("Ctrl+C pour arrêter le serveur et la chaîne IA.", flush=True)
            if not args.sans_navigateur:
                ouvrir(url)
            serveur.serve_forever()
        except KeyboardInterrupt:
            print()
        finally:
            arreter(chaine)


if __name__ == "__main__":
    main()
