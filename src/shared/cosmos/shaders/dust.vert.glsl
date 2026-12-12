  ${warpGlsl}
  attribute float aRadius;
  attribute float aAngle;
  attribute float aLift;
  attribute float aSeed;

  uniform float uTime;
  uniform float uDive;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec3 uDiskN;
  uniform vec3 uDiskU;
  uniform vec3 uDiskV;

  varying float vSeed;
  varying float vFade;
  varying float vHeat;

  void main() {
    float fall = clamp(uDive * 1.7 - aSeed * 0.7, 0.0, 1.0);
    fall = fall * fall * (3.0 - 2.0 * fall);
    float r = mix(aRadius, 0.9, fall);

    float a = aAngle + uTime * 2.6 * pow(r, -1.5) + fall * fall * 9.0;
    float lift = aLift * (1.0 - fall);
    float sc = max(uWarpScale, 1e-4);
    // 和星空一样被透镜弯折、被光行差往前收拢
    vec3 p = spaceWarp(uWarpCenter + ((uDiskU * cos(a) + uDiskV * sin(a)) * r + uDiskN * lift) * sc);

    // 黑洞是画在背景上的，粒子却总盖在它前面。弯折之后视线还穿过阴影的粒子一律藏起来
    vec3 toP = p - cameraPosition;
    float miss = length(cross(normalize(toP), normalize(uWarpCenter - cameraPosition)));
    float hidden = 1.0 - smoothstep(2.4 * sc, 3.0 * sc, miss);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(uSize * uPixelRatio * (1.0 + fall * 2.0) * sc / max(-mv.z, 0.25), 26.0);

    vSeed = aSeed;
    vHeat = clamp(3.0 / r, 0.0, 1.0);
    // 落到视界附近以及贴近镜头前方时柔顺收掉，避免贴着盘面巡航出现大光斑
    vFade = smoothstep(1.2, 2.6, r) * smoothstep(0.8 * sc, 2.8 * sc, -mv.z) * (1.0 - hidden);
  }
