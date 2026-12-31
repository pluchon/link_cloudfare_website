#if defined(CROWN) || defined(LEAVES) || defined(FROND) || defined(FLORET) || defined(GRASS) || defined(SHRUB) || defined(PINE)
 #define FOLIAGE
#endif
#if defined(LAND) || defined(RUST) || defined(GRANITE) || defined(SEAROCK) || defined(SCHIST) || defined(VIADUCT) || defined(HARBOR) || defined(MASONRY) || defined(CRAFT) || defined(ALPINE)
 #define SOLID_BANK
#endif
#if defined(FOLIAGE) || defined(SOLID_BANK)
if(cameraPosition.y>=0.){
 vec3 n=normal*mat3(viewMatrix);
 vec3 viewRay=normalize(vViewPosition)*mat3(viewMatrix);
 float faceSun=dot(n,sunDirection);
 float facing=clamp(dot(n,viewRay),0.,1.);
 float edge=(1.-facing)*(1.-facing);
 float daylight=1.-.9*zones.z;
 float through=smoothstep(.31,.98,-dot(viewRay,sunDirection));
 vec3 dye=diffuseColor.rgb;
 // Use the shadowed direct term already integrated by Three. Slope and
 // underside occlusion stay in the indirect light, clear of window emission.
 float key=dot(reflectedLight.directDiffuse,vec3(.31,.57,.12));
 float paint=dot(dye,vec3(.31,.57,.12));
 float lit=smoothstep(.04,.54,key/max(.016,paint));
 float recess=(1.-lit)*(1.-smoothstep(-.72,.46,n.y));
 vec3 bounce=mix(vec3(.022,.036,.067),vec3(.014,.019,.04),zones.z);
 outgoingLight-=reflectedLight.indirectDiffuse*.23*recess;
 outgoingLight+=(1.-lit)*bounce*(.37+.62*sqrt(max(0.,paint)))*(1.-.64*recess);
 #ifdef FOLIAGE
  float scatter=(.09+.28*edge)*through+.068*smoothstep(.08,.62,faceSun);
  outgoingLight+=(dye+.045)*vec3(1.1,.89,.35)*scatter*daylight;
 #else
  float rim=edge*edge*smoothstep(.06,.63,faceSun)*(.26+.74*lit);
  outgoingLight+=vec3(.144,.134,.105)*rim*daylight;
  #ifdef LAND
   float meadow=smoothstep(.51,.88,n.y)*smoothstep(.014,.1,dye.g-dye.r);
   outgoingLight+=dye*vec3(.3,.181,.039)*meadow*through*daylight;
  #endif
 #endif
}
#endif
#ifdef OCEAN
 if(cameraPosition.y>=0.){
  float sunshine=smoothstep(.018,.27,reflectedLight.directDiffuse.g/max(.001,diffuseColor.g));
  outgoingLight+=sunGlitter(normalize(cameraPosition-vSurvey))*mix(.22,1.,sunshine);
 }
#endif
#ifdef NATIVEBUTTERFLY
 outgoingLight*=tintSeed<.33?vec3(.37,1.04,3.7):tintSeed<.66?vec3(1.3,.44,1.76):vec3(1.22,1.02,.91);
#endif
#ifdef NATIVEPETAL
 outgoingLight*=mix(vec3(1.4,.91,1.13),vec3(1.42,1.72,1.62),tintSeed);
#endif
#ifdef SEAROCK
 // Cool bounced skylight under the arches and broken iron-rich sediment beds.
 float side=1.-abs(vWorldNormal.y);
 vec3 albedo=diffuseColor.rgb;
 outgoingLight+=albedo*vec3(.095,.135,.18)*side;
 float strata=vSurvey.y+.051*vSurvey.x+1.7*hazeNoise(vSurvey.xz*.056);
 float nearBed=1.-smoothstep(.22,1.9,fwidth(strata));
 if(vSurvey.x>236. && vSurvey.z>380. && length(vSurvey.xz)>1070. && albedo.r>1.75*albedo.g){
  float layer=sin(strata*.92)+.55*sin(strata*2.17);
  outgoingLight*=1.+side*nearBed*(.14*layer+.07*hazeNoise(vSurvey.xy*.18));
  outgoingLight+=vec3(.085,.017,.004)*side*albedo.r;
 }
