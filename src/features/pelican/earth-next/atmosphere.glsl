varying vec3 vSurvey;
uniform vec4 zones;
uniform float seconds;
vec3 horizon(){
 vec3 base=mix(vec3(.57,.79,1.04),vec3(.87,.91,1.),zones.x);
 base=mix(base,vec3(1.18,.73,.51),zones.y);
 base=mix(base,vec3(.25,.23,.41),zones.z);
 return mix(base,vec3(1.2,.71,.74),zones.w);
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
vec3 air(vec3 light){
 vec3 ray=vSurvey-cameraPosition;
 float d=length(ray);
 float aerial=smoothstep(280.,940.,cameraPosition.y);
 float density=mix(.00068,.000017,aerial)*(1.-.26*zones.y);
 float height=exp(-pow(abs(vSurvey.y-139.)*.024,2.));
 float veil=height*smoothstep(95.,540.,d)*(.018+.14*hazeNoise(vSurvey.xz*.012));
 float amount=1.-exp(-d*density);
 amount+=smoothstep(2150.,4500.,d)*.12;
 amount=mix(amount,1.,smoothstep(3100.,8500.,d));
 return mix(light,horizon(),min(.98,amount+veil*(1.-.82*aerial)));
}
