uniform vec4 zones;
void main(){
 float r=length(gl_PointCoord-.5)*2.;
 float halo=.37*exp(-3.8*r)+.11*(1.-smoothstep(.02,1.,r));
 gl_FragColor=vec4(1.,.55,.16,halo*(.06+zones.z));
}