#endif
#ifdef CRAFT
 if(vSurvey.z>210. && abs(vSurvey.x)<60. && diffuseColor.r>.92 && diffuseColor.b<.19)
  outgoingLight+=diffuseColor.rgb*.66;
#endif
#ifdef ALPINE
 float cap=smoothstep(.53,.82,diffuseColor.r);
 float edge=clamp(vWorldNormal.y*.65+.37,0.,1.);
 outgoingLight=mix(outgoingLight,outgoingLight*vec3(.86,1.,1.13)+vec3(.04,.068,.11)*edge,.72);
 outgoingLight+=cap*(vec3(.087,.14,.18)+vec3(.196,.144,.081)*edge);
#endif
#ifdef SERAC
 // Blue light penetrates the splits between snow-covered steps.
 vec3 facetNormal=normalize(cross(dFdx(vSurvey),dFdy(vSurvey)));
 float ledge=clamp(.54+.4*dot(facetNormal,sunDirection),0.,1.);
 vec2 ribs=vec2(vSurvey.x+.38*vSurvey.z,vSurvey.z-.74*vSurvey.y);
 float flecks=hazeNoise(ribs*vec2(.35,.13));
 outgoingLight=outgoingLight*.56+diffuseColor.rgb*(.31+.23*ledge);
 outgoingLight*=vec3(.79,.94,1.07)*(.76+.27*ledge+.15*flecks);
 outgoingLight+=vec3(.004,.025,.061)*ledge;
#endif
#ifdef BUNTING
 outgoingLight+=diffuseColor.rgb*.74;
#endif
#ifdef SPA
 vec2 uvSpa=vSurvey.xz-vec2(-182.,-450.);
 float rad=length(uvSpa);
 float caustic=hazeNoise(uvSpa*1.41+seconds*.25);
 float ring=.5+.5*sin(rad*12.-seconds*2.6+caustic*5.);
 outgoingLight=mix(vec3(.042,.47,.45),vec3(.36,.82,.73),smoothstep(1.,6.,rad+caustic));
 outgoingLight+=.16*pow(ring,12.)*smoothstep(.39,.77,caustic)+.07*caustic;
#endif
#ifdef STEAM
 vec2 uvSteam=diffuseColor.rg;
 float phase=diffuseColor.b*12.;
 float lift=uvSteam.y;
 float wobble=.105*sin(phase+lift*4.-seconds*1.6);
 float curl=hazeNoise(vec2(uvSteam.x*4.+phase,lift*3.-seconds*.59));
 float wisp=1.-smoothstep(.04,.43,abs(uvSteam.x-.5+wobble*lift+.12*(curl-.5)));
 outgoingLight=vec3(1.27,1.36,1.42);
 diffuseColor.a=wisp*(.17+.42*curl)*smoothstep(.0,.13,lift)*(1.-smoothstep(.22,.98,lift));
#endif
#if defined(VAPOR) || defined(SPRAY) || defined(SPUME)
 // Vapor also serves chimney smoke. Restrict the optical effect to the cascade.
 vec3 mistRay=cameraPosition-vSurvey;
 float mistRange=length(mistRay);
 float falls=smoothstep(202.,229.,-vSurvey.z)*(1.-smoothstep(345.,358.,-vSurvey.z));
 vec3 mistEye=mistRay/max(.001,mistRange);
 vec3 droplet=normalize(vWorldNormal);
 float lightSide=dot(droplet,sunDirection);
 float tip=1.-min(1.,abs(dot(droplet,mistEye)));
 float pearl=falls*(1.-zones.z)*smoothstep(-.33,.88,lightSide+.32*tip);
#endif
#ifdef VAPOR
 vec2 drift=vec2(vSurvey.x+vSurvey.z*.34,vSurvey.y-seconds*.74);
 outgoingLight=vec3(.92,1.,1.04);
 diffuseColor.a=(.055+.117*hazeNoise(drift*1.42))*(1.-tip);
#endif
#ifdef RIVER
 diffuseColor.a=1.-smoothstep(682.,752.,vSurvey.z+9.*hazeNoise(vSurvey.xz*.084));
 if(diffuseColor.a<=0.) discard;
