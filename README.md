# USV-IA

An autonomous surface drone that spots ships, identifies them and alerts the shore. Student project, IMT Atlantique × Cerema, 2026-2027.

**[▶ Play in your browser](https://redaelm47.github.io/sea-recon-drone/)**: the 3D simulator of the drone camera, nothing to install.

<p align="center">
  <img src="docs/media/simulateur-patrouille.gif" width="520" alt="The onboard AI chain drives the drone in the 3D simulator: patrol in a gale, approach, registration BR 521347 read">
</p>

A small catamaran patrols the Brest Goulet. Its camera finds a ship; the drone tracks it, identifies its type, moves closer to read the registration number and sends an alert to the ground station. Every decision is taken on board, on a Raspberry Pi 4 with an IMX500 AI camera.

## How it works

```
IMX500 camera ──► tracking ──► decision and experts ──► alert ──► ground station
```

| Folder | Role |
|---|---|
| [`ia/suivi`](ia/suivi) | camera, detection, tracking: one stable ID per ship |
| [`ia/chaine`](ia/chaine) | a rule-based decider runs one expert at a time: image quality, ship type, registration (OCR), approach, re-identification |
| [`ia/embarque`](ia/embarque) | tracking and decision together, as they run on the Raspberry Pi |
| [`station_sol`](station_sol) | ground station: receives the drone's messages, shows its status, the alerts and a ship registry |
| [`ia/simulateur`](ia/simulateur) | 3D simulator of the Brest Goulet, streamed to the AI chain to test it end to end |
| [`ia/detection`](ia/detection) | detector training and degradation tests |
| [`ia/raspberry_pi`](ia/raspberry_pi) | deployment and setup of the Pi |
| [`docs`](docs) | architecture and message contracts (PDF) |

Message formats between the parts: [`ia/INTERFACES.md`](ia/INTERFACES.md). Each folder has its own README, in French. Coding agents: [`AGENTS.md`](AGENTS.md).

## Quick start

```bash
# Simulator with the onboard AI chain (Node.js 20.19+, Python 3.10+)
cd ia/simulateur && npm ci && python3 lancer.py

# Ground station, Python standard library only: http://localhost:8000
cd station_sol && python3 serveur.py
cd station_sol && python3 rejouer.py        # in a second terminal: replay a demo mission

# Onboard chain, from ia/
pip install -r chaine/requirements.txt
python3 -m chaine                           # simulated scenario, no model needed
```

Installing the AI chain, keys, scenarios and the simulator protocol: [`ia/simulateur/README.md`](ia/simulateur/README.md).

## Team

Onboard vision: Guillaume Leroy (project lead), Reda El Mekkaoui (client contact), Adam-Sabri Hlaoua. Platform: Ewen Gourmelen, Rana Brini, Selma Ben-Abdelkader.

Client: Antoine Douchin, Cerema. School supervisor: Matthieu Arzel, IMT Atlantique.

## License

[MIT](LICENSE) for our code. Third-party files keep their own licenses: YOLO11 weights and the `best4` detectors trained from them (Ultralytics, AGPL-3.0), OCR models (PaddleOCR, Apache 2.0), 3D ship models, terrain and bathymetry (see [`ia/simulateur/CREDITS.md`](ia/simulateur/CREDITS.md)).
