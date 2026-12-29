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
 outgoingLight+=cap*(vec3(.13,.18,.22)+vec3(.36,.25,.13)*edge);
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
#ifdef VAPOR
 vec2 drift=vec2(vSurvey.x+vSurvey.z*.34,vSurvey.y-seconds*.74);
 outgoingLight=vec3(.92,1.,1.04);
 diffuseColor.a=(.055+.117*hazeNoise(drift*1.42))*abs(dot(normalize(cameraPosition-vSurvey),normalize(vWorldNormal)));
#endif
#ifdef RIVER
 diffuseColor.a=1.-smoothstep(682.,752.,vSurvey.z+9.*hazeNoise(vSurvey.xz*.084));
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
 outgoingLight+=diffuseColor.rgb*(1.35+zones.z*4.);
#endif
#ifdef HARBOR
 vec3 lamp=texture2D(map,vMapUv).rgb;
 // Each painted floor has five bays. Exclude the awnings, plaster and all roof/stone UVs.
 float floorV=vMapUv.y*6.;
 float row=floor(floorV), y=fract(floorV);
 float bay=abs(fract(vMapUv.x*5.)-.5);
 float width=row<.5?.315:(row<1.5?.14:(row<2.5?.155:.19));
 float pane=(1.-smoothstep(width-.015,width+.005,bay))*float(row<4.);
 pane*=smoothstep(row<.5?.42:.22,row<.5?.45:.29,y)*(1.-smoothstep(row>2.5?.93:.76,row>2.5?.96:.81,y));
 float gold=smoothstep(.23,.68,lamp.r)*smoothstep(.095,.38,lamp.g)*smoothstep(.038,.20,lamp.g-lamp.b);
 float aqua=step(2.5,row)*smoothstep(.31,.59,lamp.g)*smoothstep(.26,.46,lamp.b)*(1.-gold);
 outgoingLight+=zones.z*pane*(gold*vec3(1.46,.62,.14)+aqua*vec3(.46,.97,1.06));
#endif
#ifdef PRISM
 outgoingLight+=diffuseColor.rgb*.62+vec3(.03,.18,.24)*pow(1.-abs(dot(normalize(vWorldNormal),normalize(cameraPosition-vSurvey))),2.);
#endif
#ifdef ICE
 float apron=(1.-smoothstep(162.11,162.4,vSurvey.y))*smoothstep(161.8,162.,vSurvey.y);
 if(vSurvey.x>339. && vSurvey.y<162.2) apron=1.;
 float frost=1.-smoothstep(149.,185.,vSurvey.x+2.*hazeNoise(vSurvey.xz*.65));
 frost+=smoothstep(320.,354.,vSurvey.x+3.*hazeNoise(vSurvey.xz*.44));
 vec3 eye=normalize(cameraPosition-vSurvey);
 float fresnel=pow(1.-abs(eye.y),4.);
 float vein=hazeNoise(vSurvey.xz*vec2(.24,1.7));
 float bounce=1.-smoothstep(169.,179.,vSurvey.y);
 outgoingLight+=diffuseColor.rgb*(.11+.14*bounce);
 outgoingLight*=1.-smoothstep(173.,215.,vSurvey.y)*.17;
 outgoingLight+=apron*(.06*vein+fresnel*vec3(.24,.36,.49));
 outgoingLight=mix(outgoingLight,vec3(.88,.97,1.04),apron*clamp(frost+.08*vein,0.,1.));
#endif
#ifdef SHAFT
 float fade=smoothstep(161.8,167.,vSurvey.y)*(1.-smoothstep(173.,180.,vSurvey.y));
 if(vSurvey.x>500.)fade=1.-smoothstep(5.,209.,length(vSurvey.xz-vec2(806.,-555.)));
 outgoingLight=diffuseColor.rgb;
 diffuseColor.a=.053*fade*abs(dot(normalize(cameraPosition-vSurvey),normalize(vWorldNormal)));
#endif
#ifdef REFLECTION
 outgoingLight=vec3(1.,.47,.11);
 diffuseColor.a=zones.z*(.26+.18*sin(seconds*2.+vSurvey.z*4.));
#endif
#ifdef BLOOMFIELD
 vec2 q=vSurvey.xz*5.;
 float petal=length(fract(q)-.5);
 outgoingLight*=.72+.42*hazeNoise(q*.3);
 outgoingLight+=vec3(.36,.23,.08)*(1.-smoothstep(.06,.23,petal));
#endif
#ifdef LAND
 // Catch wind-blown snow on shelves flanking the northern icefall.
 float basin=(1.-smoothstep(19.,62.,abs(vSurvey.x+80.-.41*(-vSurvey.z-638.))))*
              smoothstep(597.,641.,-vSurvey.z)*(1.-smoothstep(696.,745.,-vSurvey.z));
 float driftSnow=smoothstep(.29,.64,normalize(vWorldNormal).y+.22*hazeNoise(vSurvey.xz*.113));
 outgoingLight=mix(outgoingLight,mix(vec3(.15,.21,.29),vec3(.74,.83,.91),driftSnow),basin*.69);
#endif
#ifdef FARRANGE
 // Keep a muted, layered skyline when normal distance fog is nearly opaque.
 float distRange=distance(cameraPosition,vSurvey);
 float overhead=smoothstep(420.,1520.,cameraPosition.y);
 float relief=smoothstep(0.,210.,vSurvey.y);
 vec3 cool=mix(vec3(.05,.12,.19),vec3(.14,.23,.32),relief);
 vec3 haze=mix(horizon()*vec3(.54,.68,.81),cool,overhead);
 vec3 folded=mix(haze,outgoingLight,.21+.14*overhead);
 float ridgeFog=smoothstep(1400.,5100.,distRange);
 outgoingLight=mix(folded,horizon(),(.46+.49*ridgeFog)*(1.-overhead));
 outgoingLight=mix(outgoingLight,air(folded),overhead*.69);
#elif defined(SEAROCK) || defined(DRIFTICE)
 float faint=smoothstep(650.,1550.,distance(cameraPosition,vSurvey));
 outgoingLight=mix(outgoingLight,air(outgoingLight),.61+.39*faint);
#else
 outgoingLight=air(outgoingLight);
#endif
