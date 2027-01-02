precision highp float;
uniform float uOpacity;
uniform float uTime;
varying vec3 vWorld;

float pulseProfile(float x) {
  return exp(-x*x);
}

const float PI = 3.14159265;
const float TWO_PI = 6.2831853;
const float R0 = 20.0;
const float ROUT = 196.0;
// 黄金分割对数螺线增长率 B = 2 * ln(phi) / pi，每旋 90° 半径严格乘以 phi (1.6180339)
const float B_SPIRAL = 0.30634896;
const float SPIRAL_OFF = -0.6;
const float MAX_THETA = 7.4508; // ln(196 / 20) / B_SPIRAL
const float FINIAL_R = 232.0; // 黄金扫描线镂空菱镖箭首基准半径（超出 224 主方位尖针）
// 黄金螺线与 6 枚 φ 环交点的编译期常量坐标，免去每像素重复 cos/sin
const float COS_OFF = 0.82533561;
const float SIN_OFF = -0.56464247;
const vec2 GOLD_N0 = vec2(COS_OFF, SIN_OFF) * 20.0;
const vec2 GOLD_N1 = vec2(-SIN_OFF, COS_OFF) * 32.36;
const vec2 GOLD_N2 = vec2(-COS_OFF, -SIN_OFF) * 52.36;
const vec2 GOLD_N3 = vec2(SIN_OFF, -COS_OFF) * 84.72;
const vec2 GOLD_N4 = vec2(COS_OFF, SIN_OFF) * 137.08;
const vec2 GOLD_N5 = vec2(0.8431823, 0.5376277) * ROUT; // cos/sin(-0.6 + 7.4508)

// 精准 1px 欧氏抗锯齿发丝线（按真实像素距离收敛，彻底消除远距与斜视角糊边）
float crispLine(float dPx, float halfPx) {
  return 1.0 - smoothstep(max(halfPx - 0.34, 0.0), halfPx + 0.54, dPx);
}

// 沿任意世界平面单位法向 n 的真实屏幕空间梯度（世界单位 / 屏幕像素）
float gradDir(vec2 n, vec2 wx, vec2 wz) {
  return max(length(n.x * wx + n.y * wz), 1e-4);
}

// 利用预求逆雅可比行向量把世界平面位移 dXZ 直接映射为屏幕像素长度（单次求逆复用，省去 8 次冗余除法）
float pxLenInv(vec2 dXZ, vec2 invR0, vec2 invR1) {
  return length(vec2(dot(invR0, dXZ), dot(invR1, dXZ)));
}

float ringStroke(float r, float target, float gR, float halfPx) {
  return crispLine(abs(r - target) / gR, halfPx);
}

