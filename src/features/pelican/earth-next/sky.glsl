
void main(){
 vec3 dir=normalize(vSurvey-cameraPosition);
 float altitude=smoothstep(.0,.78,dir.y);
 vec3 upper=mix(vec3(.065,.36,.8),vec3(.12,.42,.75),zones.x);
 upper=mix(upper,vec3(.17,.16,.39),zones.y);
 upper=mix(upper,vec3(.016,.028,.114),zones.z);
 upper=mix(upper,vec3(.19,.34,.61),zones.w);
 vec3 sky=mix(horizon(),upper,altitude);
 vec2 p=dir.xz/max(.04,dir.y)*2.7;
 float a=hazeNoise(p)+.46*hazeNoise(p*2.7)+.21*hazeNoise(p*6.5);
 vec3 cloud=mix(vec3(1.6,1.52,1.42),vec3(1.7,.69,.28),zones.y);
 cloud=mix(cloud,vec3(.29,.22,.39),zones.z);
 sky=mix(sky,cloud,smoothstep(.91,1.32,a)*smoothstep(.03,.19,dir.y)*.68);
 float glow=clamp(dot(dir,normalize(vec3(-.86,.24,-.42))),0.,1.);
 sky+=vec3(1.,.66,.33)*(pow(glow,14.)*.34+pow(glow,900.)*2.)*(1.-zones.z);
 if(zones.z>.01){
   float w=dir.x*4.+dir.z*1.76+seconds*.073;
   float curtain=.36+.093*sin(w)+.047*sin(w*2.75+.65);
   float h=dir.y-curtain;
   float streak=.34+.55*hazeNoise(vec2(w*25.,h*2.+seconds*.1));
   float band=exp(-abs(h)*12.)*smoothstep(-.033,.02,h);
   band+=.39*exp(-abs(h-.13-.06*sin(w*3.))*19.);
   sky+=vec3(.12,.76,.49)*band*streak*zones.z;
   sky+=step(.997,hash21(floor(dir.xz/(.3+max(0.,dir.y))*203.)))*smoothstep(.21,.62,dir.y)*zones.z*.37;
 }
 gl_FragColor=vec4(sky,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
