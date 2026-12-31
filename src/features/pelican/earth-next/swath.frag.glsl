uniform sampler2D petals;
varying vec2 coordinates;
void main(){
 vec4 paint=texture2D(petals,coordinates);
 if(paint.a<.41) discard;
 float light=.88+.42*coordinates.y+.19*hazeNoise(vSurvey.xz*.43);
 vec3 color=paint.rgb*light*mix(vec3(1.),vec3(.52,.61,.85),zones.z);
 float through=smoothstep(.24,.98,dot(normalize(vSurvey-cameraPosition),sunDirection));
 color+=paint.rgb*vec3(.38,.24,.085)*through*coordinates.y*(1.-zones.z);
 gl_FragColor=vec4(air(color),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