#endif
#ifdef SPRAY
 vec3 drift=vec3(vSurvey.xz*.52,(vSurvey.y-2.1*seconds)*.34);
 float vapour=hazeNoise(drift.xz+drift.y*.38+diffuseColor.b);
 float veil=1.-tip;
 outgoingLight=vec3(.85,1.,1.11);
 diffuseColor.a=(.122+.351*vapour)*veil*(1.-smoothstep(.11,.96,diffuseColor.r));
#endif
#ifdef SPUME
 float froth=hazeNoise(vSurvey.xz*1.6+seconds*vec2(.55,1.3)+vSurvey.y);
 float edge=1.-tip;
 outgoingLight=mix(vec3(.29,.73,.74),vec3(1.07,1.21,1.25),.25+.53*froth+.21*diffuseColor.g);
 diffuseColor.a=smoothstep(.04,.73,edge)*(.36+.57*froth);
#endif
#if defined(VAPOR) || defined(SPRAY) || defined(SPUME)
 outgoingLight*=mix(vec3(1.),vec3(.72,.84,.94),falls*(1.-pearl));
 outgoingLight+=pearl*vec3(.46,.186,.018)*(.58+.72*tip);
 diffuseColor.a*=1.+.23*pearl;
 #if !defined(SPUME)
  // A primary bow only emerges around 42 degrees from the antisolar ray.
  // The existing animated mist opacity breaks the arc into fleeting glints.
  float arc=dot(mistEye,sunDirection)-.749;
  float nearMist=1.-smoothstep(42.,108.,mistRange);
  vec3 band=(arc-vec3(-.016,0.,.017))*53.;
  vec3 spectrum=exp(-band*band);
  float bow=max(spectrum.r,max(spectrum.g,spectrum.b));
  float sunlit=falls*(1.-zones.z)*(.39+.61*pearl);
  // Trade a little white for spectral colour to avoid clipping the red edge.
  outgoingLight+=(vec3(.93,.69,.87)*spectrum-.39*bow)*nearMist*sunlit;
 #endif
#endif
#ifdef FOOTPATH
 float grit=hazeNoise(vSurvey.xz*3.1+vSurvey.y);
 float clay=hazeNoise(vSurvey.xz*.47);
 float grade=abs(normalize(cross(dFdx(vSurvey),dFdy(vSurvey))).y);
 float shoulder=1.-smoothstep(.48,.85,grade);
 vec3 fill=mix(vec3(.107,.091,.077),vec3(.25,.208,.146),grit*.42+clay*.58);
 outgoingLight=mix(diffuseColor.rgb*(.41+.24*abs(vWorldNormal.y)+.24*grit+.17*clay),fill,shoulder);
#endif
#ifdef RUSH
 outgoingLight+=diffuseColor.rgb*.31;
#endif
#ifdef SCHIST
 // Broken bedding follows the cliff face and softens under damp moss.
 vec2 faceUV=vec2(vSurvey.x*.41+vSurvey.z*.64,vSurvey.y);
 float mass=hazeNoise(faceUV*.29);
 float fracture=hazeNoise(faceUV*vec2(.72,1.47)+mass);
 float tint=smoothstep(.31,.82,mass*.67+fracture*.33);
 outgoingLight*=.81+.27*mass+.21*fracture;
 outgoingLight+=diffuseColor.rgb*vec3(.08,.14,.19)*(.45+.55*tint);
 outgoingLight+=vec3(.032,.05,.014)*tint*smoothstep(.05,.71,vWorldNormal.y);
#endif
#ifdef HARBOR
 if(vMapUv.y*6.>=5.){
#endif
#if defined(VIADUCT) || defined(HARBOR)
 // The course height stays constant around corners. Stagger the vertical joints.
 vec3 face=abs(normalize(vWorldNormal));
 vec2 stone=face.y>.68?vSurvey.xz:vec2(face.x>face.z?vSurvey.z:vSurvey.x,vSurvey.y);
 float grain=hazeNoise(stone*1.81);
 vec2 unit=stone/vec2(1.49,.69);
 vec2 aa=max(fwidth(unit),vec2(.002));
 unit.y+=.019*(grain-.5);
 unit.x+=.48*mod(floor(unit.y),2.)+.086*sin(floor(unit.y)*17.);
 vec2 edge=.5-abs(fract(unit)-.5);
 vec2 line=1.-smoothstep(vec2(.004),vec2(.02)+aa,edge);
 float joint=max(line.x,line.y);
 float brick=hazeNoise(floor(unit)*5.67);
 float relief=1.-smoothstep(.11,.72,max(aa.x,aa.y));
 float bevel=smoothstep(.03,.059,fract(unit.y))-smoothstep(.059,.11,fract(unit.y));
 outgoingLight*=.94+.092*grain+relief*(.29*(brick-.5)-.32*joint+.12*bevel);
 outgoingLight+=vec3(.023,.024,.026)*(1.-face.y);
#endif
#ifdef HARBOR
 }
