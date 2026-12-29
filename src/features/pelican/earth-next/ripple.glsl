varying vec2 local;
varying float age;
void main(){
 float radius=length(local);
 float a=atan(local.y,local.x);
 float wind=.022*sin(a*7.+3.*age)+.012*cos(a*13.-age*4.);
 float fringe=smoothstep(.28,.57,radius);
 float u=radius+wind*fringe;
 float ring=1.-smoothstep(.012,.075,abs(u-.86));
 float inner=1.-smoothstep(.01,.053,abs(u-.61+age*.16));
 float mist=(1.-smoothstep(.18,.76,u))*(1.-smoothstep(0.,.54,age));
 float glint=.73+fringe*(.23*sin(9.*a+1.5)+.12*sin(a*18.));
 gl_FragColor=vec4(.89,.99,1.,(ring*.83+inner*.51+mist*.67)*glint*(1.-age));
}
