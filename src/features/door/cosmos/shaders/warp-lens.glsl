uniform float uWarpBeta;
  uniform float uWarpImage;
  uniform vec3 uWarpCenter;
  uniform float uWarpScale;
  varying vec3 vWarpTint;
  varying float vWarpCull;
  varying vec3 vWarpRel;
  varying vec3 vOrigRel;
  varying float vTe2;
  float warpCull = 0.0;

  // 这个顶点没有次像：扔到裁剪空间外面，再配合片元 discard 彻底裁掉跨界三角形
  vec4 warpClip(vec4 clip) {
    vWarpCull = warpCull;
    return warpCull > 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : clip;
  }

  vec3 spaceWarp(vec3 world) {
    vWarpTint = vec3(1.0);
    vTe2 = 0.0;
    warpCull = 0.0;
    float sc = max(uWarpScale, 1e-4);
    vec3 camHole = (cameraPosition - uWarpCenter) / sc;
    vec3 worldHole = (world - uWarpCenter) / sc;
    vec3 rel = world - cameraPosition;
    vOrigRel = rel;
    float ds = length(rel);
    if (ds < 1e-4) {
      vWarpRel = rel;
      return world;
    }
    vec3 dir = rel / ds;

    float dl = length(camHole);
    vec3 h = -camHole / max(dl, 1e-4);
    float z = dot(worldHole, h);
    if (z > 0.0) {
      float cb = clamp(dot(dir, h), -1.0, 1.0);
      float b = acos(cb);
      float te2 = min(2.0 * z / (dl * (dl + z)), 1.0);
      vTe2 = te2;
      vec3 side = dir - h * cb;
      float sl = length(side);
      // 极近轴平滑导引（0.14·θE）：完整保留广义相对论爱因斯坦环的强引力弯曲变形，
      // 同时让几乎完全侧视的轨道线在正后方拥有平滑的转弯曲率，配合 2048 段采样画出圆润光弧
      vec3 upH = vec3(0.0, 1.0, 0.0) - h * h.y;
      float upLen = length(upH);
      if (upLen > 1e-4) {
        upH /= upLen;
        float sy = dot(side, upH);
        float sgn = sy >= 0.0 ? 1.0 : -1.0;
        float minSy = 0.14 * sqrt(te2);
        if (abs(sy) < minSy) {
          side += upH * (sgn * sqrt(sy * sy + minSy * minSy) - sy);
          sl = length(side);
          b = max(b, sl);
          vOrigRel = (h * cb + side) * ds;
        }
      }
      float root = sqrt(b * b + 4.0 * te2);
      if (uWarpImage > 0.5) {
        if (b * b > 6.25 * te2 || b * b < 0.08 * te2) warpCull = 1.0;
        float edge = 1.02 * asin(min(2.6 * sqrt(max(1.0 - 1.0 / max(dl, 1.01), 0.0)) / max(dl, 1.01), 1.0));
        float t = max(0.5 * (root - b), edge);
        if (sl > 1e-5) dir = h * cos(t) - side / sl * sin(t);
      } else {
        float t = min(0.5 * (b + root), 3.14);
        if (sl > 1e-5) dir = h * cos(t) + side / sl * sin(t);
      }
    } else if (uWarpImage > 0.5) {
      warpCull = 1.0;
    }

    if (uWarpBeta > 0.001) {
      vTe2 = 0.0;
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

    vWarpRel = dir * ds;
    return cameraPosition + vWarpRel;
  }
