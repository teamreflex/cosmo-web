precision highp float;
precision highp int;

uniform sampler2D photo;
uniform vec2 photoSize; // the photo's size on the card, whose top left corner it fills from
uniform vec2 margin; // how far the canvas reaches past the card
uniform vec2 canvasSize;
uniform float pixelRatio;
out vec4 fragColor;

const float CARD_RADIUS = .0545; // of the card's width, as --radius-photocard

vec4 photoEval(vec2 pos) { return texture(photo, pos / photoSize); }

uniform vec2 size;
uniform vec3 ax; // where the card's three axes point on screen
uniform vec3 ay;
uniform vec3 az;
uniform float time;
uniform float reveal;

float sat(float x) { return clamp(x, 0., 1.); }
float sq(float x) { return x*x; }
float rand(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031, .1030, .0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
float lumOf(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
vec3 screen(vec3 a, vec3 b) { return 1. - (1.-a)*(1.-clamp(b, 0., 1.)); }
vec2 onPlane(vec3 eye, vec3 rd, float z) { return eye.xy + rd.xy*((z-eye.z)/rd.z); }

// x = distance to the card's edge, y = length measured around the outline
vec2 border(vec2 p) {
  vec2 h = .5*size/size.x;
  float r = CARD_RADIUS;
  vec2 c = abs(p) - h + r;
  float d = length(max(c, 0.)) + min(max(c.x, c.y), 0.) - r;
  float s;
  if (c.x > 0. && c.y > 0.) s = h.x - r + r*atan(c.x, c.y);
  else if (c.x > c.y) s = h.x - r + r*1.5708 + (h.y-r-abs(p.y));
  else s = abs(p.x);
  return vec2(d, s);
}

float faceMask(vec2 p) { return smoothstep(.17, .44, length((p+vec2(.04, .24))*vec2(1., .86))); }
float labelMask(vec2 p) { return smoothstep(.372, .392, p.x)*(1.-smoothstep(.66, .69, abs(p.y))); }

// cycles four pastels only, so nothing turns neon
vec3 vivid(float t) {
  const vec3 A = vec3(.72, .84, 1.);
  const vec3 B = vec3(.62, .80, 1.);
  const vec3 C = vec3(.80, .78, 1.);
  const vec3 D = vec3(.74, .95, 1.);
  float f = fract(t)*4.;
  vec3 c = mix(A, B, smoothstep(0., 1., f));
  c = mix(c, C, smoothstep(1., 2., f));
  c = mix(c, D, smoothstep(2., 3., f));
  return mix(c, A, smoothstep(3., 4., f));
}

uniform float hasFlakes;
uniform float eyeZ;
uniform vec4 flakes[20]; // xy = centre, zw = rotation (cos, sin)
uniform vec4 flakeSizes[20]; // radius, horizontal squash, height, random

const float TAU = 6.2831853;
#ifndef OVERLAY

vec3 photoAt(vec2 p) {
  vec4 c = photoEval(clamp(p*size.x + .5*size, vec2(3.), size-3.));
  return c.rgb / max(c.a, .001);
}
#endif

// tint a colour or lay light over it; w is how much of the original still shows through
vec4 tinted(vec4 c, vec3 m) { return vec4(c.rgb*m, c.w*min(dot(m, vec3(1./3.)), 1.)); }
vec4 lit(vec4 c, vec3 light) {
  return vec4(screen(c.rgb, light), c.w*(1.-sat(max(light.r, max(light.g, light.b)))));
}

// glitter whose rays aren't cut off at a cell's edge
vec3 glitter(vec2 q, float freq, vec2 view, float seed) {
  vec2 g = q*freq + seed*13.;
  vec2 c = floor(g);
  if (rand(c+seed+21.3) > .5) return vec3(0.);
  float s = rand(c+seed);
  float s2 = rand(c+seed+4.7);
  float flash = sq(.501+.499*cos(s*70.+dot(view, vec2(19., 14.)*(.6+s2))+time*(.5+s)));
  flash *= sq(sq(flash));
  if (flash < .0005) return vec3(0.);
  vec2 cell = min(fract(g), 1.-fract(g));
  flash *= smoothstep(0., .07, min(cell.x, cell.y));
  vec2 f = (fract(g)-.5-mix(.6, .14, step(.72, s2))*(vec2(rand(c+1.3), rand(c+8.1))-.5))/freq;
  float r = max(.0017+.0040*s2*s2*s2, .9/size.x);
  float v = length(f)/r;
  vec2 a = abs(f)/min(r*7., .43/freq);
  float ray = sq(sat(1.-a.x-a.y-22.*a.x*a.y))*step(.72, s2);
  return mix(vec3(1.), pow(vivid(s*3.+view.x*2.), vec3(1.6)), .62)
       * flash*(exp(-v*v)*1.3+ray*.9+.14*exp(-v*.7));
}

vec3 snowfall(vec2 q, float freq, float speed, float seed, float soft) {
  vec2 g = q*freq;
  g.y -= time*speed;
  g.x += .35*sin(time*.35+q.y*2.2+seed);
  g += seed*17.3;
  vec2 c = floor(g);
  float s = rand(c+seed);
  if (s < .42) return vec3(0.);
  float s2 = rand(c+seed+7.7);
  vec2 h = fract(g)-.5-.5*(vec2(rand(c+2.1), rand(c+5.9))-.5);
  h.x -= .07*sin(time*(.6+s)+s*40.);
  float r = mix(.045, .150, s2*s2);
  return vec3(.94, .98, 1.)*(1.-smoothstep(r*(1.-soft), r*(1.+soft), length(h)))*mix(.45, .95, s);
}

// distance to a snowflake of radius 1, drawn as one branch folded six ways
float branch(vec2 p, vec2 from, vec2 along, float w0, float w1) {
  float h = sat(dot(p-from, along)/dot(along, along));
  return length(p-from-along*h)-mix(w0, w1, h);
}
float flakeDistance(vec2 q, float kind) {
  float a = mod(atan(q.x, q.y)+TAU/12., TAU/6.)-TAU/12.;
  vec2 p = length(q)*vec2(abs(sin(a)), cos(a));
  float s = branch(p, vec2(0.), vec2(0., .86), .085, .060);
  s = min(s, branch(p, vec2(0., mix(.36, .44, kind)), vec2(.5, .866)*mix(.34, .27, kind), .062, .050));
  s = min(s, branch(p, vec2(0., .64), vec2(.5, .866)*mix(.17, .22, kind), .052, .040));
  return min(s, dot(p, vec2(.5, .866))-mix(.23, .17, kind));
}
vec2 toFlake(vec2 q, vec2 m) { return vec2(q.x*m.x+q.y*m.y, q.x*m.y-q.y*m.x); }

// the blue shade and pooled light a snowflake leaves on the photo
vec4 castFlake(vec4 col, vec2 p, vec4 flake, vec4 shape) {
  float R = shape.x;
  vec2 q = p-flake.xy-vec2(.35, .55)*shape.z;
  if (R <= 0. || dot(q, q) > R*R*2.) return col;
  float s = flakeDistance(toFlake(q, flake.zw)/R/vec2(shape.y, 1.), fract(shape.w*3.7));
  col = tinted(col, mix(vec3(1.), vec3(.50, .58, .84), (1.-smoothstep(-.06, .14, s))*.42));
  return lit(col, vec3(.62, .82, 1.)*(1.-smoothstep(-.08, .02, s))*.22);
}

// one glass snowflake
vec4 drawFlake(vec4 dst, vec2 p, vec4 flake, vec4 shape, vec2 view, vec3 eye, vec3 rd) {
  float R = shape.x;
  if (R <= 0.) return dst;
  p += (eye.xy-p)*(shape.z/eyeZ);
  vec2 q = p-flake.xy;
  float l2 = dot(q, q)/(R*R);
  if (l2 > 7.) return dst;
  float glow = exp(-l2*1.3)*.26;
  dst.rgb += (1.-dst.rgb)*vec3(.66, .84, 1.)*glow;
  dst.a = max(dst.a, glow);
  if (l2 > 1.6) return dst;

  float seed = shape.w;
  float kind = fract(seed*3.7);
  float aa = .75/size.x;
  q = toFlake(q, flake.zw)/R;
  q.x /= shape.y;
  float s = flakeDistance(q, kind);
  float cover = 1.-smoothstep(-aa, aa, s*R*min(1., shape.y+.1));
  if (cover <= 0.) return dst;
  const float e = .012;
  vec2 g = vec2(flakeDistance(q+vec2(e, 0.), kind)-flakeDistance(q-vec2(e, 0.), kind),
                    flakeDistance(q+vec2(0., e), kind)-flakeDistance(q-vec2(0., e), kind))/(2.*e);
  // flat facets that break at the ridge, so each branch has a lit and a shaded side
  float ridge = -s/.075;
  vec2 slope = vec2(g.x*flake.z+g.y*flake.w, g.x*flake.w-g.y*flake.z);
  vec3 n = normalize(vec3(slope*.95*(1.-smoothstep(1.1, 2.2, ridge)), 1.));

  vec3 tint = vivid(seed+n.x*.5+n.y*.4+view.x*1.3+view.y+length(q)*.3);
  vec3 ice = mix(vec3(.80, .91, 1.), vec3(1.), .40+.40*sat(ridge));
  vec3 key = normalize(vec3(-.52-view.x*1.4, -.62-view.y*1.4, .58));
  vec3 body = ice;
  float opacity = .90;
#ifndef OVERLAY
  vec2 lens = -n.xy*R*.55;
  float inCard = 1.-smoothstep(-.004, .004, border(p).x);
  vec3 behind = vec3(photoAt(p+lens*.8).r, photoAt(p+lens).g, photoAt(p+lens*1.2).b);
  body = mix(ice, behind*mix(vec3(1.), ice, .5)*1.05+.10, inCard*.42);
  opacity = mix(opacity, 1., inCard);
#endif
  body *= mix(vec3(.64, .76, .98), vec3(1.12), smoothstep(-.10, .92, dot(n, key)));
  body = mix(body, body*tint*1.25+.04, .38);

  float shine = sat(dot(n, normalize(key-rd)));
  vec3 light = vec3(pow(shine, 46.)*.85+pow(shine, 7.)*.16);
  light += mix(tint, vec3(1.), .55)*exp(-sq((s+.012)/.014))*.55;
  light += vec3(.9, .96, 1.)*exp(-dot(q, q)*30.)*.35;
  float arm = floor(atan(q.x, q.y)/(TAU/6.)+.5);
  float twinkle = pow(.501+.499*cos(dot(view, vec2(26., 19.))+arm*2.1+seed*50.+time*.8), 9.);
  light += twinkle*smoothstep(.4, .9, length(q))*.5;

  float alpha = opacity*cover;
  return vec4(clamp(screen(body, light), 0., 1.)*alpha, alpha) + dst*(1.-alpha);
}

vec4 effect(vec2 pos) {
  vec2 p = (pos-.5*size)/size.x;
  vec2 b = border(p);
  float d = b.x;
  float px = 1./size.x;
  if (d > .24) return vec4(0.);

  vec2 view = vec2(ax.z, ay.z);
  vec3 eye = vec3(view, az.z)*1000./size.x;
  vec3 rd = normalize(vec3(p, 0.)-eye);
  float card = 1.-smoothstep(-px*.6, px*.6, d);
  float on = smoothstep(0., .40, reveal*1.7-(p.x+p.y+1.27)*.42);

  vec4 c = vec4(0.);
  if (card > 0.) {
#ifdef OVERLAY
    vec3 raw = vec3(.5);
#else
    vec3 raw = photoAt(p);
#endif
    vec4 col = vec4(raw, 1.);
    float lum = lumOf(raw);
    float dark = 1.-smoothstep(.10, .50, lum);
    float label = labelMask(p);
    float fm = faceMask(p);
    float inner = min(d, 0.);

    // icy light gathering at the edges and three corners
    float face = mix(.08, 1., fm)*(1.-.70*label);
    vec3 wash = vivid(p.y*.46+p.x*.26+view.x*1.25+view.y*.85+time*.015+.05*sin(p.x*5.+time*.2));
    vec2 c1 = p-vec2(-.5, -.76);
    vec2 c2 = p-vec2(.46, .78);
    vec2 c3 = p-vec2(-.5, .6);
    float washed = sat(exp(inner*5.2)*.75+exp(-dot(c1, c1)*2.)*.85+exp(-dot(c2, c2)*2.2)*.75+exp(-dot(c3, c3)*3.)*.30);
    col = tinted(col, mix(vec3(1.), wash*1.12+.08, washed*face*.72*smoothstep(.04, .42, lum)));
    wash *= wash;
    col = lit(col, wash*washed*face*mix(.22, .38, dark));
    float gloss = pow(.501+.499*cos(TAU*(p.y*.42-p.x*.30+view.y*1.1-view.x*1.4)+.4), 7.);
    col = lit(col, mix(wash, vec3(1.), .35)*gloss*face*.26);

    // layers at different depths, so tilting slides the glitter and snow apart
    float open = 1.-.85*label;
    col = lit(col, mix(.03, 1., fm)*open*(glitter(onPlane(eye, rd, -.035), 24., view, 1.)
                                           + glitter(onPlane(eye, rd, -.10), 17., view.yx, 2.)*.9
                                           + glitter(onPlane(eye, rd, .02), 36., view.yx, 3.)*washed*1.2));
    col = lit(col, mix(.04, 1., fm)*open*.85*(snowfall(onPlane(eye, rd, -.16), 9., .50, 1., .45)*.55
                                               + snowfall(onPlane(eye, rd, -.08), 6., .46, 2., .35)*.75
                                               + snowfall(onPlane(eye, rd, .04), 3.4, .40, 3., .75)*.42));
    if (hasFlakes > 0.) {
    if (p.x < .045) { for (int i = 0; i < 12; i++) col = castFlake(col, p, flakes[i], flakeSizes[i]); }
    else { for (int i = 12; i < 20; i++) col = castFlake(col, p, flakes[i], flakeSizes[i]); }
  }

    vec3 rim = vivid(b.y*.42+view.x*1.2-view.y*.9+time*.05);
    float pulse = .66+.34*sin(b.y*3.1-time*.8+view.x*7.);
    float near = exp(inner*30.);
    col = tinted(col, mix(vec3(1.), rim*1.12+.10, near*.55*(1.-.6*label)));
    col = lit(col, rim*near*(.26+.26*pulse)*(1.-.5*label)
                    + mix(rim, vec3(1.), .72)*exp(-sq((d+.0036)/.0036))*(.70+.30*pulse));
#ifdef OVERLAY
    c = vec4(clamp(col.rgb-raw*col.w, 0., 1.-col.w), 1.-col.w)*card*on;
#else
    c = vec4(mix(raw, clamp(col.rgb, 0., 1.), on)*card, card);
#endif
  }

  if (card < 1.) {
    vec3 halo = vivid(b.y*.42+view.x*1.2-view.y*.9+time*.04);
    halo = pow(clamp((halo-.72*min(halo.r, min(halo.g, halo.b)))*2.3+.04, 0., 1.), vec3(1.15));
    float away = max(d, 0.);
    float bloom = (exp(-away*58.)*.34+exp(-away*14.)*.30)*on*(1.-smoothstep(.12, .225, d));
    c += (1.-c.a)*vec4(halo*.80, .80)*bloom;
    c.rgb = min(c.rgb, vec3(1.));
  }

  if (hasFlakes > 0.) {
    if (p.x < .045) { for (int i = 0; i < 12; i++) c = drawFlake(c, p, flakes[i], flakeSizes[i], view, eye, rd); }
    else { for (int i = 12; i < 20; i++) c = drawFlake(c, p, flakes[i], flakeSizes[i], view, eye, rd); }
  }
  c.a = sat(c.a);
  return vec4(clamp(c.rgb, 0., c.a), c.a);
}

void main() {
  vec2 pos = vec2(gl_FragCoord.x, canvasSize.y - gl_FragCoord.y) / pixelRatio - margin;
  fragColor = effect(pos);
}
