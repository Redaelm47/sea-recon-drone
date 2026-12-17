// Le déplacement optique dérive de la forme de chaque perle. Les filets
// suivent une trajectoire irrégulière et dégagent la buée derrière eux.
export const dome = /* glsl */ `
vec3 perles(vec2 p,float t,float densite) {
  vec2 i = floor(p);
  float horloge = t + wh(i);
  vec2 id = i + floor(horloge)*19.51;
  vec2 q = fract(p)-.5 + (vec2(wh(id+7.),wh(id+11.))-.5)*.51;
  float age = fract(horloge);
  float rayon = .055+.15*pow(wh(id+41.),2.);
  q.y += age*rayon*.23;
  q /= vec2(rayon,rayon*1.14);
  float r = length(q);
  float voile = (1.-smoothstep(.56,1.26,r))*step(wh(id+29.),densite)
    *smoothstep(0.,.04,age)*(1.-smoothstep(.72,1.,age));
  return vec3(-q*rayon*.21,voile);
}
vec4 filet(vec2 p,float t,float densite) {
  float voie = floor(p.x);
  float horloge = t*(.25+.29*wh(vec2(voie,9.)))+wh(vec2(voie,13.));
  float age = fract(horloge);
  vec2 id = vec2(voie,floor(horloge));
  float present = step(wh(id+21.),densite);
  float y = 1.09-1.23*pow(age,1.42)+.018*sin(19.*age);
  float x = fract(p.x)-.5+.39*(wh(id+31.)-.5)+.058*sin(p.y*19.+voie)+.018*sin(p.y*63.);
  float dy = p.y-y;
  vec2 q = vec2(x*8.,dy*42.);
  float bord = length(q*vec2(1.+.25*clamp(q.y,0.,1.),1.));
  float tete = present*(1.-smoothstep(.65,1.24,bord));
  float sillage = present*smoothstep(-.01,.04,dy)*(1.-smoothstep(.04,.37,dy))
    *(1.-smoothstep(.018,.1,abs(x)))*(1.-smoothstep(.88,1.,age));
  return vec4(-q*.048,tete,sillage);
}
`;
