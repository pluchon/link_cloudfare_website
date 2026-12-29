#ifdef LAND
uniform int hoofCount;
uniform vec4 hoofShade[10];
#endif
uniform sampler2D meadow;
uniform sampler2D trail;
uniform sampler2D granite;
uniform sampler2D sandstone;
vec3 planar(sampler2D tile,vec3 p,vec3 w){
 return texture2D(tile,p.zy).rgb*w.x+texture2D(tile,p.xz).rgb*w.y+texture2D(tile,p.xy).rgb*w.z;
}
vec3 pigment(vec3 base){
 float dist=length(cameraPosition-vSurvey);
 float detail=1.-smoothstep(24.,240.,dist);
 #ifdef SEAROCK
  detail=1.-smoothstep(65.,620.,dist);
 #endif
 float snowVerge=smoothstep(427.,469.,-vSurvey.z)*(1.-smoothstep(490.,535.,-vSurvey.z))
    *smoothstep(118.,158.,vSurvey.x)*(1.-smoothstep(342.,391.,vSurvey.x));
 #ifdef LAND
  if(dist<52.){
   for(int i=0;i<hoofCount;i++){
    vec4 s=hoofShade[i];
    vec3 delta=vSurvey-s.xyz;
    float d=length(delta.xz+vec2(.085,.12))/s.w;
    base*=1.-.47*(1.-smoothstep(.08,1.23,d))*(1.-smoothstep(.32,.74,abs(delta.y)));
   }
  }
  base=mix(base,vec3(.72,.85,.96),snowVerge*smoothstep(158.,161.,vSurvey.y));
  detail*=1.-snowVerge*.94;
 #endif
 if(detail<=0.)return base;
 vec3 p=vSurvey;
 vec3 n=normalize(vWorldNormal);
 vec3 w=pow(abs(n),vec3(4.));
 w/=dot(w,vec3(1.));
 float slope=1.-smoothstep(.52,.84,abs(n.y));
 float rust=smoothstep(135.,335.,p.x)*smoothstep(73.,257.,p.z);
 float sand=1.-smoothstep(2.,11.,p.y);
 #ifdef TRAIL
  float shoulder=1.-smoothstep(.31,.47,base.r+.068*(hazeNoise(p.xz*1.6)-.5));
  sand=1.-.69*shoulder;slope=0.;rust=0.;
  base=mix(base,vec3(.28,.27,.103),shoulder*.64);
  float frost=smoothstep(118.,156.,p.y)*smoothstep(385.,451.,-p.z);
  base=mix(base,vec3(.84,.91,1.),frost);
  detail*=1.-.93*frost;
 #endif
 #ifdef GRANITE
  slope=1.;rust=0.;
 #endif
 #ifdef RUST
  slope=1.;rust=1.;
 #endif
 vec3 tone=mix(texture2D(meadow,p.xz/7.).rgb/vec3(.29,.31,.11),
               texture2D(trail,p.xz/4.).rgb/vec3(.59,.39,.21),sand);
 vec3 rock=mix(planar(granite,p/16.,w)/vec3(.35,.30,.27),
               planar(sandstone,p/22.,w)/vec3(.57,.21,.09),rust);
 #ifdef SEAROCK
  detail*=.52;
  if(p.z < -900.) detail*=.38;
 #endif
 float snow=smoothstep(150.,205.,p.y);
 detail*=1.-.78*snow;
 return base*mix(vec3(1.),clamp(mix(tone,rock,max(slope,rust)),.34,1.83),detail*(.62-.34*snow));
}
