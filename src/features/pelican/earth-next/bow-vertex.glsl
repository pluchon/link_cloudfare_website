uniform float time;
uniform float power;
varying vec2 st;
void main(){
 st=uv;
 vec3 p=position;
 float wave=sin(st.x*31.-time*5.+sign(p.z))+.4*sin(st.x*55.-time*6.);
 float crest=1.-smoothstep(.0,.48,abs(st.y-.34-.11*wave));
 p.y+=power*(1.-st.x)*smoothstep(0.,.13,st.x)*crest*(1.17+.23*wave);
 p.z+=sign(p.z)*st.y*.38*wave;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}