#endif
#ifdef ASHLAR
 vec2 slab=vSurvey.xz*vec2(.47,.72);
 float seam=abs(fract(slab.x+.5)-.5);
 float aa=max(fwidth(slab.x),.002);
 outgoingLight*=.94+.11*hazeNoise(slab*3.)-.19*(1.-smoothstep(.004,.012+aa,seam))*(1.-smoothstep(.03,.43,aa));
#endif
#ifdef MASONRY
 if(vSurvey.x>530. && vSurvey.y<8. && vSurvey.z < -113.){
  vec2 q=vec2((738.-vSurvey.x)/178.,(-vSurvey.z-278.)/146.);
  float along=atan(q.y,q.x)*7.84-.213;
  float d=length(vec2((fract(along+.5)-.5)*21.,(length(q)-.974)*160.));
  outgoingLight+=zones.z*vec3(.63,.28,.064)*exp(-d*.33);
 }
#endif
#ifdef GLOW
 // Regional lights outside the town (including the lighthouse) keep their own exposure.
 bool townLight=vSurvey.x>443. && vSurvey.x<676. && vSurvey.z< -74. && vSurvey.z> -465.;
 float glow=townLight?mix(.01,2.5,smoothstep(.18,.88,zones.z)):1.35+zones.z*4.;
 outgoingLight+=diffuseColor.rgb*glow;
#endif
#ifdef HARBOR
 // Inverse coverage is baked into the window panes. Mip filtering integrates
 // narrow muntins and silhouettes without relying on the paint's hue.
 float band=vMapUv.y*6.;
 float tier=floor(band);
 float glass=clamp((1.-sampledDiffuseColor.a)*(255./191.),0.,1.)*float(tier<4.);
 vec3 normalWall=normalize(vWorldNormal);
 float facade=floor(atan(normalWall.x,normalWall.z)*94.+.5);
 float storey=floor(vSurvey.y/4.5+fract(band)-.5);
 float bayId=floor(vMapUv.x*5.);
 float seed=hash21(vec2(facade,bayId+storey*7.));
 float dusk=smoothstep(.14,.94,zones.z);
 float on=smoothstep(.07+.54*seed,.33+.54*seed,dusk)*step(tier==3.?.39:.29,seed);
 float sky=pow(1.-clamp(abs(dot(normalWall,normalize(cameraPosition-vSurvey))),0.,1.),3.);
 vec3 reflection=mix(vec3(.014,.046,.081),vec3(.12,.21,.27),sky);
 vec3 amber=mix(vec3(1.37,.493,.09),vec3(1.09,.56,.195),seed);
 vec3 colour=(tier==3. && seed>.79)?vec3(.19,.59,.85):amber;
 float transom=smoothstep(.04,.87,fract(band));
 float shadePane=hash21(vec2(storey+facade*1.3,bayId+.34));
 outgoingLight*=1.+glass*(.44*shadePane-.31)*(1.-dusk);
 outgoingLight+=glass*((1.-dusk)*reflection+colour*on*(.36+.4*shadePane)*(.64+.43*transom));
 if(on>.001 && tier<4.){
  // Broad glass coverage only. Leave the original sharp window and muntins intact.
  float bleed=1.-textureLod(map,vMapUv,4.8).a;
  outgoingLight+=colour*on*(1.-glass)*.155*bleed;
 }
 if(tier==4.){
  float slate=1.-step(.84,vColor.r);
  float value=dot(outgoingLight,vec3(.33,.54,.13));
  outgoingLight=mix(outgoingLight,vec3(.6,.94,1.19)*value,slate);
 }
