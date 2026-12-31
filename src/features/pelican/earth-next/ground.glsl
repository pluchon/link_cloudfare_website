#ifdef LAND
uniform int hoofCount;
uniform sampler2D beds;
uniform vec4 hoofShade[10];
#endif
uniform sampler2D pigments;
vec3 planar(sampler2D tile,vec3 p,vec3 w){
 return texture2D(tile,p.zy).rgb*w.x+texture2D(tile,p.xz).rgb*w.y+texture2D(tile,p.xy).rgb*w.z;
}
vec3 pigment(vec3 base){
 float dist=length(cameraPosition-vSurvey);
 float detail=1.-smoothstep(24.,240.,dist);
 #ifdef SEAROCK
  detail=1.-smoothstep(65.,620.,dist);
 #endif
 #ifdef LAND
  if(dist<52.){
   for(int i=0;i<hoofCount;i++){
    vec4 s=hoofShade[i];
    vec3 delta=vSurvey-s.xyz;
    float d=length(delta.xz+vec2(.085,.12))/s.w;
    base*=1.-.47*(1.-smoothstep(.08,1.23,d))*(1.-smoothstep(.32,.74,abs(delta.y)));
   }
  }
 #endif

 vec3 p=vSurvey;
 vec3 n=normalize(vWorldNormal);
 vec3 w=pow(abs(n),vec3(4.));
 w/=dot(w,vec3(1.));
 float slope=1.-smoothstep(.52,.84,abs(n.y));
 float rust=smoothstep(135.,335.,p.x)*smoothstep(73.,257.,p.z);
 float sand=1.-smoothstep(2.,11.,p.y);
 vec3 submergedBed=base;
 #if defined(LAND) || defined(GRANITE) || defined(RUST) || defined(SEAROCK) || defined(BEDROCK)
  if(p.y<-.01){
   float deep=-p.y;
   float drift=hazeNoise(p.xz*.027+vec2(.013*p.y,0.));
   float ledge=hazeNoise(p.xz*.097+vec2(.13*p.y,0.));
   float silt=(1.-smoothstep(1.,17.,deep+15.*(drift-.46)))*(1.-slope);
   silt*=.63+.37*smoothstep(.16,.68,ledge);
   float ribbon=p.x*.89-p.z*.56+4.1*drift+1.3*ledge;
   float ridge=sin(ribbon*3.1+1.6*sin(p.z*.51)+p.y*.72)*(1.-smoothstep(.3,1.7,fwidth(ribbon)));
   vec3 shale=mix(vec3(.052,.139,.18),vec3(.105,.36,.32),smoothstep(.35,.72,drift+.21*(ledge-.5)));
   vec3 basin=mix(shale,vec3(.036,.103,.196),smoothstep(16.,147.,deep));
   vec3 ripple=vec3(.57,.48,.3)*(.94+.105*ridge);
   vec3 mineral=mix(basin,ripple,silt);
   float seam=sin(p.y*.92+drift*4.+p.x*.039);
   float grains=hazeNoise(p.xz*.82+vec2(.13,.92)*p.y);
   mineral*=.65+.34*ledge+.11*seam*slope+.17*max(0.,n.y)+.21*grains;
   submergedBed=mineral;
  }
 #endif
 #ifdef LAND
  float polar=smoothstep(382.,518.,-p.z)*max(smoothstep(587.,711.,-p.z),smoothstep(332.,493.,abs(p.x)));
  float shore=max(smoothstep(583.,780.,abs(p.x)),smoothstep(489.,710.,abs(p.z)));
  float exposure=max(slope,polar*(1.-smoothstep(.61,.93,n.y)));
  vec3 basalt=mix(vec3(.298,.244,.204),vec3(.149,.173,.221),polar);
  vec3 rockFace=mix(basalt,vec3(.55,.144,.058),rust);
  base=mix(base,rockFace,exposure*shore*(1.-smoothstep(135.,197.,p.y))*.94);
  float arctic=max(smoothstep(605.,686.,-p.z),smoothstep(352.,495.,-p.z)*smoothstep(361.,551.,-p.x));
  float tundra=arctic*(1.-smoothstep(135.,174.,p.y))*smoothstep(4.,19.,p.y);
  base=mix(base,mix(vec3(.105,.129,.168),vec3(.246,.255,.271),hazeNoise(p.xz*.019)),tundra);
  slope=max(slope,max(tundra,polar*exposure));
 #endif
 #ifdef TRAIL
  // Trail blue stores the cross-section, including the two feathered shoulders.
  float track=abs(base.b-.5)*12.21;
  base.b=.118+.294*(base.r-.349);
  float shoulder=1.-smoothstep(.31,.47,base.r+.068*(hazeNoise(p.xz*1.6)-.5));
  sand=1.-.69*shoulder;slope=0.;rust=0.;
  base=mix(base,vec3(.28,.27,.103),shoulder*.64);
  float grit=hazeNoise(p.xz*1.83);
  float powder=.64*hazeNoise(p.xz*.092)+.36*grit;
  float frost=smoothstep(122.,165.,p.y+14.*(powder-.46)+track*.81)*smoothstep(308.,453.,-p.z);
  float rut=1.-smoothstep(.12,.59,abs(track-1.16+.19*(grit-.5)));
  float packed=smoothstep(2.2,4.7,track+.8*(powder-.5));
  vec3 chalk=mix(vec3(.235,.306,.412),vec3(.72,.85,.97),.28+.49*packed+.23*powder);
  chalk*=.76+.41*grit-.34*rut*(.41+.59*powder);
  vec3 earth=mix(base,vec3(.6,.408,.229),.28*(1.-shoulder));
  earth*=1.-.12*rut*(.55+.45*powder)+.041*packed+.065*(grit-.5);
  base=mix(earth,chalk,frost);
  detail*=1.-frost;
 #endif
 #ifdef GRANITE
  slope=1.;rust=0.;
 #endif
 #ifdef RUST
  slope=1.;rust=1.;
 #endif
 #if defined(GRANITE) || defined(RUST) || defined(LAND) || defined(SEAROCK)
  float facet=slope*(1.-smoothstep(720.,2050.,dist));
  detail=max(detail,facet*mix(.78,.18,smoothstep(65.,540.,dist)));
  if(facet>.001){
   float fold=hazeNoise(p.xz*.012);
   float mineral=hazeNoise(p.xz*.052+p.y*.008);
   float level=p.y+.056*p.x-.041*p.z+5.4*fold+1.6*mineral;
   float bedNoise=hazeNoise(vec2(level*.19+mineral*1.7,fold*3.+mineral*1.28));
   float aa=1.-smoothstep(.8,5.,fwidth(level));
   float exposureMask=(1.-smoothstep(.42,.71,abs(n.y)))*(1.-smoothstep(85.,172.,p.y));
   exposureMask*=1.-smoothstep(310.,457.,p.x)*smoothstep(80.,199.,-p.z);
   float strata=.14*(fold-.5)+.19*(mineral-.5)+.29*(bedNoise-.5)*aa*exposureMask;
   base*=1.+facet*strata;
   base+=vec3(.052,.038,.023)*facet*aa*exposureMask*smoothstep(.64,.83,bedNoise);
  }
 #endif
 vec3 original=base;
 // One seamless field in linear space. R = wash, G = gravel, B = dry brush.
 vec2 groundUv=p.xz+vec2(.42,-.65)*hazeNoise(p.xz*.103);
 vec3 washMap=texture2D(pigments,groundUv/8.7).rgb-.5;
 vec3 marks=texture2D(pigments,mat2(.79,.613,-.613,.79)*groundUv/3.71).rgb-.5;
 vec3 turf=vec3(1.)+vec3(.67,.47,.26)*washMap.r+vec3(.22,.17,.14)*marks.r;
 vec3 path=vec3(1.+.23*washMap.r+.48*washMap.g+.4*marks.g+.13*marks.b);
 vec3 tone=mix(turf,path,sand);
 vec3 irregular=p+vec3(2.,2.3,2.)*vec3(hazeNoise(p.yz*.043),hazeNoise(p.xz*.032),hazeNoise(p.xy*.042));
 vec3 flecks=planar(pigments,irregular/18.5,w)-.5;
 float reliefPaint=.37*flecks.r+.52*flecks.b+.16*marks.r;
 vec3 rock=vec3(1.)+mix(vec3(.93,.96,1.04),vec3(.87,1.05,1.21),rust)*reliefPaint;
 #ifdef SEAROCK
  // Windward faces keep the same triplanar brushwork as the mainland.
  detail*=p.z < -900. ? .2 : .82;
  float meadow=smoothstep(.016,.092,base.g-base.r*.86)*(1.-slope)*smoothstep(2.,11.,p.y);
  float drift=hazeNoise(p.xz*.046+p.y*.016);
  original*=mix(vec3(1.),mix(vec3(.74,.84,.92),vec3(1.12,1.05,.88),drift),meadow);
 #endif
 float snow=smoothstep(150.,205.,p.y);
 detail*=1.-.78*snow;
 vec3 painted=original*mix(vec3(1.),clamp(mix(tone,rock,max(slope,rust)),.34,1.83),detail*(.87-.55*snow));
 #ifdef LAND
  // Broad strokes follow the folds in the hillside without touching rock or sand.
  float grassMask=smoothstep(11.,28.,p.y)*(1.-smoothstep(128.,168.,p.y))*
      (1.-slope)*(1.-rust)*smoothstep(.012,.10,original.g-original.r*.76);
  if(grassMask>.01){
   float grassPatch=hazeNoise(p.xz*.011+p.y*.015);
   float wash=hazeNoise(p.xz*vec2(.026,.036)+vec2(.04,-.031)*p.y+.64*grassPatch);
   float shade=dot(n,sunDirection);
   vec3 hue=mix(vec3(.76,.88,.94),vec3(1.12,1.06,.91),smoothstep(.24,.76,.64*grassPatch+.36*wash));
   painted*=mix(vec3(1.),hue*(.91+.126*shade+.07*(wash-.5)),grassMask*(.62+.38*smoothstep(8.,65.,dist)));
  }
  // Moist, stony waterline confined to the rift, independent of the alpine snow and coast.
  if(abs(p.x)<108. && p.z> -349. && p.z<756.){
   float reach=-p.z;
   float mid=14.*sin(reach/58.)+6.*sin(reach/23.)+3.*sin(reach/15.);
   float across=abs(p.x-mid);
   float mask=(1.-smoothstep(62.,92.,across))*smoothstep(-750.,-647.,reach)*(1.-smoothstep(275.,346.,reach));
   float stage=reach< -400.?12.+(reach+400.)*.039:30.+reach*(reach<0.?.045:.06667);
   float wash=hazeNoise(p.xz*.24+p.y*.083);
   float sandbar=hazeNoise(p.xz*1.17+p.y*.3);
   float damp=1.-smoothstep(.14,2.6,p.y-stage+.87*(wash-.5));
   float foot=1.-smoothstep(1.5,5.1,p.y-stage+1.8*(wash-.5));
   float escarpment=smoothstep(24.,48.,across)*smoothstep(2.,15.,p.y-stage);
   float ledge=max(1.-smoothstep(.49,.86,n.y),escarpment*(1.-smoothstep(.84,.99,n.y)));
   vec3 slate=mix(vec3(.081,.113,.136),vec3(.35,.312,.25),.23+.52*wash+.19*sandbar);
   vec3 moss=mix(vec3(.079,.165,.087),vec3(.31,.395,.119),.66*wash+.27*sandbar);
   vec3 bank=mix(moss,slate,clamp(ledge+.31*damp+.23*sandbar,0.,1.));
   bank=mix(bank,mix(vec3(.112,.158,.144),vec3(.41,.366,.263),.62*wash+.35*sandbar),damp);
   float lip=(1.-smoothstep(19.,32.,across))*foot;
   painted=mix(painted,bank,mask*max(lip,.94*max(ledge,escarpment*.88)));
  }
  // Above the snow line, replace the entire meadow response, including its normalised pigment.
  if(p.z< -298. && p.y>32.){
   float north=-p.z;
   float wash=hazeNoise(p.xz*.038+p.y*.013);
   float fleck=hazeNoise(p.xz*.156+p.y*.067);
   float snowLine=smoothstep(120.,153.,p.y+10.*(wash-.48))*smoothstep(300.,364.,north);
   float axis=p.x+80.-.41*(north-638.)-3.3*sin((north-615.)*.083);
   float width=18.+4.*sin((north-597.)*.092)+6.*cos((north-649.)*.041);
   float bowl=smoothstep(583.,613.,north)*(1.-smoothstep(710.,750.,north));
   float firn=bowl*(1.-smoothstep(width+8.,width+45.,abs(axis)));
   float cover=smoothstep(.47,.725,n.y+.135*n.x+.28*(wash-.5)+.105*(fleck-.5)+.085*smoothstep(275.,311.,p.y));
   vec3 schist=mix(vec3(.079,.132,.225),vec3(.289,.34,.437),.64*wash+.36*fleck);
   float light=clamp(.28+.31*n.y+.17*dot(n,sunDirection)+.22*wash+.1*fleck,0.,1.);
   vec3 drift=mix(vec3(.313,.542,.784),vec3(.864,.953,1.),light);
   float flute=hazeNoise(vec2(p.x*.076+.023*p.y+wash*.4,north*.032+.066*p.y));
   drift*=.85+.12*wash+.084*fleck;
   float relief=smoothstep(165.,217.,p.y);
   // Wind-scoured slate and branching snow gullies follow the fall line on both flanks.
   vec2 gully=vec2(p.x+p.y*.21-n.x*p.y*.038,north*.69-p.y*.33);
   float crest=hazeNoise(gully*.058+wash*.65);
   float rib=abs(2.*hazeNoise(gully*vec2(.119,.049)+crest*.63)-1.);
   float ledge=relief*(1.-smoothstep(.61,.92,n.y));
   float wind=crest*.55+flute*.29+fleck*.16;
   cover=smoothstep(.12,.87,cover+ledge*1.43*(wind-.51));
   cover=mix(cover,.94,ledge*smoothstep(.53,.8,wind)*smoothstep(.29,.62,n.y));
   schist*=.64+.32*crest+.28*smoothstep(.26,.52,rib)+.25*fleck;
   drift*=1.+.27*(wind-.54)*relief;
   float shore=(1.-smoothstep(0.,4.6,abs(p.y-157.)))*(1.-smoothstep(1.,1.34,length((p.xz+vec2(20.,430.))/vec2(123.,84.))));
   drift=mix(drift,vec3(.49,.77,.84),.54*shore);
   vec3 mountain=mix(schist,drift,cover);
   float ice=bowl*(1.-smoothstep(width*.51,width+3.,abs(axis)+4.*(wash-.5)));
   float fissure=hazeNoise(vec2(axis*.062,north*.38+axis*.097+wash*1.32));
   vec3 blue=mix(vec3(.129,.392,.61),vec3(.7,.918,.986),smoothstep(.15,.75,fissure*.59+wash*.41));
   mountain=mix(mountain,blue,ice*.92);
   painted=mix(painted,mountain,max(snowLine,firn));
  }
  vec2 garden=(vec2(p.x,-p.z)+vec2(672.,432.))/vec2(448.,672.);
  if(min(garden.x,garden.y)>0. && max(garden.x,garden.y)<1.){
   vec3 dye=texture2D(beds,garden).rgb;
   float cover=dot(dye,vec3(1.));
   if(cover>.001){
    float fleck=hazeNoise(p.xz*2.43);
    float brush=hazeNoise(p.xz*vec2(.74,1.43)+fleck*.63);
    vec3 bloom=(dye.r*vec3(.99,.624,.058)+dye.g*vec3(.478,.239,.777)+dye.b*vec3(.97,.246,.377))/cover;
    float bracts=smoothstep(.17,.82,brush*.61+fleck*.39);
    bloom*=.77+.43*bracts;
    float petals=.43+.57*bracts+.21*smoothstep(12.,39.,dist);
    painted=mix(painted,bloom,min(.97,cover*petals)*(1.-slope));
   }
  }
  if(p.x < -613. && p.z>500. && p.y>0.){
   float cove=length((p.xz-vec2(-695.,569.))/vec2(73.,46.));
   float edge=1.-smoothstep(.62,1.04,cove+.16*hazeNoise(p.xz*.083));
   vec3 dune=vec3(.91,.709,.426)*(.88+.18*hazeNoise(p.xz*.38)+.052*hazeNoise(p.xz*2.4));
   painted=mix(painted,dune,edge*(1.-slope));
  }
 #endif
 #if defined(LAND) || defined(RUST)
  // At the wind arch replace the repeating triplanar print with bedding in world
  // coordinates. Distort height slowly along strike, split beds at vertical joints.
  float mesa=(1.-smoothstep(83.,145.,abs(p.x-468.)))*(1.-smoothstep(63.,127.,abs(p.z-326.)));
  mesa*=smoothstep(3.,23.,p.y)*rust;
  if(mesa>.001){
   vec2 along=vec2(p.x*.71+p.z*.67,p.z*.41-p.x*.93);
   float fault=hazeNoise(along*.069);
   float sweep=p.y+.041*along.x+.97*sin(along.y*.078)+fault*1.85;
   float vein=hazeNoise(vec2(sweep*.37,along.y*.017)+fault*.25);
   float clay=hazeNoise(vec2(sweep*.129,along.x*.009)+.18*fault);
   float chips=hazeNoise(along*.42+p.y*.13);
   float edge=1.-smoothstep(.18,1.46,fwidth(sweep));
   float split=smoothstep(.68,.84,hazeNoise(vec2(along.x*.4+fault,sweep*.071)));
   float seam=smoothstep(.66,.78,vein)*edge;
   vec3 iron=mix(vec3(.33,.071,.035),vec3(.89,.345,.13),clay);
   vec3 ochre=mix(original,iron,.49)*(.87+.18*chips+.17*vein-.22*split*edge);
   ochre+=vec3(.124,.059,.023)*seam;
   float ledge=hazeNoise(vec2(sweep*.81,along.y*.055)+.35*fault);
   float planes=hazeNoise(vec2(along.y*.22,sweep*.061)+clay*.34);
   float joint=1.-smoothstep(.012,.064,abs(planes-.42));
   ochre*=1.+edge*(.23*(ledge-.5)-.07*joint)+.23*(planes-.5);
   ochre+=vec3(.08,.045,.016)*edge*smoothstep(.7,.81,ledge);
   painted=mix(painted,ochre,mesa*(.27+.73*max(slope,1.-abs(n.y))));
  }
 #endif
 #ifdef LAND
  if(p.x>424. && p.x<681. && p.z>30. && p.z<292.){
   float arc=smoothstep(426.,469.,p.x)*(1.-smoothstep(605.,680.,p.x))*smoothstep(31.,87.,p.z)*(1.-smoothstep(267.,291.,p.z));
   float wash=hazeNoise(.127*p.xz);
   vec3 sandTone=mix(vec3(.63,.416,.193),vec3(.987,.79,.478),smoothstep(.03,1.63,p.y+.49*wash));
   sandTone*=.92+.11*wash+.067*hazeNoise(p.xz*1.93);
   painted=mix(painted,sandTone,arc*(1.-smoothstep(4.,10.,p.y+1.5*wash))*(1.-slope));
  }
 #endif
 #if defined(LAND) || defined(SEAROCK) || defined(SPIT)
  if(p.y<1.72 && p.y>-.8 && cameraPosition.y>=0.){
   // Warm mineral sand only. Keep basalt, quays and steep ochre cliffs dry.
   float beach=smoothstep(.67,.92,n.y)*smoothstep(.08,.23,painted.g-painted.b)
              *smoothstep(.21,.48,painted.g)*smoothstep(-.02,.06,painted.r-painted.g);
   #ifdef SPIT
    beach=smoothstep(.38,.8,n.y);
   #endif
   float run=swash(p.xz);
   float rise=p.y-.23*run-.22*(washMap.r+marks.r)-.19*(hazeNoise(p.xz*.43)-.5);
   float wet=beach*(1.-smoothstep(.04,1.31,rise));
   #ifdef SPIT
    // The exposed bar already carries a dark mineral fringe in vertex paint.
    wet*=.53;
   #endif
   vec3 eye=normalize(cameraPosition-p);
   float grazing=1.-clamp(dot(n,eye),0.,1.);
   float sheen=smoothstep(.83,.997,dot(reflect(-eye,n),sunDirection));
   painted*=mix(vec3(1.),vec3(.585,.553,.529),wet);
   painted+=wet*(1.-smoothstep(.04,.78,rise))*(.73+.27*run)*
            (vec3(.074,.112,.151)*(.3+grazing*grazing)+vec3(.145,.118,.081)*sheen);
   // A receding ripple washes a few centimetres uphill, across the mesh seam.
   vec2 strand=weatherNoise(p.xz*1.13+seconds*vec2(.13,.09));
   float lip=p.y-.116*run-.09*(strand.x-.5);
   float film=beach*(1.-smoothstep(-.01,.07,lip))*(1.-smoothstep(95.,290.,dist));
   painted=mix(painted,vec3(.62,.858,.83),film*(.38+.46*strand.y));
  }
 #endif
 return mix(painted,submergedBed,smoothstep(.0,1.48,-p.y));
}
