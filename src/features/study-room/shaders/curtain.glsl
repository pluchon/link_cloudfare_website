#include <begin_vertex>
float drop = clamp(-position.y / 2.22, 0.0, 1.0);
float lead = clamp(abs(position.x) / 0.42, 0.0, 1.0);
float dir = position.x >= 0.0 ? 1.0 : -1.0;
transformed.x += -dir * (uCurtainVel * 0.095 + uCurtainSway * 0.055) * pow(drop, 1.35) * lead / max(uCurtainScaleX, 1.0);
float motionAmp = clamp(abs(uCurtainVel) * 0.45 + abs(uCurtainSway) * 0.65, 0.0, 1.0);
transformed.z *= mix(1.0, 0.68, uCurtainClosed * 0.85);
transformed.z += sin(lead * 9.5 - drop * 4.2 + uCurtainPhase) * 0.028 * motionAmp * sin(drop * 3.14159) * (0.25 + 0.75 * lead);
