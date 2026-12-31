
#ifdef OCEAN
uniform sampler2D shelfDepth;
uniform sampler2D shore;
// Resolve two broken wash fronts and the thin connected films left behind.
// Keep the original broad breaker for the aerial view.
float beachFoam(vec2 p,float shelf,float broken,float waves,float warp,float pixel){
 float metres=min(8.*textureLod(shore,p/2048.+.5,0.).r,max(0.,shelf-.035)*55.);
 if(metres>=7.9)return 0.;
 float run=swash(p);
 vec2 cell=weatherNoise(p*.91+vec2(.12,-.13)*seconds+.65*warp);
 float surf=metres+.65*(cell.x-.5)+.87*(broken-.5)+.27*(waves-.7);
 float fringe=surf-.42-1.8*(1.-run);
 float aa=min(.53,pixel*.61);
 float front=1.-smoothstep(.075,.39+aa,abs(fringe));
 float swell=weatherNoise(p*.148-seconds*vec2(.08,.023)).y;
 float crest=1.-smoothstep(.05,.43+aa,abs(fringe-1.12-1.5*swell-.64*broken));
 crest*=smoothstep(.28,.76,swell+.22*(waves-.73));
 float web=abs(cell.y+.45*cell.x+.26*waves-.92);
 float lace=(1.-smoothstep(.026,.122+aa*.12,web))*(1.-smoothstep(.26,1.28,pixel));
 float wash=1.-smoothstep(.24,3.38,fringe);
 float retreat=1.-smoothstep(.39,1.73,surf);
 float holes=smoothstep(.36,.85,.52*broken+.48*cell.x+.23*waves);
 float veil=wash*(.073+.31*lace)+(.22+.42*run)*retreat;
 return (veil+holes*(.67*front+.36*crest))*(1.-smoothstep(5.3,7.86,metres));
}
// World-space wave slopes. Filter the fine facets into broader swells
// before their wavelength drops below the pixel footprint.
vec3 sunGlitter(vec3 view){
 vec2 p=vSurvey.xz;
 float footprint=max(length(dFdx(p)),length(dFdy(p)));
 vec3 halfRay=normalize(sunDirection+view);
 if(footprint>8. || halfRay.y<.83)return vec3(0.);
 float calm=1.-smoothstep(.17,.92,footprint);
 float mid=1.-smoothstep(1.3,7.,footprint);
 vec2 wind=vec2(.47,-.268)*seconds;
 vec2 swell=(p+wind)*vec2(.043,.096);
 vec2 flow=(p-wind)*vec2(.3,.84);
 vec2 a=weatherNoise(swell);
 vec2 b=weatherNoise(flow+a);
 vec2 c=weatherNoise(flow*4.+b);
 vec2 slope=.34*(a-.5)+.29*mid*(b-.5)+.24*calm*(c-.5);
 vec3 wave=normalize(vec3(slope.x,1.,slope.y));
 float spec=clamp(dot(halfRay,wave),0.,1.);
 float edge=smoothstep(.991,.9994,spec);
 float flash=smoothstep(.9981,.99993,spec);
 float facet=mix(a.y,b.x,mid);
 float glimmer=smoothstep(.4,.79,facet+.21*(a.x-.5));
 float light=(.076*edge+1.29*flash)*glimmer;
 light*=1.-smoothstep(1.7,8.,footprint);
 vec3 gold=mix(vec3(1.,.863,.61),vec3(1.,.49,.157),zones.y);
 gold=mix(gold,vec3(.245,.394,.68),zones.z);
 return gold*light;
}
#endif
vec3 current(vec3 base){
 vec2 p=vSurvey.xz;
 float depth=base.r;
 float d=distance(cameraPosition,vSurvey);
 #ifdef OCEAN
 // The same ocean surface serves the mainland and the submerged reef skirts.
 float shelf=texture2D(shelfDepth,p/4096.+.5).r;
 // Beyond the breakwater the shore and foam terms have zero weight.
 // Avoid evaluating their noise fields for every open-ocean pixel.
 if(d>350. && shelf>.97 && depth>.98 && zones.z<.001){
  return vec3(.009,.082,.175)*(.89+.21*hazeNoise(p*.046));
 }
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
  // Red is survey depth / 32 m. Reserve the first four metres for the clear turquoise shelf.
  float metres=32.*base.r;
  float shallows=smoothstep(.18,5.6,metres);
  depth=smoothstep(2.2,29.,metres);
  shallow=mix(vec3(.335,.853,.817),vec3(.035,.518,.641),shallows);
  deep=vec3(.005,.067,.29);
  rate=.24;
 #endif
 vec2 uv=p-vec2(.23,rate)*seconds;
 float warp=hazeNoise(uv*.43)*.65;
 uv.x+=.43*sin(uv.y*.65+warp)+.31*warp;
 float waves=hazeNoise(uv*vec2(1.27,2.6)+warp*1.6)+.52*hazeNoise((p+vec2(.41,-rate)*seconds)*vec2(1.45,6.3));
 float broken=hazeNoise(uv*.23+warp);
 float foam=smoothstep(.65,.96,broken+.13*waves-1.1*depth);
 float glint=smoothstep(1.06,1.34,waves);
 #ifdef OCEAN
  if(cameraPosition.y>=0.)glint*=.28;
 #endif
 #ifdef RIVER
  float eddy=hazeNoise((p-vec2(0.,seconds*.72))*vec2(.29,.14)+warp*.36);
  foam=max(foam,smoothstep(.87,1.18,waves*.54+.66*eddy+.17*broken-.22*depth));
  glint*=.21;
  float cascade=smoothstep(227.,244.,-p.y)*(1.-smoothstep(345.,356.,-p.y));
  // Fast braided streams over slower teal pools. Waves fan out below every break.
  float chute=p.x+.38*sin(.43*p.y)+.24*warp;
  vec2 thread=vec2(chute,(vSurvey.y+seconds*6.4)*.16);
  float churn=hazeNoise(thread*vec2(.74,.83))*.57+hazeNoise(thread*vec2(2.7,1.45))*.43;
  float lip=min(min(abs(p.y+237.),abs(p.y+261.)),min(abs(p.y+285.),abs(p.y+311.)));
  lip=min(lip,abs(p.y+341.));
  float surge=(1.-smoothstep(.37,6.8,lip+.93*broken))*(.78+.22*sin(lip*2.61-seconds*3.7+warp));
  float falling=1.-smoothstep(.44,.96,normalize(vWorldNormal).y);
  float froth=smoothstep(.37,.94,churn*.77+broken*.08+falling*.186+surge*.54);
  foam=mix(foam,max(.055,froth),cascade*falling);
  foam=max(foam,cascade*surge*(.61+.42*broken));
  deep=mix(deep,vec3(.14,.53,.62),cascade*falling*.82);
  float lace=hazeNoise(uv*vec2(1.44,.63)+warp);
  foam=max(foam,(1.-smoothstep(.06,.41,depth))*(.13+.46*lace));
  deep=mix(deep,vec3(.08,.45,.4),eddy*.58);
 #endif
 #ifdef LAKE
  float edge=1.-smoothstep(.03,.22,base.r);
  foam=edge*(.13+.43*smoothstep(.54,1.23,waves));
  glint*=.39;
 #endif
 float visible=1.-smoothstep(40.,340.,d);
 #ifdef RIVER
  visible=max(visible,cascade*.95);
 #endif
 #ifdef LAKE
  vec3 water=mix(shallow,deep,depth);
 #else
  vec3 water=mix(shallow,deep,smoothstep(.0,1.,depth));
 #endif
 #if defined(LAKE) || defined(RIVER)
  // Both meshes meet at north 354 m. Match flow, foam and depth on the shared lip.
  float throat=(1.-smoothstep(1.,10.,abs(p.y+354.)))*(1.-smoothstep(13.,21.,abs(p.x+4.)));
  if(throat>.0){
   vec2 flow=vec2(p.x+.35*sin(p.y*.59),p.y+seconds*2.1);
   float fast=hazeNoise(flow*vec2(.88,.33))+.37*hazeNoise(flow*vec2(2.,.61));
   float fringe=smoothstep(4.,12.,abs(p.x+4.)+1.4*fast);
   water=mix(water,mix(vec3(.055,.453,.478),vec3(.23,.69,.665),fringe),throat);
   foam=mix(foam,smoothstep(.91,1.23,fast)*(.32+.48*fringe),throat);
   waves=mix(waves,fast,throat);
   glint*=1.-throat;
  }
 #endif
 water*=.89+.21*hazeNoise(p*.046)+visible*.25*(waves-.6);
 water=mix(water,vec3(.036,.112,.23),zones.z*.78);
 #ifdef OCEAN
 water=mix(water,vec3(.035,.245,.36),frostSea*max(0.,mainDepth-reefDepth)*.85);
 float pixel=max(length(dFdx(p)),length(dFdy(p)));
 if(cameraPosition.y>=0. && d<405.){
  float lace=beachFoam(p,shelf,broken,waves,warp,pixel);
  float closeWash=1.-smoothstep(175.,405.,d);
  foam=max(foam*(1.-.49*closeWash*smoothstep(0.,.08,lace)),lace*closeWash);
 }
 float coast=1.-smoothstep(.035,.205,shoal);
 float breaker=sin(42.*shoal-1.24*seconds+warp+broken);
 foam=max(foam,coast*smoothstep(.26,.93,.3*breaker+broken+.16*waves));
 visible=max(visible,.68*coast*(1.-smoothstep(850.,2800.,d)));
 vec2 bay=vec2((738.-p.x)/178.,(-p.y-278.)/146.);
 float radius=length(bay);
 if(radius<1. && bay.x>.15){
  float lights=atan(bay.y,bay.x)*7.84-.213+waves*.057;
  float ribbon=clamp(.5+.5*cos(lights*6.283),0.,1.);
  float ripple=pow(ribbon,18.);
  water+=zones.z*vec3(2.8,1.1,.25)*smoothstep(.61,1.,radius)*ripple*smoothstep(.32,1.05,waves);
  if(cameraPosition.y>=0. && zones.z>.01){
   float scatter=smoothstep(.42,1.1,waves+.19*broken);
   float wash=pow(ribbon,3.)*smoothstep(.44,.98,radius);
   float tower=smoothstep(.71,.98,cos(13.1*lights+1.9*broken+.77*waves));
   water+=zones.z*scatter*(vec3(.44,.169,.043)*wash+
          vec3(.015,.121,.205)*tower*smoothstep(.49,.86,radius));
  }
 }
 #endif
 return mix(water,vec3(1.22,1.36,1.38),clamp(foam*mix(.13,.88,visible)+glint*visible*.31,0.,1.));
}
