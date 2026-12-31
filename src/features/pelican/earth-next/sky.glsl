uniform sampler2D billows;
vec3 cumulus(vec3 sky,vec3 dir,float alignment){
 if(dir.y<.009 || dir.y>.92)return sky;
 vec2 axis=normalize(dir.xz);
 float longitude=atan(axis.y,axis.x)*.15915494+.46+.00016*seconds;
 vec2 uv=vec2(longitude,asin(dir.y)*.84882636);
 // Carry the fine breakup only on the silhouette. The broad penumbra
 // follows a softer mip of the same relief, independent of the edge grain.
 vec2 p=axis*(28.+dir.y*40.)+seconds*.023;
 vec2 curl=weatherNoise(p*.64)-.5;
 uv+=vec2(.0026,.013)*curl;
 vec4 body=textureLod(billows,uv,1.48);
 float fringe=1.-smoothstep(.015,.31,body.b);
 vec2 flyaway=(weatherNoise(p*2.76)-.5)*vec2(.0024,.006);
 vec4 shape=mix(body,textureLod(billows,uv+flyaway*fringe,.32),fringe);
 if(shape.a<.003)return sky;
 vec2 n=(shape.rg/max(.55,shape.a)-.5)*2.;
 vec3 side=vec3(-axis.y,0.,axis.x);
 vec3 up=normalize(vec3(-axis.x*dir.y,length(dir.xz),-axis.y*dir.y));
 vec3 normal=n.x*side+n.y*up-sqrt(max(0.,1.-dot(n,n)))*dir;
 float lambert=dot(normal,sunDirection);
 float crown=smoothstep(-.16,.55,.77*normal.y+.38*lambert+.105*curl.y);
 float base=smoothstep(.04,.29,dir.y);
 float scattering=clamp(.026+.052*base+.74*crown+.18*(1.-shape.b),0.,1.);
 vec3 shade=mix(vec3(.279,.388,.69),vec3(.307,.198,.385),zones.y);
 vec3 top=mix(vec3(1.77,1.638,1.417),vec3(2.11,.915,.335),zones.y);
 shade=mix(shade,vec3(.045,.045,.131),zones.z);
 top=mix(top,vec3(.237,.19,.311),zones.z);
 vec3 cloud=mix(shade,top,scattering);
 float thin=1.-smoothstep(.01,.47,shape.b);
 float silver=thin*thin*smoothstep(.58,.99,alignment)*smoothstep(-.54,.32,lambert+.42*n.y);
 cloud+=top*silver*1.18;
 float opacity=shape.a*smoothstep(.009,.093,dir.y)*(.8+.17*base-.57*zones.z);
 return mix(sky,cloud,opacity);
}

void main(){
 vec3 dir=normalize(vSurvey-cameraPosition);
 float altitude=smoothstep(.0,.76,dir.y);
 vec3 upper=mix(vec3(.043,.266,.695),vec3(.052,.332,.77),zones.x);
 upper=mix(upper,vec3(.136,.141,.397),zones.y);
 upper=mix(upper,vec3(.013,.023,.094),zones.z);
 upper=mix(upper,vec3(.079,.303,.686),zones.w);
 float glow=clamp(dot(dir,sunDirection),0.,1.);
 vec3 sky=mix(horizon(),upper,altitude)+forwardGlow(glow);
 vec3 disk=mix(vec3(1.,.833,.486),vec3(1.,.594,.19),zones.y);
 disk=mix(disk,vec3(.32,.48,.833),zones.z);
 sky+=disk*(.86*pow(glow,350.)+6.*smoothstep(.99982,.99994,glow));
 sky=cumulus(sky,dir,glow);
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
 if(cameraPosition.y<0.) sky=submerged(vec3(0.),dir*15000.);
 gl_FragColor=vec4(sky,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
