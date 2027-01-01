if (vWarpCull > 0.001) discard;
      if (vTe2 > 0.0) {
        vec3 fDir = normalize(vWarpRel);
        vec3 h = normalize(uWarpCenter - cameraPosition);
        float fTheta = acos(clamp(dot(fDir, h), -1.0, 1.0));
        vec3 uDir = normalize(vOrigRel);
        float ub = acos(clamp(dot(uDir, h), -1.0, 1.0));
        vec3 sW = fDir - h * dot(fDir, h);
        vec3 sU = uDir - h * dot(uDir, h);
        float align = dot(sW, sU) / max(length(sW) * length(sU), 1e-6);
        if (uWarpImage < 0.5) {
          float exactTheta = 0.5 * (ub + sqrt(ub * ub + 4.0 * vTe2));
          if (fTheta < 0.94 * exactTheta || align < 0.72) discard;
        } else {
          if (align > -0.72) discard;
        }
      }
      gl_FragColor.rgb *= vWarpTint;
      #include <tonemapping_fragment>
