varying vec3 vSurvey;
uniform vec4 zones;
uniform float seconds;
uniform vec3 sunDirection;
uniform sampler2D weather;
#if defined(HARBOR) || defined(CRAFT) || defined(MASONRY) || defined(ASHLAR) || defined(VIADUCT)
 #define QUAY_RECEIVER
 uniform sampler3D portLight;
#endif
vec2 weatherNoise(vec2 p){
 vec2 f=fract(p);
 return textureLod(weather,(floor(p)+f*f*(3.-2.*f)+.5)/256.,0.).rg;
}
#if defined(OCEAN) || defined(LAND) || defined(SEAROCK) || defined(SPIT)
// Slow common wave phase across the dry and submerged sides of the beach.
float swash(vec2 p){
 vec2 drift=weatherNoise(p*.095+seconds*vec2(.034,-.02))-.5;
 return .5+.5*sin(1.12*seconds+dot(p,vec2(.17,.09))+drift.x*2.8+drift.y*1.1);
}
#endif
vec3 horizon(){
 vec3 base=mix(vec3(.39,.683,.965),vec3(.49,.742,.98),zones.x);
 base=mix(base,vec3(1.16,.557,.298),zones.y);
 base=mix(base,vec3(.262,.204,.377),zones.z);
 return mix(base,vec3(.455,.736,.984),zones.w);
}
// Shared circumsolar haze. Drop the narrow lobe on land to keep the
// silhouette of a sunward ridge distinct from the disk behind it.
vec3 forwardGlow(float alignment){
 float g=max(0.,alignment);
 float g2=g*g;
 float g4=g2*g2;
 float g8=g4*g4;
 float g16=g8*g8;
 vec3 tint=mix(vec3(1.,.761,.43),vec3(1.,.49,.15),zones.y);
 tint=mix(tint,vec3(.25,.387,.7),zones.z);
 return tint*(.095*g4*g+.31*g16*g16);
}
float hash21(vec2 p){
 vec3 a=fract(vec3(p.xyx)*.1031);
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float hazeNoise(vec2 p){
 vec2 i=floor(p), t=fract(p);t=t*t*(3.-2.*t);
 return mix(mix(hash21(i),hash21(i+vec2(1,0)),t.x),
            mix(hash21(i+vec2(0,1)),hash21(i+1.),t.x),t.y);
}
// Water-column scattering depends on the ray, not the regional sky.
vec3 submerged(vec3 light,vec3 ray){
 float d=max(length(ray),.001);
 float deep=smoothstep(0.,162.,-cameraPosition.y);
 float up=clamp(ray.y/d*.5+.5,0.,1.);
 vec3 mist=mix(vec3(.009,.072,.129),vec3(.048,.43,.53),up*up);
 mist=mix(mist,vec3(.008,.034,.108)*(.71+up),deep*.88);
 vec3 trans=exp(-d*mix(vec3(.019,.008,.006),vec3(.013,.007,.004),deep));
 return mix(mist,light,trans);
}
vec3 air(vec3 light){
 vec3 ray=vSurvey-cameraPosition;
 float d=length(ray);
 float aerial=smoothstep(280.,940.,cameraPosition.y);
 float density=mix(.000465,.000034,aerial)*(1.-.24*zones.y-.16*zones.w);
 float veil=0.;
 if(d>95. && abs(vSurvey.y-139.)<95. && aerial<1.){
  float height=(vSurvey.y-139.)*.024;
  veil=exp(-height*height)*smoothstep(95.,540.,d)*(.009+.048*weatherNoise(vSurvey.xz*.012).x);
 }
 float amount=1.-exp(-d*density);
 amount+=smoothstep(2150.,4500.,d)*.12;
 amount=mix(amount,1.,smoothstep(3100.,8500.,d));
 float sunward=dot(ray/max(.001,d),sunDirection);
 vec3 scatter=mix(vec3(.128,.387,.694),horizon(),.31+.69*smoothstep(600.,4350.,d));
 scatter=mix(scatter,horizon(),max(zones.z,zones.y)*.84);
 scatter+=forwardGlow(sunward);
 return mix(light,scatter,min(.987,amount+veil*(1.-aerial)));
}
