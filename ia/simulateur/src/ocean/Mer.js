import { atmoParsGLSL } from '../sky/atmosphereGLSL.js';
import { cloudParsGLSL } from '../sky/cloudsGLSL.js';
import { impacts } from '../fx/Averse.js';

export const mer = /* glsl */ `
precision highp sampler3D;
${atmoParsGLSL}
${cloudParsGLSL}
uniform sampler2D uDisp0, uDisp1, uDisp2, uDeriv0, uDeriv1, uDeriv2;
uniform sampler2D uSlope21, uSlope22, uWake, uEnvMap, uMiroir;
uniform mat4 uProjectionMer;
uniform vec3 uL, uSunColor, uWakeRect;
uniform vec2 uVent;
uniform float uTime, uSeaLevel, uSubVar, uRain;
uniform vec3 uShipShadow[8];
uniform vec4 uShipShadowDir[8];
uniform int uShipShadowCount;
varying vec3 vWorld;
varying vec2 vXZ;
varying float vDepth, vBrisant;
varying vec2 vPente;

float alea(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031,.11369,.13787));
  a += dot(a, a.yzx + 19.19);
  return fract((a.x + a.y) * a.z);
}
float bruit(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(alea(i),alea(i+vec2(1,0)),f.x),mix(alea(i+vec2(0,1)),alea(i+1.),f.x),f.y);
}
${impacts}

vec3 ciel(vec3 r, float flou) {
  vec2 uv = vec2(atan(r.z,r.x) / (2.*PI), asin(clamp(r.y,0.,1.))/PI) + .5;
  return textureLod(uEnvMap,uv,flou).rgb;
}

// Fresnel exact d'une interface air/eau non polarisée (indice 1,34).
float fresnelMer(float c) {
  float g = sqrt(.7956 + c*c);
  float a = (g-c)/(g+c), b = (c*(g+c)-1.)/(c*(g-c)+1.);
  return .5*a*a*(1.+b*b);
}

// Répartition des facettes selon la pente du vent, atténuée à l'incidence rasante.
float scintillement(vec3 v, vec3 n, vec3 l, vec2 variance) {
  vec3 h = normalize(v+l);
  vec3 t = normalize(cross(n,vec3(uVent.y,0.,-uVent.x)));
  float nh = max(.01,dot(n,h));
  vec2 pente = vec2(dot(h,t),dot(h,cross(n,t)))/nh;
  float densite = exp(-.5 * dot(pente*pente,1./variance)) /
    (2.*PI * sqrt(variance.x*variance.y) * nh*nh*nh*nh);
  float nv = max(.001,dot(v,n)), nl = max(0.,dot(l,n));
  float k = .45 * sqrt(variance.x+variance.y);
  return fresnelMer(max(0.,dot(v,h))) * densite * nl /
    (4.*(nv+k)*(nl+k)) * smoothstep(-.012,.025,l.y);
}

void main() {
  vec3 v = normalize(cameraPosition-vWorld);
  float distanceVue = length(cameraPosition-vWorld);
  float pixel = length(fwidth(vXZ));
  float profondeur = smoothstep(-.5,5.,vDepth);
  vec2 a = vXZ/uL.x, b = vXZ/uL.y, c = vXZ/uL.z;
  vec4 da = texture(uDeriv0,a), db = texture(uDeriv1,b), dc = texture(uDeriv2,c);
  vec4 sa = vec4(da.xy*da.xy,0.,0.), sb = texture(uSlope21,b), sc = texture(uSlope22,c);
  vec4 deplacement = texture(uDisp1,b);
  vec4 grand = texture(uDisp0,a), fin = texture(uDisp2,c);
  vec4 derive = (da+db+dc) * mix(.1,1.,profondeur);
  float croisee = (sa.z+sb.z+sc.z)*profondeur;
  float compression = (1.+derive.z)*(1.+derive.w)-croisee*croisee;
  vec2 pente = (derive.xy * (1.+derive.wz) - derive.yx*croisee) / max(.38,compression);
  pente += vPente;
  vec2 residu = max(vec2(0.),sa.xy+sb.xy+sc.xy-da.xy*da.xy-db.xy*db.xy-dc.xy*dc.xy);
  // Les petites rides sont advectées par la houle. Les risées créent des plaques
  // plus ou moins réfléchissantes et les fréquences sous le pixel passent en variance.
  vec2 surface = vXZ + .35*deplacement.xz;
  vec2 ris = surface - uVent * (uTime*.68);
  float risee = bruit(vec2(dot(ris,uVent)*.055,dot(ris,vec2(-uVent.y,uVent.x))*.19));
  float force = smoothstep(.0012,.011,uSubVar);
  float rides = (.26+1.02*force)*(.33+1.2*risee);
  mat2 tour = mat2(.6,.8,-.8,.6);
  vec2 ridules = texture(uDeriv2, tour*(surface-uVent*.21*uTime)/3.83).xy * tour;
  ridules += .51 * (texture(uDeriv2, transpose(tour)*(surface-uVent*.13*uTime)/1.07).xy * transpose(tour));
  // Rides capillaires courtes. L'anisotropie suit le vent et les petites
  // longueurs d'onde non résolues élargissent le reflet au lieu de scintiller.
  mat2 vent = mat2(uVent,vec2(-uVent.y,uVent.x));
  // Les crêtes accélèrent localement les rides et changent leur orientation.
  vec2 ventUV = transpose(vent)*(surface + .29*fin.xz + .082*pente) - vec2(.24*uTime,0.);
  float filtre = smoothstep(.004,.045,pixel);
  vec2 fines = texture(uDeriv2,ventUV*vec2(2.31,1.15)).xy;
  float amplitude = (.19+.48*force)*(.16+1.54*risee);
  pente += vent*(fines*vec2(1.,.53))*amplitude*(1.-filtre);
  pente += rides * ridules * (1.-smoothstep(.025,.35,pixel));
  vec2 uv = (vWorld.xz-uWakeRect.xy)/uWakeRect.z;
  vec4 trace = texture(uWake,clamp(uv,0.,1.))*(1.-smoothstep(.415,.5,max(abs(uv.x-.5),abs(uv.y-.5))));
  pente = pente*(1.-.32*min(trace.a,1.)) + trace.gb*.85;
  vec3 pluie = vec3(0.);
  if (uRain>.001 && distanceVue<32.) {
    pluie = cercles(surface,uTime,uRain,pixel)*(1.-smoothstep(9.,32.,distanceVue));
    pente += pluie.xy;
  }
  float rugosite = .00022 + uSubVar*(.075 + .24*risee + .24*smoothstep(.02,.35,pixel)) + .0022*uRain + .003*min(1.,trace.r);
  rugosite += .003*amplitude*amplitude*filtre;
  vec2 variance = residu + rugosite * vec2(1.2,.8);
  vec3 n = normalize(vec3(-pente.x,1.,-pente.y));
  n = normalize(n + v*max(0.,.015-dot(n,v)));
  float nv = clamp(dot(n,v),.001,1.);
  float sigma = sqrt(variance.x+variance.y);
  float F = fresnelMer(min(1.,nv+.46*sigma*(1.-nv)));
  vec3 r = reflect(-v,n);
  r.y = abs(r.y);
  vec3 reflet = ciel(r,clamp(log2(95.*sigma),.4,6.4));
  // Projection à la hauteur de marée. Les vagues fragmentent la silhouette
  // réfléchie. La composante alpha représente la couverture des objets opaques.
  vec4 proj = uProjectionMer * vec4(vWorld.x,uSeaLevel,vWorld.z,1.);
  vec2 st = .5+.5*proj.xy/max(.01,proj.w);
  vec3 dev = mat3(viewMatrix)*vec3(n.x,0.,n.z);
  st += vec2(dev.x*.17,dev.z*.36) * mix(.32,1.,smoothstep(.3,8.,distanceVue));
  float bord = max(abs(st.x-.5),abs(st.y-.5));
  vec4 objet = textureLod(uMiroir,clamp(st,0.,1.),clamp(log2(1.+sigma*20.+pixel*.2),0.,4.));
  objet *= 1.-smoothstep(.455,.5,bord);
  reflet = reflet*(1.-objet.a)+objet.rgb;

  vec3 l = uSunDir;
  float contact = 1., ombre = 1., lisiere = 0.;
  for(int i=0;i<8;i++) {
    if(i>=uShipShadowCount) break;
    vec3 bateau = uShipShadow[i];
    vec4 axe = uShipShadowDir[i];
    mat2 repere = mat2(axe.x,-axe.y,axe.y,axe.x);
    vec2 q = repere*(vWorld.xz-bateau.xy)/max(axe.zw,vec2(.2));
    vec2 s = repere*(-l.xz* bateau.z/max(l.y,.09))/max(axe.zw,vec2(.2));
    float e = length(q-s*clamp(dot(q,s)/max(dot(s,s),.001),0.,1.));
    ombre *= .19+.81*smoothstep(.68,1.14,e);
    // Eau brassée au passage de la houle contre le flanc, même à l'arrêt.
    float coque = length(q);
    contact *= .30+.70*smoothstep(.72,1.72,coque);
    if (coque < 1.65) {
      float ligne = 1.-smoothstep(.0,.32,abs(coque-.98));
      lisiere = max(lisiere, ligne*smoothstep(.015,.23,vWorld.y-uSeaLevel+.32*fin.y));
    }
  }
  vec3 soleil = uSunColor*cloudShadowAt(vWorld)*ombre;
  vec3 diffus = ciel(vec3(0.,1.,0.),6.) * (.86+.14*n.y);
  vec3 incident = diffus + soleil * max(l.y,0.)/PI;
  float h = vWorld.y-uSeaLevel;
  float crete = smoothstep(-.12,.65,h)*(.22+.78*smoothstep(.02,.48,1.-compression));
  float transmission = pow(max(0.,dot(-v,l)),4.)*crete;
  vec3 teinte = mix(vec3(.048,.108,.083),vec3(.006,.039,.048),1.-exp(-.31*max(0.,vDepth)));
  // Variation de la lumière diffusée entre les creux et le dos des vagues.
  float epaisseur = clamp(.86+h*.63+.32*dot(n.xz,l.xz),.38,1.46);
  vec3 volume = teinte*incident*epaisseur;
  volume += vec3(.002,.026,.022)*incident*max(0.,1.-compression)*(.32+.68*nv);
  volume += vec3(.012,.155,.112)*(soleil/PI*transmission+diffus*.29*crete);
  // Le fond n'est visible que dans les premiers mètres. Atténuation
  // spectrale sur le trajet solaire descendant et le trajet réfracté.
  if(vDepth<5.) {
    vec2 fond = vXZ+(.24*n.xz-.11*v.xz)*max(vDepth,0.);
    float grain = bruit(fond*3.)*.52+bruit(fond*13.)*.25+bruit(fond*.66)*.23;
    float sable = smoothstep(1165.,1230.,-vXZ.y)*(1.-smoothstep(-270.,-210.,vXZ.x));
    vec3 roche = mix(vec3(.074,.071,.032),vec3(.42,.34,.21),sable);
    vec3 transmissionFond = exp(-vec3(1.38,.68,.59)*max(vDepth,0.)*(1.3-.34*nv));
    volume = mix(volume,roche*incident*(.42+1.08*grain),transmissionFond*(1.-smoothstep(3.,5.,vDepth)));
  }
  vec3 couleur = mix(volume*contact,reflet,F)+soleil*scintillement(v,n,l,variance)*(1.-objet.a);

  // L'écume se déchire en filaments et s'étire dans le sens du vent.
  float mousse = max(max(grand.w,deplacement.w),fin.w*.67);
  float fracture = (1.-smoothstep(.22,.52,compression)) * smoothstep(.18,.85,force);
  float front=vDepth+.12*bruit(surface*1.5)+h*.6;
  float ressac=.5+.5*cos(front*6.+uTime*1.54+bruit(surface*.41)*3.);
  float rivage=(1.-smoothstep(.03,1.35,front))*(.21+.87*ressac)*(.44+.78*force);
  float densite = max(max(mousse*.86,fracture),max(rivage,min(.94,trace.r*1.12+vBrisant*.77)));
  densite = max(densite,.50*lisiere);
  float ecume = 0.;
  if (densite>.015) {
    vec2 p = surface + fin.xz + .17*uVent*uTime;
    p -= uVent * dot(p,uVent)*.27;
    // Les filaments suivent les courants de retour et les rides du sillage.
    p += .26*trace.gb + .11*deplacement.xz;
    float amas = bruit(p*1.9);
    float bulles = abs(bruit(p*8.6+amas)*2.-1.);
    float fil = abs(bruit(p*22.+bulles)*2.-1.);
    float motif = .5*amas+.35*bulles+.26*fil;
    if (trace.r>.015) {
      // Dans le sillage, les bulles fines brisent les plaques d'écume.
      float grain = bruit(p*67. + fil);
      motif += .29*(grain-.42)*(1.-smoothstep(.006,.026,pixel));
    }
    float detail = 1.-smoothstep(.03,.38,pixel);
    ecume = mix(densite*.76,smoothstep(motif-.18,motif+.24,densite),detail)*smoothstep(.035,.26,densite);
  }
  // L'eau aérée sous les traînées reste laiteuse après la rupture des bulles.
  float bullage = smoothstep(.025,.73,trace.r)*(.32+.68*nv);
  couleur = mix(couleur,incident*vec3(.21,.39,.39),.37*bullage);
  vec3 blanc = vec3(.82,.89,.92)*(diffus+soleil*max(dot(l,n),0.)/PI);
  couleur = mix(couleur,blanc,clamp(ecume*.94+pluie.z,0.,1.));
  gl_FragColor = vec4(clamp(applyAerial(couleur,vWorld-cameraPosition),0.,30000.),1.);
}
`;
