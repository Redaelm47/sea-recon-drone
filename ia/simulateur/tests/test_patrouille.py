"""Tests hors réseau, sans poids IA ni accès aux données du scénario."""
import math
import unittest
from types import SimpleNamespace

from bridge.chaine_cerema import compenser_rotation, double_lecture


class Patrouille(unittest.TestCase):
    def setUp(self):
        self.piste = SimpleNamespace(boite=(450, 225, 100, 50), vue=3.)
        self.faible = (*self.piste.boite, .36)
        self.sure = (*self.piste.boite, .78)

    def lectures(self, boites, details, t=3.1):
        a = SimpleNamespace(confiance=.55, detecter=lambda _: list(boites))
        b = SimpleNamespace(detecter=lambda _: list(details))
        return double_lecture(None, a, b, [self.piste], t)

    def test_confirmation_seulement_si_concordance(self):
        loin = (100, 200, 80, 40, .9)
        self.assertEqual(self.lectures([self.faible], [loin]), [self.faible])
        self.assertEqual(self.lectures([self.faible], [loin, self.sure]), [self.sure])
        self.assertEqual(self.lectures([self.faible], [self.sure], t=4.), [self.faible])
        self.assertEqual(self.lectures([], [self.sure]), [])
        self.assertEqual(self.lectures([self.sure], [loin]), [self.sure])
        self.assertEqual(self.lectures([self.faible]*2, [self.sure]).count(self.sure), 1)

    def test_virage(self):
        pistes = [self.piste]
        def tourner(angle, precedent):
            q = [0, -math.sin(angle/2), 0, math.cos(angle/2)]
            meta = dict(camera=dict(quaternion=q), intrinsics=dict(fx=750, cx=500), width=1000)
            return compenser_rotation(meta, precedent, pistes)

        cap, virage = tourner(.05, 2*math.pi-.05)
        self.assertTrue(virage)
        self.assertAlmostEqual(pistes[0].boite[0], 450-750*math.tan(.1))
        tourner(math.pi/2, cap)
        self.assertEqual(pistes, [])
