"""Construit la tuile locale du Dellec (IGN Géoplateforme, Licence Ouverte 2.0).
Depuis ia/simulateur : python3 tools/dellec.py --telecharger puis python3 tools/dellec.py
Dépendances : numpy, scipy et Pillow. Cache brut ignoré par Git.
"""
import json
import subprocess
import sys
import time
from urllib.parse import urlencode

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from geo import CACHE, OUT, Grid

CACHE_LOCAL = CACHE / 'dellec'
ZONE = Grid('dellec', -1070, 130, 420, 1620, .5)
CARTE = ZONE.with_res(.2)


def charger(nom, couche, grille, nb, photo=False):
    for j in range(nb):
        for i in range(nb):
            w, h = grille.width // nb, grille.height // nb
            emprise = grille.window_lonlat(j*h, (j+1)*h, i*w, (i+1)*w)
            params = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap',
                          LAYERS=couche, STYLES='', CRS='CRS:84',
                          BBOX=','.join(f'{v:.10f}' for v in emprise), WIDTH=w, HEIGHT=h,
                          FORMAT='image/png' if photo else 'image/x-bil;bits=32')
            url = 'https://data.geopf.fr/wms-r/wms?' + urlencode(params)
            path = CACHE_LOCAL / f'{nom}_{j}_{i}'
            if path.exists():
                continue
            tmp = path.with_suffix('.part')
            print(path.name,flush=True)
            subprocess.run(['curl','-fsSL','--retry','3','--max-time','120',url,'-o',str(tmp)],check=True)
            if photo:
                with Image.open(tmp) as img:
                    assert img.size == (w,h)
                    img.verify()
            elif tmp.stat().st_size != w*h*4:
                raise ValueError(tmp.read_bytes()[:500])
            tmp.replace(path)
            time.sleep(.6)


def telecharger():
    CACHE_LOCAL.mkdir(parents=True,exist_ok=True)
    for nom in ('MNT','MNS'):
        charger(nom, f'IGNF_LIDAR-HD_{nom}_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G',ZONE,1)
    charger('ortho','ORTHOIMAGERY.ORTHOPHOTOS',CARTE,3,True)


if __name__ == '__main__' and '--telecharger' in sys.argv:
    telecharger()


def bathymetrie(x,n):
    near = json.loads((OUT/'terrain.json').read_text())['layers']['demNear']
    relief = np.fromfile(OUT/near['file'],'<i2').reshape(near['height'],near['width'])*.1
    r = near['metresPerPixel']
    colonnes = (x-near['extent']['xWest'])/r-.5
    lignes = (near['extent']['nNorth']-n)/r-.5
    fond = ndi.map_coordinates(relief,np.meshgrid(lignes,colonnes,indexing='ij'),order=1)
    return fond


def corriger_mouillage(h, fond, x, n):
    # Retour isolé en pleine eau dans le MNT du mouillage. Le raccord de
    # l'estran l'étendrait artificiellement sur un diamètre de 76 mètres.
    d = np.hypot(x+285, n[:,None]-1034)
    t = np.clip((d-38)/8,0,1)
    return fond+(h-fond)*t*t*(3-2*t)


