varying vec2 st;
uniform float time;
uniform float power;
void main(){
 float u=st.x,v=st.y;
 float chop=sin(u*51.-time*6.+v*6.)+.53*cos(u*97.-time*9.-v*13.);
 float lace=sin(u*167.-time*14.+v*26.+chop*3.)*sin(v*43.-u*13.+chop*2.);
 float roll=1.-smoothstep(.07,.44,abs(v-.36-.12*chop));
 float alpha=smoothstep(.015,.11,u)*(1.-smoothstep(.24,.99,u))*(1.-smoothstep(.65,1.,v));
 float fleck=smoothstep(.33,.72,lace+.26*chop);
 gl_FragColor=vec4(mix(vec3(.56,.89,.9),vec3(.97,1.,1.),roll),alpha*power*(.32+.53*roll+.25*fleck+.13*chop));
}