#endif
#ifdef QUAY_RECEIVER
 if(zones.z>.001 && cameraPosition.y>=0.){
  vec3 uvw=(vSurvey-vec3(432.,-4.,-472.))/vec3(288.,112.,408.);
  if(all(greaterThan(uvw,vec3(0.))) && all(lessThan(uvw,vec3(1.)))){
   vec2 glowField=textureLod(portLight,uvw,0.).rg;
   vec3 spill=glowField.x*vec3(.216,.075,.014)+glowField.y*vec3(.016,.089,.146);
   float receiver=.38+.62*sqrt(max(.0,diffuseColor.g));
   #ifdef HARBOR
    receiver*=1.-glass;
   #endif
   outgoingLight+=spill*receiver*smoothstep(.17,.94,zones.z);
  }
 }
#endif
#if defined(ICE) || defined(PRISM) || defined(SNOW)
 vec3 gaze=normalize(cameraPosition-vSurvey);
 float xLight=vSurvey.x-.43*(vSurvey.y-177.);
 float openingDist=min(abs(xLight-183.),abs(xLight-279.));
 float beam=exp(-.017*openingDist*openingDist-.018*pow(abs(vSurvey.z+481.-.1*(177.-vSurvey.y)),2.));
 vec3 cut=normalize(cross(dFdx(vSurvey),dFdy(vSurvey)));
 float gleamCut=dot(cut,vec3(.46,.56,.67));
 float rim=pow(1.-min(abs(dot(normalize(vWorldNormal),gaze)),1.),3.);
 float endLight=1.-smoothstep(0.,33.,min(vSurvey.x-154.,346.-vSurvey.x));
 float skyLight=max(endLight,beam);
 float nave=smoothstep(148.,174.,vSurvey.x)*(1.-smoothstep(321.,349.,vSurvey.x))
           *(1.-smoothstep(9.,17.,abs(vSurvey.z+481.)))*(1.-smoothstep(178.,187.,vSurvey.y));
 float shade=nave*(1.-skyLight);
#endif
#ifdef PRISM
 outgoingLight=outgoingLight*.49+diffuseColor.rgb*(.29+.23*skyLight)+vec3(.003,.045,.072);
 outgoingLight*=.79+.54*gleamCut;
 outgoingLight*=mix(vec3(1.),vec3(.51,.69,.89),shade);
 outgoingLight+=vec3(.195,.44,.55)*rim+vec3(.23,.48,.47)*pow(abs(gleamCut),10.);
#endif
#ifdef SNOW
 float reflected=1.-smoothstep(7.,14.,abs(vSurvey.z+481.));
 float hall=smoothstep(144.,160.,vSurvey.x)*(1.-smoothstep(335.,357.,vSurvey.x));
 outgoingLight=mix(outgoingLight,diffuseColor.rgb*vec3(.43,.58,.71)+outgoingLight*.41+.32*skyLight,reflected*hall);
 outgoingLight*=mix(vec3(1.),vec3(.64,.75,.89),shade);
