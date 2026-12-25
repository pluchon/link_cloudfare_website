vec3 lmOpen = mix(
  texture2D( uLightmapA, vLightMapUv ).rgb,
  texture2D( uLightmapB, vLightMapUv ).rgb,
  uLightmapMix
);
vec3 lmClosed = texture2D( uCurtainClosedLm, vLightMapUv ).rgb;
vec3 lmRgb = mix(lmOpen, lmClosed, uCurtainCloseMix);
vec4 lightMapTexel = vec4(lmRgb * uCurtainDim, 1.0);