def construire():
    import gzip

    def lire(nom):
        a = np.fromfile(CACHE_LOCAL / (nom+'_0_0'), '<f4').reshape(ZONE.height,ZONE.width)
        if not np.all(np.isfinite(a) & (a > -50) & (a < 180)):
            raise ValueError(f'Couverture incomplète du {nom}')
        return a

    sol, surface = lire('MNT'), lire('MNS')
    photo = Image.new('RGB',(CARTE.width,CARTE.height))
    for j in range(3):
        for i in range(3):
            with Image.open(CACHE_LOCAL / f'ortho_{j}_{i}') as tile:
                photo.paste(tile,(2000*i,2000*j))
    couleur = np.asarray(photo.resize(sol.shape,Image.Resampling.BOX),dtype=np.float32)
    photo.save(OUT/'dellec.jpg',quality=92,subsampling=0,optimize=True)
    del photo
    x = (np.arange(ZONE.width,dtype=np.float32)+.5)*ZONE.res+ZONE.xWest
    n = ZONE.nNorth-(np.arange(ZONE.height,dtype=np.float32)+.5)*ZONE.res
    # Le MNT extrapole la surface de la mer. Raccord sous l'estran aux fonds de la rade.
    fond = bathymetrie(x,n)
    distance = ndi.distance_transform_edt(sol < .1)*ZONE.res
    eau = np.clip((distance-2)/36,0,1)
    eau = eau*eau*(3-2*eau)
    h = sol + eau*(np.minimum(fond,-1.2)-sol)
    h = corriger_mouillage(h,fond,x,n)
    # Conserver le bâti aux toitures planes, sans transformer la canopée en talus.
    hauteur = np.clip(surface-sol,0,36)
    lisse = ndi.uniform_filter(hauteur,7)
    rug = np.sqrt(np.maximum(ndi.uniform_filter(hauteur**2,7)-lisse**2,0))
    rouge,vert,bleu = couleur.transpose(2,0,1)
    bati = (rug<.46)&(hauteur>2.6)&(vert<rouge*1.07)&(sol>4)
    bati = ndi.binary_dilation(ndi.binary_opening(bati,iterations=2),iterations=3)
    h = np.where(bati,surface,h)
    # Dalle de béton. Profil relevé le long de la rampe et largeur estimée sur l'orthophoto.
    axe = n[:,None]-(1016.9-.085*(x+515))
    rampe = (np.abs(axe)<2.05)&(x>-515)&(x<-443)
    h = np.where(rampe,5.23-.0915*(x+515),h)
    # La frange de raccord a la même altitude côté CPU, rendu et vagues.
    bord = np.minimum(np.minimum(x-ZONE.xWest,ZONE.xEast-x),np.minimum(n-ZONE.nSouth,ZONE.nNorth-n)[:,None])
    poids = np.clip(bord/44,0,1)
    h = fond+(h-fond)*poids*poids*(3.-2.*poids)
    with gzip.GzipFile(OUT/'dellec.bin.gz','wb',compresslevel=6,mtime=0) as f:
        f.write(np.rint(h*100).astype('<i2').tobytes())

    # Positions, hauteurs et teintes des bouquets de végétation. L'espèce n'est pas mesurée.
    rng = np.random.default_rng(20261216)
    plantes = []
    canopee = ndi.gaussian_filter(hauteur,1.35)
    zone = (sol>1.8)&(bord>23)&~bati&(n[:,None]<1390)&(np.abs(axe)>3.2)
    for mini,maxi,pas in [(4.2,36,9),(.8,4.2,6)]:
        for j in range(0,len(n)-pas,pas):
            for i in range(0,len(x)-pas,pas):
                q = canopee[j:j+pas,i:i+pas]
                v,u = np.unravel_index(q.argmax(),q.shape)
                y,z = j+v,i+u
                taille = canopee[y,z]
                if not zone[y,z] or not mini <= taille < maxi or (taille<4.2 and vert[y,z]<rouge[y,z]*.93):
                    continue
                if taille<4.2 and rng.random()>.48:
                    continue
                plantes.append([float(x[z]),float(-n[y]),round(float(taille),2),
                               round(float(np.clip((vert[y,z]-45)/85,0,1)),2)])
    # Blocs rocheux limités à l'estran accidenté. Les galets individuels sont synthétiques.
    pente = np.hypot(*np.gradient(sol,.5))
    candidats = (sol>-.55)&(sol<7)&(pente>.33)&(bord>30)&~rampe&(hauteur<1.6)&(n[:,None]<1350)
    candidats &= (np.abs(axe)>3.5)|(x<-520)|(x>-440)
    jj,ii = np.nonzero(candidats)
    choix = rng.choice(len(jj),min(len(jj),4400),replace=False)
    blocs = [[float(x[i]),float(-n[j]),round(float(min(1.7,.16+.52*pente[j,i])),2)] for j,i in zip(jj[choix],ii[choix])]
    extent = dict(xWest=ZONE.xWest,xEast=ZONE.xEast,nSouth=ZONE.nSouth,nNorth=ZONE.nNorth)
    meta = dict(source='IGN Géoplateforme, LiDAR HD MNT/MNS et ORTHOIMAGERY.ORTHOPHOTOS, Licence Ouverte 2.0',
                dem=dict(file='dellec.bin.gz',extent=extent,width=ZONE.width,height=ZONE.height,diviseur=100,metresPerPixel=.5),
                ortho=dict(file='dellec.jpg',width=CARTE.width,height=CARTE.height,metresPerPixel=.2),
                plantes=plantes,blocs=blocs)
    (OUT/'dellec.json').write_text(json.dumps(meta,separators=(',',':'),ensure_ascii=False))
    print(len(plantes),'bouquets et',len(blocs),'blocs')


if __name__ == '__main__' and '--telecharger' not in sys.argv:
    construire()
