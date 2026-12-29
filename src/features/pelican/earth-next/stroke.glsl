// Local +X forward. Each instance carries its own stroke and wrist angle.
#ifdef WILD_FLIGHT
 float span=max(0.,abs(position.z)-.156);
 float elbow=min(.82,span);
 float wrist=span-elbow;
 float outer=stroke.x+stroke.y;
 transformed.y+=elbow*sin(stroke.x)+wrist*sin(outer);
 transformed.z+=sign(position.z)*(elbow*(cos(stroke.x)-1.)+wrist*(cos(outer)-1.));
 transformed.x-=.095*wrist*abs(stroke.x);
#elif defined(WILD_SWIM)
 float tail=1.-smoothstep(-2.,-.24,position.x);
 #ifdef WILD_TROUT
  transformed.z+=.143*(1.-smoothstep(-.8,.08,position.x))*stroke.x;
 #else
  transformed.y+=tail*stroke.x;
  #ifdef WILD_WHALE
   float fin=smoothstep(3.7,10.8,abs(position.z))*smoothstep(-8.,-3.,position.x);
   transformed.y+=fin*stroke.x*1.35;
   transformed.y-=.012*tail*(position.x+7.)*(position.x+7.);
  #endif
  transformed.y-=stroke.y*position.x*position.x;
 #endif
#endif
