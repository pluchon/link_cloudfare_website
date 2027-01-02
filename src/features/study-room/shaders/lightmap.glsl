// Keep the night contribution independent of the shared closed-curtain map.
vec3 bounce = vec3(0.0);
float open = 1.0 - uLightmapMix;
if (uDayWeights.x * open > 0.0) bounce += texture2D( uLightmapA, vLightMapUv ).rgb * (uDayWeights.x * open);
if (uDayWeights.y * open > 0.0) bounce += texture2D( uSunsetLm, vLightMapUv ).rgb * (uDayWeights.y * open);
if (uDayWeights.z > 0.0) bounce += texture2D( uNightLm, vLightMapUv ).rgb * uDayWeights.z;
if (uLightmapMix > 0.0) bounce += texture2D( uCurtainClosedLm, vLightMapUv ).rgb * (uLightmapMix * (1.0 - uDayWeights.z));
vec4 lightMapTexel = vec4(bounce * uCurtainDim, 1.0);