#endif
#ifdef ICE
 vec3 face=normalize(vWorldNormal);
 float frost=1.-smoothstep(149.,177.,vSurvey.x+2.*hazeNoise(vSurvey.xz*.65));
 frost+=smoothstep(324.,355.,vSurvey.x+3.*hazeNoise(vSurvey.xz*.44));
 float lane=(1.-smoothstep(5.8,6.65,abs(vSurvey.z+481.)))*smoothstep(.91,.987,face.y)*(1.-smoothstep(162.11,162.3,vSurvey.y));
 float cold=hazeNoise(vSurvey.xy*.33+vSurvey.z*.29);
 vec3 transmitted=diffuseColor.rgb*vec3(.59,.77,.94)+vec3(.012,.06,.112)*(.63+cold);
 float wall=1.-smoothstep(179.,193.,vSurvey.y);
 // Powder on the exposed shoulders scatters bright reflections.
 float drift=(1.-wall)*smoothstep(.35,.8,diffuseColor.r);
 outgoingLight=mix(outgoingLight,min(outgoingLight,vec3(.83,.9,.98))*.7+diffuseColor.rgb*.28,drift);
 outgoingLight=mix(outgoingLight,outgoingLight*.36+transmitted*(.48+.27*skyLight)+rim*vec3(.015,.054,.084),wall);
 // Keep the blended normals at the flared roots. Reserve hard facets for the cut ice.
 float facet=mix(.18,1.,smoothstep(-.88,-.19,face.y))*mix(.21,1.,wall);
 float shard=dot(cut-face,vec3(.4,.62,.6))*facet;
 gleamCut=mix(dot(face,vec3(.46,.56,.67)),gleamCut,facet);
 outgoingLight*=clamp(.92+.34*gleamCut+.55*shard+.17*(cold-.5),.54,1.32);
 outgoingLight+=vec3(.032,.091,.125)*smoothstep(.71,.98,abs(gleamCut))*wall;
 float vault=shade*(.55+.45*smoothstep(162.,175.,vSurvey.y));
 outgoingLight*=mix(vec3(1.),vec3(.39,.55,.78),vault);
 outgoingLight+=vec3(.013,.084,.123)*nave*beam*smoothstep(.1,.83,abs(gleamCut));
 if(lane>.0){
  float vein=hazeNoise(vSurvey.xz*vec2(.33,1.17));
  float gleam=pow(1.-abs(gaze.y),3.);
  float tide=hazeNoise(vSurvey.xz*vec2(.115,.49)+vein*.55);
  vec3 floorIce=mix(vec3(.038,.206,.423),vec3(.31,.653,.814),smoothstep(.21,.83,tide));
  // Project the skylight along the reflected sightline to the vault.
  vec2 mirror=vSurvey.xz-gaze.xz*min(89.,15./max(.04,gaze.y));
  vec2 reflectedGap=vec2(min(abs(mirror.x-183.),abs(mirror.x-279.)),mirror.y+481.);
  float glint=exp(-dot(reflectedGap*reflectedGap,vec2(.012,.024)));
  floorIce*=mix(vec3(1.),vec3(.57,.71,.85),shade);
  floorIce+=gleam*vec3(.024,.056,.085)+beam*vec3(.38,.51,.55)*(.65+.36*vein);
  floorIce+=glint*vec3(.26,.36,.39)*(.53+.58*vein);
  float pool=exp(-.076*openingDist*openingDist);
  floorIce+=pool*vec3(.13,.19,.23)*smoothstep(.32,.68,tide);
  floorIce*=.92+.14*vein;
  floorIce/=1.+.39*max(.0,floorIce.b-.79);
  floorIce=mix(floorIce,vec3(.71,.828,.94),clamp(frost+.09*vein,0.,1.));
  outgoingLight=mix(outgoingLight,floorIce,lane);
 }
#endif
#ifdef SHAFT
 float fade=smoothstep(161.8,165.,vSurvey.y)*(1.-smoothstep(177.,185.,vSurvey.y));
 bool beacon=vSurvey.x>500.;
 if(beacon)fade=1.-smoothstep(5.,209.,length(vSurvey.xz-vec2(806.,-555.)));
 outgoingLight=diffuseColor.rgb;
 float strength=.053;
 if(!beacon){
  vec2 projected=vSurvey.xz-vec2(.43,-.1)*(vSurvey.y-177.);
  float filament=weatherNoise(projected*vec2(.64,.89)+seconds*.036).x;
  float crown=smoothstep(162.,179.,vSurvey.y);
  float lengthFade=1.-smoothstep(28.,89.,distance(cameraPosition,vSurvey));
  // Grazing rays cross several shells on their way to the exit. Leave
  // exposure headroom for the snow beyond and keep the upper shaft bright.
  float angle=smoothstep(.02,.32,abs(normalize(cameraPosition-vSurvey).y));
  strength=(.065+.068*crown)*(.69+.5*filament)*lengthFade*(1.-zones.z)*(.26+.74*angle);
  outgoingLight=mix(vec3(.53,.84,1.),vec3(.88,1.03,1.13),crown);
 }
 diffuseColor.a=strength*fade*abs(dot(normalize(cameraPosition-vSurvey),normalize(vWorldNormal)));
#endif
// Let ice and snow share the blue-hour exposure before distance scattering.
#if defined(ALPINE) || defined(SERAC) || defined(SNOW) || defined(ICE) || defined(PRISM)
 outgoingLight*=mix(vec3(1.),vec3(.22,.285,.43),zones.z);
