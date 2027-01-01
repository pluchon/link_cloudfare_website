uniform float uOpacity;
attribute vec3 aVeilWarm;
attribute vec3 aVeilCool;
attribute float aVeilSeed;
attribute float aVeilGain;

varying vec2 vUv;
varying vec3 vWarm;
varying vec3 vCool;
varying float vSeed;
varying float vGain;
varying float vNearFade;
varying vec3 vObjPos;
varying vec3 vCamFwdObj;
varying float vRadiusObj;

void main() {
  vUv = uv - 0.5;
  vWarm = aVeilWarm;
  vCool = aVeilCool;
  vSeed = aVeilSeed;
  vGain = aVeilGain;

  vec3 centerObj = vec3(0.0);
  float radiusObj = 0.5;
  #ifdef USE_INSTANCING
    centerObj = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    radiusObj = length((instanceMatrix * vec4(0.5, 0.0, 0.0, 0.0)).xyz);
  #endif

  // modelViewMatrix 为星图均匀缩放 + 相机刚体旋转，其前三行即相机右/上/前轴在星图 3D 对象空间中的方向
  vec3 camRightObj = normalize(vec3(modelViewMatrix[0][0], modelViewMatrix[1][0], modelViewMatrix[2][0]));
  vec3 camUpObj = normalize(vec3(modelViewMatrix[0][1], modelViewMatrix[1][1], modelViewMatrix[2][1]));
  vec3 camFwdObj = normalize(vec3(modelViewMatrix[0][2], modelViewMatrix[1][2], modelViewMatrix[2][2]));

  // 各向同性球形截面：外轮廓天然无方向性，片元按星图 3D 坐标采样使云团在宇宙空间中绝对静止
  vec3 vertexObj = centerObj + (camRightObj * position.x + camUpObj * position.y) * (radiusObj * 2.0);
  vec3 centerMV = (modelViewMatrix * vec4(centerObj, 1.0)).xyz;
  float radiusMV = length((modelViewMatrix * vec4(radiusObj, 0.0, 0.0, 0.0)).xyz);
  float dist = length(centerMV);

  // 镜头贴近单团星云内部或整层透明时直接在顶点阶段裁出视锥，零片元开销
  vNearFade = smoothstep(radiusMV * 0.55, radiusMV * 1.65, dist);
  if (uOpacity * vNearFade <= 0.004) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vObjPos = vertexObj;
  vCamFwdObj = camFwdObj;
  vRadiusObj = radiusObj;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(vertexObj, 1.0);
}
