
#ifdef OCEAN
uniform sampler2D shelfDepth;
#endif
vec3 current(vec3 base){
 vec2 p=vSurvey.xz;
 float depth=base.r;
 float d=distance(cameraPosition,vSurvey);
 #ifdef OCEAN
 // The same ocean surface serves the mainland and the submerged reef skirts.
 float shelf=texture2D(shelfDepth,p/4096.+.5).r;
 float shoal=shelf+.115*(hazeNoise(p*.067)-.5)+.06*(hazeNoise(p*.19)-.5);
 float frostSea=smoothstep(900.,1100.,-p.y)*(1.-smoothstep(780.,960.,abs(p.x)));
 float mainDepth=smoothstep(.0,1.,depth+.09*(hazeNoise(p*.028)-.5));
 float reefDepth=smoothstep(.0,1.,shoal+.06*(hazeNoise(p*.024)-.5));
 depth=min(mainDepth,reefDepth);
 #endif
 float rate=.31;
 vec3 shallow=vec3(.07,.62,.61),deep=vec3(.009,.082,.175);
 #ifdef RIVER
  rate=2.3;
  deep=vec3(.015,.255,.26);
  shallow=vec3(.18,.59,.51);
 #endif
 #ifdef LAKE
  depth=.54;
 #endif
 vec2 uv=p-vec2(.23,rate)*seconds;
 float warp=hazeNoise(uv*.43)*.65;
 uv.x+=.43*sin(uv.y*.65+warp)+.31*warp;
 float waves=hazeNoise(uv*vec2(1.27,2.6)+warp*1.6)+.52*hazeNoise((p+vec2(.41,-rate)*seconds)*vec2(1.45,6.3));
 float broken=hazeNoise(uv*.23+warp);
 float foam=smoothstep(.65,.96,broken+.13*waves-1.1*depth);
 float glint=smoothstep(1.06,1.34,waves);
 #ifdef RIVER
  float eddy=hazeNoise((p-vec2(0.,seconds*.72))*vec2(.29,.14)+warp*.36);
  foam=max(foam,smoothstep(.87,1.18,waves*.54+.66*eddy+.17*broken-.22*depth));
  glint*=.27;
  float cascade=smoothstep(227.,244.,-p.y)*(1.-smoothstep(345.,356.,-p.y));
  float churn=hazeNoise(vec2(p.x*.68,(vSurvey.y+seconds*5.)*.14)+warp*.42);
  float falling=1.-smoothstep(.44,.96,normalize(vWorldNormal).y);
  float froth=smoothstep(.46,.85,churn*.49+broken*.26+falling*.35);
  foam=max(foam,cascade*froth);
  deep=mix(deep,vec3(.19,.57,.63),cascade*falling*.67);
  deep=mix(deep,vec3(.08,.45,.4),eddy*.58);
 #endif
 float visible=1.-smoothstep(40.,340.,d);
 #ifdef RIVER
  visible=max(visible,cascade*.88);
 #endif
 vec3 water=mix(shallow,deep,smoothstep(.0,1.,depth));
 water*=.89+.21*hazeNoise(p*.046)+visible*.25*(waves-.6);
 water=mix(water,vec3(.036,.112,.23),zones.z*.78);
 #ifdef OCEAN
 water=mix(water,vec3(.035,.245,.36),frostSea*max(0.,mainDepth-reefDepth)*.85);
 float coast=1.-smoothstep(.035,.205,shoal);
 float breaker=sin(42.*shoal-1.24*seconds+warp+broken);
 foam=max(foam,coast*smoothstep(.26,.93,.3*breaker+broken+.16*waves));
 visible=max(visible,.68*coast*(1.-smoothstep(850.,2800.,d)));
 vec2 bay=vec2((738.-p.x)/178.,(-p.y-278.)/146.);
 float radius=length(bay);
 if(radius<1. && bay.x>.15){
  float lights=atan(bay.y,bay.x)*7.84-.213+waves*.057;
  float ripple=pow(.5+.5*cos(lights*6.283),18.);
  water+=zones.z*vec3(2.8,1.1,.25)*smoothstep(.61,1.,radius)*ripple*smoothstep(.32,1.05,waves);
 }
 #endif
 return mix(water,vec3(1.22,1.36,1.38),clamp(foam*mix(.13,.88,visible)+glint*visible*.31,0.,1.));
}