#elif defined(LAND)
 float summit=smoothstep(115.,171.,vSurvey.y)*smoothstep(295.,378.,-vSurvey.z);
 outgoingLight*=mix(vec3(1.),vec3(.5,.57,.67),summit*zones.z);
#endif
#ifdef REFLECTION
 outgoingLight=vec3(1.,.47,.11);
 diffuseColor.a=zones.z*(.26+.18*sin(seconds*2.+vSurvey.z*4.));
#endif
#ifdef FLORET
 outgoingLight=outgoingLight*.78+diffuseColor.rgb*.58;
#endif
#ifdef LAGOON
 // A separate, non-overlapping shelf keeps deep water opaque and the underside intact.
 if(cameraPosition.y>0.){
  vec2 q=vSurvey.xz;
  float window=smoothstep(421.,463.,q.x)*(1.-smoothstep(586.,652.,q.x))*
               smoothstep(46.,87.,q.y)*(1.-smoothstep(263.,309.,q.y));
  float incidence=smoothstep(.09,.74,normalize(cameraPosition-vSurvey).y);
  diffuseColor.a=1.-window*(.12+.43*incidence)*(1.-smoothstep(110.,430.,length(cameraPosition-vSurvey)));
 }
#endif
#if defined(CROWN) || defined(FROND)
 float brush=hazeNoise(vSurvey.xz*2.8+vSurvey.y*1.3);
 float stipple=smoothstep(.5,.69,brush);
 vec3 wash=diffuseColor.rgb*(.21+.088*stipple)*(1.-.57*zones.z);
 outgoingLight=outgoingLight*(.71+.12*stipple)+wash;
#endif
if(cameraPosition.y<0.){
 vec3 ray=vSurvey-cameraPosition;
 #ifdef OCEAN
  vec2 q=vSurvey.xz;
  float shimmer=hazeNoise(q*.26+seconds*.14)+.42*hazeNoise(q*vec2(.48,1.2)-seconds*.17);
  float opening=smoothstep(.39,.93,normalize(ray).y);
  outgoingLight=mix(vec3(.016,.18,.24),vec3(.37,1.06,1.21),opening*(.63+.31*shimmer));
  outgoingLight+=vec3(.37,.67,.61)*smoothstep(.97,1.26,shimmer);
 #else
  vec2 uvWet=vSurvey.xz+vSurvey.y*vec2(.37,.45);
  float refractA=hazeNoise(uvWet*.43+seconds*.18);
  float refractB=hazeNoise(uvWet*.57-seconds*.21+refractA*.46);
  float shimmer=1.-smoothstep(.018,.11,abs(refractA+refractB-1.));
  float down=smoothstep(2.,88.,-vSurvey.y);
  float wash=(1.-down)*(1.-smoothstep(14.,74.,length(ray)));
  outgoingLight=outgoingLight*mix(vec3(.79,.94,.98),vec3(.26,.52,.81),down);
  outgoingLight+=diffuseColor.rgb*(.23+.19*shimmer*wash);
 #endif
 outgoingLight=submerged(outgoingLight,ray);
}else{
#ifdef FARRANGE
 // Keep a muted, layered skyline when normal distance fog is nearly opaque.
 float distRange=distance(cameraPosition,vSurvey);
 float overhead=smoothstep(420.,1520.,cameraPosition.y);
 float relief=smoothstep(0.,210.,vSurvey.y);
 vec3 cool=mix(vec3(.05,.12,.19),vec3(.14,.23,.32),relief);
 vec3 haze=mix(horizon()*vec3(.54,.68,.81),cool,overhead);
 vec3 folded=mix(haze,outgoingLight,.21+.14*overhead);
 float ridgeFog=smoothstep(1400.,5100.,distRange);
 outgoingLight=mix(folded,horizon(),(.28+.579*ridgeFog)*(1.-overhead));
 outgoingLight=mix(outgoingLight,air(folded),overhead*.69);
#elif defined(SEAROCK) || defined(DRIFTICE)
 float faint=smoothstep(650.,1550.,distance(cameraPosition,vSurvey));
 outgoingLight=mix(outgoingLight,air(outgoingLight),.61+.39*faint);
#else
 outgoingLight=air(outgoingLight);
#endif
}
