import {solidView} from "./solid-view.js";

const vertex=`#version 300 es
layout(location=0) in vec3 p;
layout(location=1) in vec3 n;
uniform mat3 R;
uniform vec2 scale, origin;
out vec3 pos,normal;
void main(){
  pos=p;normal=n;
  vec3 q=R*p;
  gl_Position=vec4((q.xy-origin)*scale,-q.z/1800.,1.);
}`;

const fragment=`#version 300 es
precision highp float;
in vec3 pos,normal;
uniform mat3 R;
uniform int paint;
uniform vec4 plan;
uniform float centre;
uniform float loads[38];
out vec4 color;
float sq(float z){return z*z;}
void main(){
  float y=abs(pos.y),x=pos.x,z=pos.z;
  float c=plan.x*mix(1.,plan.y,y/750.);
  float u=(x-.25*plan.x-y*plan.z)/c+.25;
  vec3 N=normalize(normal),face=normalize(cross(dFdx(pos),dFdy(pos)));
  if(dot(N,face)<.77)N=face;
  vec3 eye=vec3(0,0,1)*R;
  float edge=pow(1.-clamp(dot(N,eye),0.,1.),3.);
  vec3 reflectDir=reflect(-eye,N);
  float shine=exp(-sq((reflectDir.y-.36)*9.));
  vec3 ink=vec3(.86,.91,.92),carbon=vec3(.065,.14,.19),accent=vec3(1.,.345,.055);
  if(paint==1){
    if(u<.085||u>.795)ink=carbon;
    if(u>.81&&y<680.&&y>195.)ink=vec3(.19,.28,.32);
    if(y>655.||abs(y-613.)<10.)ink=accent;
    if(y>735.||abs(y-635.)<4.)ink=carbon;
    if(y<68.&&x<plan.w&&z>13.)ink=carbon;
    if(y<15.&&z>15.&&x<plan.w-40.)ink=mix(ink,accent,.91);
    if(x>=plan.w-1.&&y<119.)ink=carbon;
    if(x>plan.w+3.&&x<plan.w+18.&&y<15.)ink=accent;
    if(x>plan.w+24.&&y>88.&&y<119.)ink=accent;
  }else if(paint==5){
    float index=clamp(asin(min(1.,y/750.))*24.19155-.5,0.,37.);
    int lo=int(floor(index));
    float force=mix(loads[lo],loads[min(37,lo+1)],fract(index));
    float t=clamp(force/8.,0.,1.);
    ink=mix(vec3(.08,.22,.52),vec3(.04,.77,.79),smoothstep(.0,.50,t));
    ink=mix(ink,vec3(1.,.86,.24),smoothstep(.50,.83,t));
    ink=mix(ink,vec3(.95,.29,.08),smoothstep(.83,1.,t));
    if((y<58.&&z>13.)||(x>=plan.w&&y<119.)||y>741.)ink=carbon;
  }else if(paint==4){
    ink=vec3(.69,.85,.86);
    if(y<55.&&z>13.||x>=plan.w&&y<119.)ink=carbon;
    if(y>733.)ink=accent;
  }else if(paint==2){
    ink=vec3(.54,.65,.68);
  }else{
    ink=vec3(.12,.59,.56);
    if(abs(x-centre)<3.)ink=accent;
    if(y<4.)ink=carbon;
  }
  float k=.51+.36*max(dot(N,normalize(vec3(-.6,.24,.89))),0.)+.21*max(dot(N,vec3(0,0,1)),0.);
  color=vec4(ink*k+vec3(.57,.7,.75)*(.20*shine+.20*edge),1.);
}`;

export function wingView(canvas){return solidView(canvas,vertex,fragment,true);}
