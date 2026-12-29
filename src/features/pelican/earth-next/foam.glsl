varying vec2 st;
uniform float time;
void main(){
 float a=1.-st.y;
 float x=abs(st.x*2.-1.);
 float r=sin(87.*a-time*3.+x*7.)+.55*sin(161.*a+st.x*33.-time*4.);
 float edge=.63+.11*min(a*4.,1.)+.032*r;
 float wash=1.-smoothstep(.015,.19,abs(x-edge));
 float fizz=(1.-smoothstep(.03,.59,x))*smoothstep(.21,.32,a);
 float alpha=smoothstep(.01,.18,a)*(1.-smoothstep(.23,1.,a));
 gl_FragColor=vec4(.87,1.,1.,alpha*(wash*.58+fizz*.39)*(.74+.24*r));
}
