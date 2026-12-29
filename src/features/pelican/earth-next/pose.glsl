attribute vec4 _CONTACT;
varying float tintSeed;
mat2 swivel(float a){
 float c=cos(a),s=sin(a);
 return mat2(c,s,-s,c);
}
vec3 pose(vec3 v, float tag, vec3 anchor){
 float seed=fract(dot(anchor,vec3(.137,.231,.381)));
 tintSeed=seed;
 float t=seconds+seed*43.;
 #ifdef NATIVEPETAL
 float phase=fract(t*(.095+.048*seed));
 v*=1.41;
 v.xy=swivel(t*2.1)*v.xy;
 v.xz=swivel(t*1.3)*v.xz;
 v*=smoothstep(0.,.105,phase)*smoothstep(0.,.128,1.-phase);
 v+=vec3(.78*sin(t*1.12)+.66*phase,7.7*(1.-phase),.48*cos(t*1.84)+.64*sin(t*.62));
 #elif defined(NATIVEBUTTERFLY)
 v*=1.14;
 if(tag>6.5)v.zy=swivel(sign(v.z)*(.4+.81*sin(t*(27.+seed*6.))))*v.zy;
 v.xz=swivel(.9*sin(t*1.57))*v.xz;
 v+=vec3(.65*sin(t*1.47),.23*sin(t*3.1)+.096*sin(t*5.),.57*sin(t*2.27));
 #else
 float nod=smoothstep(-.42,.52,cos(t*(.54+.19*seed)));
 float glance=sin(t*1.1)*.21+sin(t*.47)*.18;
 if(tag>.5&&tag<4.5){
 float dy=tag<1.5?_CONTACT.x:tag<2.5?_CONTACT.y:tag<3.5?_CONTACT.z:_CONTACT.w;
 v.y+=dy*(1.-smoothstep(.09,.38,v.y));
 }else if(abs(tag-5.)<.5||tag>7.5){
 vec3 pivot=vec3(0.);
 float angle=0.,look=glance,bank=.047*cos(t*1.28);
 #ifdef NATIVESHEEP
 pivot=vec3(.393,.77,0.);
 float uphill=(_CONTACT.z+_CONTACT.w-_CONTACT.x-_CONTACT.y)*.69;
 angle=-nod*(1.09+.061*sin(t*3.3));

 v.x+=.25*nod;
 look*=1.-.87*nod;
 #elif defined(NATIVEDEER)
 pivot=vec3(.391,.941,0.);
 float incline=(_CONTACT.z+_CONTACT.w-_CONTACT.x-_CONTACT.y)*.575;
 angle=-nod*(1.75+.034*sin(2.41*t)-incline*1.12);
 if(tag>7.5){
  vec2 neck=vec2(.695,1.568);
  v.xy=swivel(.73*nod)*(v.xy-neck)+neck;
 }
 look*=1.-.84*nod;
 #elif defined(NATIVEFOX)
 pivot=vec3(.219,.458,0.);
 angle=.13*sin(t*1.24)-.34*nod;
 look*=1.29;bank*=3.6;
 #elif defined(NATIVEPELICAN)
 pivot=vec3(.118,.772,0.);
 angle=.037*sin(t*2.18)-.22*nod;
 bank=.19*sin(t*1.19)*nod;
 look*=1.38;
 #elif defined(NATIVEEGRET)
 pivot=vec3(.134,.781,0.);
 angle=-nod*(1.54+.034*cos(t*3.24));
 look*=.39;
 #endif
 v-=pivot;
 v.yz=swivel(bank)*v.yz;
 v.xy=swivel(angle)*v.xy;
 v.xz=swivel(look)*v.xz;
 v+=pivot;
 #ifdef NATIVESHEEP
 v.y+=nod*(.016+uphill*1.15);
 #endif
 }else if(abs(tag-6.)<.5){
 v.z+=sin(t*1.88)*.215*smoothstep(.32,.98,-v.x);
 }else if(tag>6.5){
 v.z+=sign(v.z)*.119*smoothstep(.72,1.,sin(t*1.34))*smoothstep(.09,.62,-v.x);
 }
 #endif
 return v;
}
