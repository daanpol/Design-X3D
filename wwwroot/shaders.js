// Orthographic view with depth in a fixed ±200 mm interval.
export const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform mat3 rotation;
uniform vec2 scale;
uniform vec3 center;
uniform vec2 pan;
uniform vec2 spin;
uniform float layer;
out vec3 n;
out vec3 local;
void main() {
  vec3 pos=position;
  vec3 normal3=normal;
  if (spin.y>0. && (layer==2. || layer==4.)) {
    mat2 turn=mat2(spin.x,spin.y,-spin.y,spin.x);
    vec2 axis=vec2(-51.,0.);
    pos.xy=axis+turn*(pos.xy-axis);
    normal3.xy=turn*normal3.xy;
  }
  vec3 p = rotation * (pos - center);
  gl_Position = vec4(p.xy * scale + pan, -p.z/200., 1.);
  n = rotation * normalize(normal3);
  local = position;
}`;

export const surface = `#version 300 es
precision highp float;
in vec3 n;
in vec3 local;
uniform float layer;
uniform float clipZ;
uniform vec2 spin;
uniform bvec2 loops;
uniform bool arrows;
uniform float liquidZ;
out vec4 color;
void main() {
  float finish = abs(local.y) < .035 ? 1. : 0.;
  if (layer > 0.) {
    if (local.z > clipZ) discard;
    finish = layer / 10.;
    if (spin.x==0. && spin.y==0.) {
      if ((layer == 3. || layer == 4.) && abs(local.y)<.06) finish=1.;
    } else {
      if (layer==5. && local.x>0.) finish=.6;
      if (layer>=7. && local.x>0. && local.z>liquidZ) discard;
      bool bypass=spin.y>.7071;
      if (layer==4.) {
        // After the quarter turn the long slots serve the outer hose pair.
        bool warm=(abs(local.y)>20.) != bypass;
        if (!(warm?loops.x:loops.y)) discard;
        finish=(bypass && local.y<0.) ? .9 : (warm ? .7 : .8);
        // Arrows on the exposed selector face. Inlet hoses lie at +Y.
        float u=(local.x+51.)*(bypass ? -1. : sign(local.y));
        float v=abs(abs(local.y)-(abs(local.y)>20.?27.716:11.481));
        if(arrows && finish<.9 && local.z>47.9 &&
           ((abs(u+2.)<4. && v<.72) || (u>=1. && u<6.-1.4*v))) finish=1.;
      }
      if (bypass && layer>=7. && local.x > -51.) finish=.9;
    }
  }
  color = vec4(normalize(n)*0.5+0.5, finish);
}`;

export const screen = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p*2.-1.,0.,1.);
}`;

// Shade the normal and depth buffers in screen space. Sample a spiral
// around each pixel to darken recesses and the inside of the ports.
export const shade = `#version 300 es
precision highp float;
uniform highp sampler2D depths;
uniform sampler2D normals;
uniform float pixelsPerMm;
uniform vec3 foot;
uniform bool section;
uniform bool passages;
uniform bool metal;
uniform int paint;
in vec2 uv;
out vec4 frag;

float occlusion(vec3 n, float depth, vec2 extent) {
  float sum = 0.;
  float phase = 6.283 * fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  vec2 dir = vec2(cos(phase),sin(phase));
  for (int i=0; i<32; ++i) {
    float f = float(i)/32.;
    vec2 delta = dir * (0.55 + 15.0*f*f);
    float d = texture(depths,uv + delta*pixelsPerMm/extent).r;
    vec3 v = vec3(delta,(depth-d)*400.);
    float r = length(v);
    sum += max(0., (dot(v,n)-0.07)/r-0.045) * (1.-smoothstep(6.,24.,r));
    dir = mat2(-0.73737,0.67549,-0.67549,-0.73737)*dir;
  }
  return clamp(1.0-sum*0.078,0.22,1.);
}

void main() {
  float z = texture(depths,uv).r;
  vec2 size = vec2(textureSize(depths,0));
  if (z >= 1.) {
    if(metal) { frag=vec4(0.); return; }
    vec2 q = ((uv-0.5)*size/pixelsPerMm + vec2(0.,foot.x))/foot.y;
    q.y /= max(foot.z,.12);
    float shadow = .17*exp(-dot(q,q)*.8) + .11*(1.-smoothstep(.85,1.14,length(q)));
    frag = vec4(.08,.095,.1,shadow*smoothstep(0.,.18,foot.z));
    return;
  }
  vec4 sampleN = texture(normals,uv);
  vec3 n = normalize(sampleN.rgb*2.-1.);
  float ao = occlusion(n,z,size);
  vec3 key = normalize(vec3(-.6,.82,.65));
  vec3 reflection = reflect(vec3(0.,0.,-1.),n);
  vec3 albedo = passages ? vec3(.12,.63,.74) : vec3(.96,.35,.105);
  if(section && sampleN.a > .5) albedo = vec3(1.,.79,.45);
  float lighting = .62 + .18*n.y + .39*max(0.,dot(n,key)) + .15*max(0.,n.x);
  float sheen = pow(max(dot(key,reflection),0.),10.)*.24
              + pow(max(dot(normalize(vec3(.84,.24,-.38)),reflection),0.),18.)*.40;
  float rim = pow(1.-clamp(n.z,0.,1.),3.)*.28;
  if (metal) {
    int part = int(round(sampleN.a * 10.));
    vec3 palette[6] = vec3[6](vec3(.75,.53,.27),vec3(.92,.33,.13),vec3(.51,.6,.71),
      vec3(.19,.62,.62),vec3(.55,.38,.72),vec3(.70,.56,.27));
    albedo = paint==2 ? vec3(.22,.255,.29) : vec3(.66,.615,.54);
    if(paint==1) albedo = palette[clamp(part-1,0,5)];
    if(paint==3) {
      vec3 hx[9]=vec3[9](vec3(.195,.238,.285),vec3(.72,.76,.8),vec3(.88,.77,.57),
        vec3(.6),vec3(.27,.34,.41),vec3(.66,.715,.76),vec3(1.,.345,.065),
        vec3(.018,.58,.82),vec3(.48,.53,.58));
      albedo=hx[clamp(part-1,0,8)];
    }
    if(part==10) albedo=vec3(.96,.945,.9);
    lighting = .56 + .21*n.y + .41*max(0.,dot(n,key)) + .07*n.z + .07*n.x;
    vec3 v = reflection;
    float panels = .3*pow(max(0.,1.-abs(v.x+.58)),8.)+.22*pow(max(0.,1.-abs(v.x-.8)),9.);
    sheen = .6*sheen + panels + .19*smoothstep(.15,.83,v.y);
    rim *= .56;
    ao = pow(ao,1.35);
    if(paint==3 && (part==7 || part==8)) {
      sheen*=.6;
      lighting=.72+.35*max(0.,dot(n,key))+.1*n.y;
      ao=max(.52,ao);
    }
  }
  frag = vec4((albedo * lighting + vec3(sheen+rim))*ao,1.);
}`;
