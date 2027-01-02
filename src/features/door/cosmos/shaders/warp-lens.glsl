uniform float uWarpBeta;
  uniform vec3 uWarpCenter;
  uniform float uWarpScale;
  varying vec3 vWarpTint;

  vec3 spaceWarp(vec3 world) {
    vWarpTint = vec3(1.0);
    float sc = max(uWarpScale, 1e-4);
    vec3 camHole = (cameraPosition - uWarpCenter) / sc;
    vec3 worldHole = (world - uWarpCenter) / sc;
    vec3 rel = world - cameraPosition;
    float ds = length(rel);
    if (ds < 1e-4) return world;
    vec3 dir = rel / ds;

    float dl = length(camHole);
    vec3 h = -camHole / max(dl, 1e-4);
    float z = dot(worldHole, h);
    // Smooth finite-source approximation shared with lensPoint. Bounded
    // magnification across the optical axis keeps adjacent triangles adjacent.
    if (z > 0.0 && dl > 1e-4) {
      float cb = clamp(dot(dir, h), -1.0, 1.0);
      vec3 side = dir - h * cb;
      float b = length(side);
      float te2 = min(2.0 * z / (dl * (dl + z)), 1.0);
      float gain = te2 / max(b*b + te2, 1e-7);
      dir = normalize(dir + side * gain);
    }

    if (uWarpBeta > 0.001) {
      vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
      float c = dot(dir, fwd);
      float seen = (c + uWarpBeta) / (1.0 + uWarpBeta * c);
      vec3 side = dir - fwd * c;
      float sl = length(side);
      side = sl > 1e-5 ? side / sl : vec3(0.0);
      dir = normalize(fwd * seen + side * sqrt(max(1.0 - seen * seen, 0.0)));
      float gamma = inversesqrt(1.0 - uWarpBeta * uWarpBeta);
      float dop = gamma * (1.0 + uWarpBeta * seen);
      vWarpTint = clamp(pow(dop, 1.2), 0.25, 3.0) * mix(vec3(1.25, 0.7, 0.55), vec3(0.65, 0.85, 1.4), smoothstep(0.6, 2.5, dop));
    }

    return cameraPosition + dir * ds;
  }
