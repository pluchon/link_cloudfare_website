uniform float seconds;
uniform float reach;
varying vec2 coordinates;
varying vec3 vSurvey;
void main(){
 vec3 root=instanceMatrix[3].xyz;
 float d=distance(root,cameraPosition);
 float envelope=smoothstep(17.,26.,d)*(1.-smoothstep(reach-16.,reach,d));
 vec3 q=position;
 float gust=sin(dot(root.xz,vec2(.38,.24))+1.63*seconds);
 q.x+=.125*gust*uv.y;
 q.y=(q.y+.28)*envelope-.28;
 q.xz*=.78+.22*envelope;
 vSurvey=(modelMatrix*instanceMatrix*vec4(q,1.)).xyz;
 coordinates=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(vSurvey,1.);
}
