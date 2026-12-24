float tzOwn(vec2 p,float r1,float r2,float he){vec2 k1=vec2(r2,he),k2=vec2(r2-r1,2.*he);p.x=abs(p.x);vec2 ca=vec2(p.x-min(p.x,p.y<0.?r1:r2),abs(p.y)-he);vec2 cb=p-k1+k2*clamp(dot(k1-p,k2)/dot(k2,k2),0.,1.);float q=cb.x<0.&&ca.y<0.?-1.:1.;return q*sqrt(min(dot(ca,ca),dot(cb,cb)));}
float ownShape(vec2 p){
  if(S==200)return tz(p-vec2(0,-.2),.4,.54,.52)-.14;
  if(S==201)return rb(p,vec2(0,.47),vec2(.62,.03),.09);
  if(S==202)return cp(p,vec2(.1,.4),vec2(.3,1.),.075,.075);
  return length(p-vec2(0,-.1))-.72;
}
float ownPuff(vec2 p){
  if(S==200){float q=p.x/.74;return sqrt(max(1.-q*q,0.));}
  if(S==201){float q=p.x/.74;return 1.1*sqrt(max(1.-q*q,0.));}
  if(S==203)return dq(p,vec2(0,-.1),vec2(.74));
  return 0.;
}
vec3 ownPaint(vec3 p,vec3 c){
  if(S!=200||p.z<=0.)return c;
  float d=9.;
  for(int i=0;i<11;i++){float k=float(i);float row=floor(k/4.);vec2 q=vec2((mod(k,4.)-1.5)*.24+.12*mod(row,2.)-.03*row,-.72+.17*row+.03*sin(k*5.));if(abs(q.x)<.42)d=min(d,length(p.xy-q)-.085);}
  return mix(c,vec3(.2,.1,.08),smoothstep(.012,-.012,d));
}
