uniform sampler2D tDiffuse;
uniform vec2 uSun;
uniform float uRays;
uniform vec3 uRayColor;
uniform vec3 uShade;
uniform vec3 uLight;
uniform float uVignette;
uniform float uSaturation;
uniform float uAspect;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
void main() {
  vec3 color = texture2D(tDiffuse, vUv).rgb;
  if (uRays > 0.001) {
    vec2 toSun = vUv - uSun;
    float reach = length(toSun * vec2(uAspect, 1.0));
    if (reach < 0.62) {
      const int SAMPLES = 16;
      vec2 rayStep = toSun / float(SAMPLES);
      vec2 at = vUv - rayStep * ign(gl_FragCoord.xy);
      float fade = 1.0;
      vec3 shafts = vec3(0.0);
      for (int i = 0; i < SAMPLES; i++) {
        vec2 suv = clamp(at, 0.001, 0.999);
        float fromSun = length((suv - uSun) * vec2(uAspect, 1.0));
        float sunCone = (1.0 - smoothstep(0.02, 0.14, fromSun)) * smoothstep(0.18, 0.42, suv.y);
        if (sunCone > 0.001) {
          vec3 seen = texture2D(tDiffuse, suv).rgb;
          float bright = smoothstep(1.06, 1.48, luma(seen));
          shafts += min(seen, vec3(1.20)) * bright * sunCone * fade;
        }
        at -= rayStep;
        fade *= 0.93;
      }
      float envelope = 1.0 - smoothstep(0.04, 0.54, reach);
      color += (shafts / float(SAMPLES)) * uRayColor * uRays * 0.24 * envelope * envelope;
    }
  }
  float l = luma(color);
  color = mix(color, color * uShade, (1.0 - smoothstep(0.02, 0.5, l)) * 0.18);
  color = mix(color, color * uLight, smoothstep(0.45, 1.25, l) * 0.12);
  color = mix(vec3(luma(color)), color, uSaturation);
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  color *= 1.0 - uVignette * smoothstep(0.46, 1.20, length(q));
  // Subtle interleaved gradient noise dithering eliminates 8-bit sky/glow banding rings
  color += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}
