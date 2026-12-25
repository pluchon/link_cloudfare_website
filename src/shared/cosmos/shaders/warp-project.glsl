#include <project_vertex>
    vec4 warpPos = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      warpPos = instanceMatrix * warpPos;
    #endif
    warpPos = modelMatrix * warpPos;
    mvPosition = viewMatrix * vec4(spaceWarp(warpPos.xyz), 1.0);
    gl_Position = warpClip(projectionMatrix * mvPosition);
