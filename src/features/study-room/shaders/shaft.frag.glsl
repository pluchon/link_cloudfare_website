uniform vec3 uColor;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  // Softly feather all 4 edges so no hard geometric plane border ever slices across the window glass
  float topFade = (1.0 - smoothstep(0.56, 1.0, vUv.y));
  float botFade = smoothstep(0.0, 0.42, vUv.y);
  float latFade = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 2.6);
  // Grazing-angle fade hides the flat quad silhouette when viewed from the side
  float fresnel = pow(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 1.45);
  // Delicate dappled sunbeam shafts
  float rays = 0.72 + 0.28 * sin(vUv.x * 18.0 + vUv.y * 1.6) * cos(vUv.x * 9.0 - vUv.y * 0.9);
  float alpha = topFade * botFade * latFade * fresnel * rays * uOpacity;
  gl_FragColor = vec4(uColor, alpha);
}