void main() {
  if (uOpacity <= 0.002) discard;
  float r = length(vWorld.xz);
  if (r > 254.0 || r < 2.0) discard;

  // 在任何分支或取模之前一次求出世界坐标 (x, z) 的平滑屏幕空间雅可比及其逆矩阵
  vec2 wx = vec2(dFdx(vWorld.x), dFdy(vWorld.x));
  vec2 wz = vec2(dFdx(vWorld.z), dFdy(vWorld.z));
  float det = wx.x * wz.y - wx.y * wz.x;
  float invDet = 1.0 / (det >= 0.0 ? max(det, 1e-6) : min(det, -1e-6));
  vec2 invR0 = vec2(wz.y, -wx.y) * invDet;
  vec2 invR1 = vec2(-wz.x, wx.x) * invDet;

  vec2 dirR = vWorld.xz / r;
  vec2 dirT = vec2(-dirR.y, dirR.x);
  float gR = gradDir(dirR, wx, wz);
  float gT = gradDir(dirT, wx, wz);

  float ang = dot(vWorld.xz,vWorld.xz) > 1e-14 ? atan(vWorld.z, vWorld.x) : 0.0;

  // 1. 柔和极盘底辉：向主环外优雅羽化，绝不形成多余外圈
  float discMask = (1.0 - smoothstep(182.0, 224.0, r)) * smoothstep(2.0, 16.0, r);
  float discSheen = discMask * (0.028 + 0.032 * exp(-r * 0.014));

  // 2. 黄金测角扫描指针（Alidade）：精确方向梯度 1px 锐利细线 + 镂空双翼菱镖箭首
  float sweepAng = uTime * 0.14;
  float behind = fract((sweepAng - ang) / TWO_PI);
  float sweepSector = pow(1.0 - behind, 11.0);
  float sweepWash = sweepSector * discMask * (1.0 - smoothstep(194.0, 198.0, r)) * 0.062;

  vec2 dirArm = vec2(cos(sweepAng), sin(sweepAng));
  vec2 dirPerp = vec2(-dirArm.y, dirArm.x);
  float along = dot(vWorld.xz, dirArm);
  float perpSigned = dot(vWorld.xz, dirPerp);
  float perp = abs(perpSigned);

  vec2 gAlongV = dirArm.x * wx + dirArm.y * wz;
  vec2 gPerpV = dirPerp.x * wx + dirPerp.y * wz;
  float gAlong = max(length(gAlongV), 1e-4);
  float gPerp = max(length(gPerpV), 1e-4);

  // 扫描线主干：r = 4.2 起笔（紧邻基地暖金星核又留出呼吸缝），贯通至菱镖尾端 r = 224.8
  float armMask =
    smoothstep(3.8, 5.4, along) *
    (1.0 - smoothstep(FINIAL_R - 7.4, FINIAL_R - 6.8, along));
  float armFade = mix(0.82, 1.0, smoothstep(8.0, FINIAL_R - 10.0, along));
  float alidadeLine = crispLine(perp / gPerp, 0.58) * armMask * armFade;

  // 主罗盘外环交叉处的精巧光学读数珠（仅在 r=192..200 窄带求值）
  float rimBead = 0.0;
  if (along > 192.0 && along < 200.0 && perp < 4.5) {
    float rimBeadPx = pxLenInv(vWorld.xz - dirArm * ROUT, invR0, invR1);
    rimBead = (1.0 - smoothstep(0.7, 1.8, rimBeadPx)) * 0.78;
  }

  // 特别设计的镂空双翼菱镖箭首（Astrolabe Hollowed Lance Finial，位于 r = 224.8 ~ 245.2）
  float finialLine = 0.0;
  float finialCore = 0.0;
  float finialHalo = 0.0;
  if (along > FINIAL_R - 13.0 && along < FINIAL_R + 15.0 && perp < 9.5) {
    float u = along - FINIAL_R;
    float sgnV = perpSigned >= 0.0 ? 1.0 : -1.0;

    bool isFront = u >= -1.6;
    float vEdge = isFront
      ? 2.75 * (1.0 - (u + 1.6) / 10.1)
      : 2.75 * (1.0 - (-1.6 - u) / 5.6);
    float slopeEdge = isFront ? -0.272277 : 0.491071;
    float gEdge = max(length(sgnV * gPerpV - slopeEdge * gAlongV), 1e-4);
    float inBody =
      smoothstep(-0.45, 0.55, (u + 7.2) / gAlong) *
      (1.0 - smoothstep(-0.45, 0.55, (u - 8.5) / gAlong));
    float lanceOutline = crispLine(abs(perp - vEdge) / gEdge, 0.62) * inBody;
    float lanceGlass = (1.0 - smoothstep(-0.5, 0.5, (perp - vEdge) / gEdge)) * inBody * 0.1;

    float tipMask =
      smoothstep(-0.45, 0.55, (u - 4.8) / gAlong) *
      (1.0 - smoothstep(-0.45, 0.55, (u - 13.2) / gAlong));
    float tipT = clamp((u - 4.8) / 8.4, 0.0, 1.0);
    float tipNeedle = crispLine(perp / gPerp, mix(0.56, 0.25, tipT)) * tipMask * 0.94;

    float gemPx = pxLenInv(vWorld.xz - dirArm * (FINIAL_R - 1.6), invR0, invR1);
    finialCore = 1.0 - smoothstep(0.65, 1.65, gemPx);
    finialHalo = exp(-gemPx * gemPx * 0.14) * 0.34;

    float vWing = 3.3 + (-1.8 - u) * 0.392;
    float gWing = max(length(sgnV * gPerpV + 0.392 * gAlongV), 1e-4);
    float wingMask =
      smoothstep(-0.45, 0.55, (u + 9.2) / gAlong) *
      (1.0 - smoothstep(-0.45, 0.55, (u + 1.8) / gAlong));
    float wings = crispLine(abs(perp - vWing) / gWing, 0.58) * wingMask * 0.94;

    float tailCross =
      crispLine(abs(u + 9.4) / gAlong, 0.54) *
      (1.0 - smoothstep(-0.45, 0.55, (perp - 2.2) / gPerp)) *
      0.72;

    finialLine = max(max(lanceOutline, tipNeedle), max(wings, tailCross)) + lanceGlass;
  }

  // 3. 沿黄金对数螺线向外流淌的谐波信号脉冲
  float pulseU = fract(uTime * 0.082);
  float pulseTheta = pulseU * MAX_THETA;
  float pulseR = R0 * exp(B_SPIRAL * pulseTheta);
  float pulseFade = smoothstep(0.0, 0.45, pulseTheta) * (1.0 - smoothstep(6.75, MAX_THETA, pulseTheta));

  float rings = 0.0;
  float ringEcho = 0.0;
  float ringGlow = 0.0;
  float spiralMain = 0.0;
  float spiralPulse = 0.0;
  float spiralSub = 0.0;
  float constructLines = 0.0;
  float goldNodeCore = 0.0;
  float goldNodeHalo = 0.0;
  float goldBoost = 0.0;
  float outerDots = 0.0;

  // 4~6. 同心 φ 环、黄金对数螺线与 6 枚暖金交点（r < 204 才求值，外环尖针与箭首区直接跳过）
  if (r < 204.0) {
    float c0 = ringStroke(r, 20.0, gR, 0.54);
    float c1 = ringStroke(r, 32.36, gR, 0.54);
    float c2 = ringStroke(r, 52.36, gR, 0.56);
    float c3 = ringStroke(r, 84.72, gR, 0.58);
    float c4 = ringStroke(r, 137.08, gR, 0.6);
    float c5 = ringStroke(r, ROUT, gR, 0.72);
    float c5In = ringStroke(r, 191.8, gR, 0.5);

    float dash2 = smoothstep(0.16, 0.34, abs(sin(ang * 12.0 + 0.35)));
    float dash4 = smoothstep(0.14, 0.3, abs(sin(ang * 20.0 - 0.2)));
    float vernierDash = smoothstep(0.18, 0.38, sin((ang + uTime * 0.03) * 30.0));
    float vernier = ringStroke(r, 187.5, gR, 0.48) * vernierDash;

    rings =
      c0 * 0.38 +
      c1 * 0.4 +
      c2 * dash2 * 0.4 +
      c3 * 0.44 +
      c4 * dash4 * 0.44 +
      c5 * 0.76 +
      c5In * 0.28 +
      vernier * 0.3;

    if (rings > 0.001) {
      ringEcho =
        (c0 * pulseProfile((20.0 - pulseR) / 8.0) +
          c1 * pulseProfile((32.36 - pulseR) / 9.0) +
          c2 * dash2 * pulseProfile((52.36 - pulseR) / 10.0) +
          c3 * pulseProfile((84.72 - pulseR) / 11.0) +
          c4 * dash4 * pulseProfile((137.08 - pulseR) / 12.0) +
          c5 * pulseProfile((ROUT - pulseR) / 14.0)) *
        pulseFade;
    }

    if (abs(r - 20.0) < 9.0) ringGlow += exp(-abs(r - 20.0) * 0.65) * 0.03;
    if (abs(r - 52.36) < 11.0) ringGlow += exp(-abs(r - 52.36) * 0.55) * 0.035;
    if (abs(r - 137.08) < 12.5) ringGlow += exp(-abs(r - 137.08) * 0.48) * 0.045;
    if (abs(r - ROUT) < 15.0) ringGlow += exp(-abs(r - ROUT) * 0.42) * 0.095;

    if (r > 18.0 && r < 198.0) {
      float logR = log(r / R0);
      float targetTheta = logR / B_SPIRAL;
      float spiralSpan = smoothstep(18.8, 20.4, r) * (1.0 - smoothstep(195.2, 196.8, r));
      vec2 nSpiral = normalize(dirR - B_SPIRAL * dirT);
      float gSpiral = gradDir(nSpiral, wx, wz);

      float dA1 = fract((targetTheta - (ang - SPIRAL_OFF)) / TWO_PI + 0.5) * TWO_PI - PI;
      float distS1 = abs(dA1) * r * 0.29295;
      spiralMain = crispLine(distS1 / gSpiral, 0.62) * spiralSpan;

      float unwrapTheta = targetTheta - dA1;
      spiralPulse =
        spiralMain *
        pulseProfile((unwrapTheta - pulseTheta) / 0.46) *
        pulseFade;

      #ifndef LITE
      float dA2 = fract((targetTheta - (ang - SPIRAL_OFF - PI)) / TWO_PI + 0.5) * TWO_PI - PI;
      float distS2 = abs(dA2) * r * 0.29295;
      spiralSub = crispLine(distS2 / gSpiral, 0.54) * spiralSpan * 0.36;
      #endif
    }

    #ifndef LITE
    if (r < 138.0) {
      float pAng = ang + 1.5707963;
      float sector = 1.25663706;
      float localA = abs(fract(pAng / sector + 0.5) * sector - 0.62831853);
      float pentEdge = abs(r * cos(localA - 0.62831853) - 110.9);
      float starChord = abs(r * cos(localA) - 42.36);

      float kStar = floor(pAng / sector + 0.5);
      float aStar = kStar * sector - 1.5707963;
      float gStar = gradDir(vec2(cos(aStar), sin(aStar)), wx, wz);

      float kPent = floor(pAng / sector) + 0.5;
      float aPent = kPent * sector - 1.5707963;
      float gPent = gradDir(vec2(cos(aPent), sin(aPent)), wx, wz);

      float pentMask = smoothstep(42.0, 44.0, r) * (1.0 - smoothstep(136.5, 138.0, r));
      float chordDash = smoothstep(0.05, 0.35, sin(r * 0.52));
      float pentLine = crispLine(pentEdge / gPent, 0.52) * (1.0 - smoothstep(136.5, 138.0, r));
      float starLine = crispLine(starChord / gStar, 0.5) * pentMask;
      constructLines = max(pentLine, starLine) * chordDash * 0.28;
    }

    if (r > 198.5 && r < 204.0) {
      float aStep = TWO_PI / 12.0;
      float nearestMid = (floor(ang / aStep) + 0.5) * aStep;
      vec2 dotPos = vec2(cos(nearestMid), sin(nearestMid)) * 201.5;
      float dotPx = pxLenInv(vWorld.xz - dotPos, invR0, invR1);
      outerDots = 1.0 - smoothstep(0.65, 1.55, dotPx);
    }
    #endif

    if (r > 16.0 && r < 202.0) {
      vec2 v0 = vWorld.xz - GOLD_N0;
      vec2 v1 = vWorld.xz - GOLD_N1;
      vec2 v2 = vWorld.xz - GOLD_N2;
      vec2 v3 = vWorld.xz - GOLD_N3;
      vec2 v4 = vWorld.xz - GOLD_N4;
      vec2 v5 = vWorld.xz - GOLD_N5;
      float minD2 = min(
        min(dot(v0, v0), dot(v1, v1)),
        min(min(dot(v2, v2), dot(v3, v3)), min(dot(v4, v4), dot(v5, v5)))
      );
      if (minD2 < 225.0) {
        float dnPx = min(
          min(pxLenInv(v0, invR0, invR1), pxLenInv(v1, invR0, invR1)),
          min(
            min(pxLenInv(v2, invR0, invR1), pxLenInv(v3, invR0, invR1)),
            min(pxLenInv(v4, invR0, invR1), pxLenInv(v5, invR0, invR1))
          )
        );
        goldNodeCore = 1.0 - smoothstep(0.85, 2.0, dnPx);
        goldNodeHalo = exp(-dnPx * dnPx * 0.08) * 0.32;
        goldBoost = 0.66 + 0.72 * sweepSector + 0.65 * pulseProfile((r - pulseR) / 14.0) * pulseFade;
      }
    }
  }

  // 7. 外环罗盘刻度（仅 r = 181..199 窄带求值，跳过 85%+ 盘面像素冗余计算）
  float ticks = 0.0;
  float step30 = TWO_PI / 12.0;
  if (r > 181.5 && r < 198.5) {
    float step5 = TWO_PI / 72.0;
    float step15 = TWO_PI / 24.0;
    float step90 = TWO_PI / 4.0;
    float d5 = abs(fract((ang + step5 * 0.5) / step5) - 0.5) * step5 * r;
    float d15 = abs(fract((ang + step15 * 0.5) / step15) - 0.5) * step15 * r;
    float d30 = abs(fract((ang + step30 * 0.5) / step30) - 0.5) * step30 * r;
    float d90 = abs(fract((ang + step90 * 0.5) / step90) - 0.5) * step90 * r;

    float notch5 = crispLine(d5 / gT, 0.48);
    float notch15 = crispLine(d15 / gT, 0.52);
    float notch30 = crispLine(d30 / gT, 0.56);
    float notch90 = crispLine(d90 / gT, 0.6);

    float band5 = smoothstep(193.0, 193.8, r) * (1.0 - smoothstep(195.6, 196.2, r));
    float band15 = smoothstep(190.5, 191.5, r) * (1.0 - smoothstep(197.0, 197.8, r));
    float band30In = smoothstep(188.0, 189.0, r) * (1.0 - smoothstep(195.8, 196.5, r));
    float band90In = smoothstep(182.0, 183.5, r) * (1.0 - smoothstep(195.8, 196.5, r));
    ticks = notch5 * band5 * 0.28 + notch15 * band15 * 0.42 + notch30 * band30In * 0.5 + notch90 * band90In * 0.64;
  }

  // 12 枚大方位角向外延展的收尖罗盘锋针：90° 主象限伸至 r=224，其余 30° 伸至 r=212
  float spires = 0.0;
  if (r > ROUT - 0.2 && r < 225.5) {
    float d30 = abs(fract((ang + step30 * 0.5) / step30) - 0.5) * step30 * r;
    float is90 = step(0.92, abs(cos(ang * 2.0)));
    float spireEnd = mix(212.0, 224.0, is90);
    float spireT = clamp((r - ROUT) / (spireEnd - ROUT), 0.0, 1.0);
    float inSpire = smoothstep(ROUT - 0.1, ROUT + 0.9, r) * (1.0 - smoothstep(spireEnd - 0.8, spireEnd + 0.4, r));
    float halfW = mix(0.85, 1.25, is90) * pow(max(1.0 - spireT, 0.0), 1.35);
    float body = (1.0 - smoothstep(max(halfW - gT * 0.4, 0.0), halfW + gT * 0.65, d30)) * inSpire;
    float spine = crispLine(d30 / gT, mix(0.62, 0.28, spireT)) * inSpire;
    spires = (body * 0.34 + spine * 0.68) * mix(0.78, 1.0, is90) * (1.0 - spireT * 0.16);
  }

  float innerCross = 0.0;
  if (r < 18.0) {
    float step90 = TWO_PI / 4.0;
    float d90 = abs(fract((ang + step90 * 0.5) / step90) - 0.5) * step90 * r;
    innerCross = crispLine(d90 / gT, 0.6) * smoothstep(6.0, 7.5, r) * (1.0 - smoothstep(15.5, 17.5, r)) * 0.32;
  }

  // 8. 色彩合成：锐利冷调天文发丝骨架 × 柔和淡金扫描指针与镂空菱镖箭首
  float coolGeom = rings + max(ticks, spires) + innerCross + constructLines + spiralMain * 0.52 + spiralSub;
  float scanGlow = coolGeom * sweepSector * 0.68 + ringEcho * 0.78;
  float warmGold =
    alidadeLine * 0.62 +
    rimBead * 0.7 +
    finialLine * 1.02 +
    finialCore * 1.18 +
    finialHalo +
    spiralPulse * 0.92 +
    (goldNodeCore * 1.08 + goldNodeHalo) * goldBoost +
    outerDots * (0.44 + sweepSector * 0.72);

  vec3 deepNavy = vec3(0.15, 0.36, 0.76);
  vec3 rimBlue = vec3(0.42, 0.72, 1.0);
  vec3 softCyan = vec3(0.64, 0.92, 1.0);
  vec3 paleGold = vec3(0.97, 0.85, 0.62);
  vec3 warmWhite = vec3(1.0, 0.97, 0.9);

  vec3 col =
    deepNavy * (discSheen + ringGlow) +
    rimBlue * coolGeom +
    softCyan * (scanGlow + sweepWash) +
    mix(paleGold, warmWhite, clamp(goldNodeCore + finialCore + spiralPulse * 0.45, 0.0, 1.0)) * warmGold;

  float alpha = clamp(
    (discSheen + ringGlow + coolGeom * 0.82 + scanGlow * 0.88 + sweepWash + warmGold * 0.92) * uOpacity * 0.82,
    0.0,
    0.78
  );
  gl_FragColor = vec4(col, alpha);
}
