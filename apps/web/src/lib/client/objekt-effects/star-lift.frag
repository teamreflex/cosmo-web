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
uniform vec2 angle;
uniform float time;
uniform float front;

const float STAR_SCALE = .30;
const float STAR_WHITE_MIX = .75;
const float FRAME_WIDTH = .0135;
const float FRAME_GLOW_WIDTH = 4.25;
const float FRAME_GLINT_FREQUENCY = 1.085;
const vec2 ANGLE_RADIANS = vec2(0.61086524, 0.52359878);

float sat(float x) { return clamp(x, 0., 1.); }
float sq(float x) { return x * x; }
float gaussian(float x) { return exp(-x * x); }
vec2 turn(vec2 p, float a) {
  return vec2(p.x*cos(a) - p.y*sin(a), p.y*cos(a) + p.x*sin(a));
}
float rand(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031, .1030, .0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
vec3 foil(float t) {
  return .58 + .42 * cos(vec3(.7, 2.95, 4.8) + t);
}
vec4 paint(vec4 bg, vec3 rgb, float a) {
  return mix(bg, vec4(clamp(rgb, 0., 1.), 1.), sat(a));
}

vec3 screen(vec3 a, vec3 b) {
  return 1. - (1. - a)*(1. - b);
}

// the opal reflection follows only the card's angle; the stars and frame twinkle on their own
// guide's brightness and skin tones set how strong the reflection is
vec3 foilReflection(vec3 base, vec3 guide, vec2 uv) {
  const float power = .7;
  vec2 tilt = vec2(angle.x, -angle.y);
  float tiltSquared = dot(tilt, tilt);
  float tiltGain = tiltSquared / (1. + tiltSquared);
  vec2 q = uv - .5;
  float warp = sin(q.y*4.2 + tilt.y*1.9 + q.x*.85);
  float horizontal = cos(q.x*4.6 + warp*1.13 - tilt.x*4.5 - tilt.y*2.1);
  float vertical = sin(q.y*5.6 - q.x*2.2 + .78*sin(q.x*4. + tilt.x*2.)
                       - tilt.y*3.3 - tilt.x*1.4 + .8);
  float light = .54 + .27*horizontal + .17*vertical;

  vec2 p = uv + tilt*.22;
  float phase = 1.15*sin(p.y*4. + p.x*2.1) + .96*sin(p.x*4.4 - p.y*2.7 + 1.7);
  float hue = 3.35*uv.x + 2.65*uv.y - 2.78 - .92*phase
              + .65*sin(uv.x*5.2 - uv.y*3.6) - dot(tilt, vec2(4.4, 3.2));
  vec3 opal = .50 + .50*cos(hue + vec3(0., -2.0944, 2.0944));
  // keep the gold, and push red and green towards pink and mint
  opal.b = mix(opal.b, 1., .16 + .54*sq(opal.r - opal.g));

  float lum = dot(guide, vec3(.299, .587, .114));
  vec2 f = (uv - vec2(.48, .32))*vec2(3.5, 5.);
  float face = exp(-dot(f, f));
  float warm = smoothstep(.015, .12, guide.r - guide.b)*smoothstep(.42, .7, lum);
  float bright = smoothstep(.62, .92, lum);
  float strength = power*(1. - .91*sqrt(face))*(1. - .70*warm);
  float film = (.06 + .75*light + .12*tiltGain)*strength*(1. - .22*bright);
  vec3 tint = mix(vec3(1.), opal, film*(.12 + .47*lum));
  vec3 gloss = opal*film*(.38 + .57*lum);

  float sheen = light*(.25 + .75*light);
  float white = 1.10*sheen*strength*(.18 + .62*smoothstep(.16, .75, lum));
  float exposure = min(lum/.6, 1.);
  float colorGain = exposure*mix(.84, 1., smoothstep(.35, .6, lum));
  vec3 filmColor = mix(base, screen(base*tint, gloss), colorGain);
  return screen(filmColor, vec3(white*mix(.24, 1., exposure)));
}

float dust(vec2 p, float phase) {
  vec2 grid = p * 73.;
  vec2 cell = floor(grid);
  float seed = rand(cell);
  vec2 x = fract(grid) - .5 + .68 * (vec2(rand(cell+2.), rand(cell+5.)) - .5);
  float t = sq(.5 + .5 * cos(seed*43. + phase*6.));
  return exp(-dot(x,x) / sq(.028 + .08*seed)) * t*t * smoothstep(.2, .7, seed);
}

vec4 flash(vec4 c, vec2 p, float r, vec3 hue, float gain) {
  vec2 q = abs(p) / r;
  float v = dot(q,q);
  if (v > 1.3) return c;
  vec2 b = abs(turn(q, .785398));
  float ray = sq(sat(1. - q.x - q.y - 36.*q.x*q.y));
  float thin = sq(sat(1. - b.x - b.y - 55.*b.x*b.y));
  float core = ray*2.15 + thin*.75 + exp(-v*90.);
  c = paint(c, hue, gain * (.43*exp(-v*5.) + .55*exp(-v*21.)));
  return paint(c, mix(hue, vec3(1.), sat(1.3*core)), gain*core);
}

vec4 stars(vec4 c, vec2 grid, float k, float gain, float spectrum) {
  vec2 cell = floor(grid);
  float seed = rand(cell);
  if (seed < .50 || gain < .005) return c;
  vec2 pt = fract(grid) - .5 - .43 * (vec2(rand(cell+6.), rand(cell-3.)) - .5);
  float intensity = sq(.5 + .5 * sin(seed*139. + k + time*(1.41 + 1.84*seed)));
  vec3 tint = mix(vec3(1.), foil(seed*22. + k), spectrum);
  return flash(c, pt, .083 + .218*intensity, tint, gain*(.22 + 1.02*intensity));
}

vec4 frame(vec2 uv, float d, float k, vec3 foilTint) {
  // follows the opal blend's colours, with the rainbow mixed in softly
  float light = uv.x*.65 + uv.y*.40 - .5 - angle.x*.60 + angle.y*.30;
  float reflection = exp(-24.*sq(light));
  float phase = uv.x*.48 + uv.y*.58 + angle.x*.23 - angle.y*.16;
  vec3 opal = .62 + .38*cos(6.2831*(phase + vec3(.05, .36, .65)));
  vec3 hue = mix(opal, foilTint, .22);
  // pastels from coral to violet, bluer towards the purple end
  float pastel = 1. - smoothstep(.30, .56, opal.g);
  hue = mix(hue, vec3(1., .90, .98), .27*pastel);
  float violet = pastel*smoothstep(-.10, .04, hue.b - hue.r);
  hue = mix(hue, vec3(.46, .54, 1.), .28*violet);

  float u = -d / FRAME_WIDTH;
  float band = .5 + .5*cos(k*1.18 + u*3.8);
  float glint = sq(.5 + .5*cos(k*FRAME_GLINT_FREQUENCY - .15));
  vec3 metal = mix(hue*(.62 + .36*band), vec3(1.), .44*glint);
  float strip = smoothstep(-.09, .08, u);
  float glow = gaussian(d*size.x / FRAME_GLOW_WIDTH);
  vec4 c = paint(vec4(0.), hue, glow*(.13 + .13*glint + .17*reflection));
  c = paint(c, metal, strip*(.52 + .19*reflection));
  float rim = gaussian((d+.002)*500.) + .45*gaussian((d+FRAME_WIDTH*.86)*650.);
  c = paint(c, vec3(1.), (.17 + .31*band)*rim);

  // adds the opal's chroma, without its luminance, only where the frame glints
  float highlight = smoothstep(.58, 1., max(glint, reflection));
  vec3 chroma = hue - dot(hue, vec3(.299, .587, .114));
  c.rgb = clamp(c.rgb + chroma*(.52*highlight*c.a), 0., c.a);
  c.rgb = mix(c.rgb, vec3(c.a), .10*highlight*rim);

  // a white reflection spreading softly from the middle of the frame
  float softBand = sq(sat(1. - sq((u - .55)*2.15)));
  float streak = sq(sq(glint))*(.32 + .20*reflection);
  return paint(c, vec3(1.), softBand*streak);
}

// lights each of the eight facets between a star's centre and its points differently
vec4 facet(vec4 c, vec2 q, vec2 slope, float radius, float seed, float pulse, float gain) {
  float roll = .23*sin(seed*13.45) + slope.x*.52 - slope.y*.41 + .13*sin(time*1.31 + seed);
  vec2 local = turn(q, -roll);
  vec2 pitch = turn(slope, -roll);
  vec2 t = local / radius * (vec2(1., .85) + vec2(.28, .16)*abs(pitch));
  float phase = seed*4.22 + 1.87*dot(slope, vec2(1., -.48)) + time*.39;
  vec3 hue = mix(foil(phase), vec3(1.), STAR_WHITE_MIX);
  vec2 apex = .245*pitch;
  vec2 delta = t - apex;
  vec2 sector = sign(delta);
  vec2 ray = abs(delta) / (.198 - sector*apex);
  vec2 tip = ray.x > ray.y ? vec2(sector.x, 0.) : vec2(0., sector.y);
  vec2 ab = tip - apex;
  float wing = ab.x*delta.y - ab.y*delta.x >= 0. ? 1. : -1.;
  vec2 ac = (tip + wing*vec2(-tip.y, tip.x))*.198 - apex;
  float det = ab.x*ac.y - ab.y*ac.x;
  float a = (delta.x*ac.y - delta.y*ac.x) / (det+.00001);
  float b = (ab.x*delta.y - ab.y*delta.x) / (det+.00001);
  float depth = 1. - a - b;
  vec3 normal = normalize(cross(vec3(ab, -.28), vec3(ac, -.28))*sign(det));
  vec3 key = normalize(vec3(-.58 + .47*slope.x, -.81 + .40*slope.y, 1.1));
  float lambert = sat(dot(normal, key));
  float spec = pow(sat(dot(normal, normalize(key+vec3(0., 0., 1.)))), 14.);
  vec3 face = mix(hue*.54 + .08, vec3(1.), .22 + .71*lambert) + .45*spec;
  face += .42*gaussian(min(abs(a), abs(b))*18.) + .32*sat(depth) + .24*gaussian(depth*8.);
  float aa = .48 / max(.5, radius*size.x);
  float glow = .55*exp(-dot(t,t)*sq(1.18)) + .15*exp(-dot(t,t)*sq(.65));
  c = paint(c, mix(hue, vec3(1.), .09), glow*gain);
  c = paint(c, face, smoothstep(-aa, aa, depth)*gain);
  return flash(c, local*vec2(1.04, .86), radius*(1.48 + .52*pulse), hue, gain*(.68 + .60*sq(pulse)));
}

// the raised stars never overlap, so only the one touching this pixel is drawn
struct Star {
  vec2 offset;
  float radius;
  float seed;
  float pulse;
  float gain;
};

void projectStar(inout Star star, vec2 p, vec2 slope,
                 float lift, float invLens, vec2 pos, float z, float span, float seed) {
  float altitude = z*lift;
  float mag = 1. / (1. - altitude*invLens);
  vec2 q = p - (pos + altitude*slope)*mag;
  float distanceToStar = max(abs(q.x), abs(q.y));
  float scale = STAR_SCALE*span*mag*(.35 + .65*lift);
  const float reach = 2.85;
  if (distanceToStar > scale*1.10*reach) return;

  float pulse = .5 + .5*sin(time*(2.14 + seed*.101) + seed*5.7 + dot(slope, vec2(3.6, -2.1)));
  float gain = smoothstep(0., .38, lift)*(.69 + .31*pulse);
  float radius = scale*(.88 + .22*pulse);
  if (gain >= .001 && distanceToStar <= radius*reach) {
    star = Star(q, radius, seed, pulse, gain);
  }
}

vec4 raisedStars(vec4 c, vec2 p) {
  vec2 rot = angle * ANGLE_RADIANS;
  float yaw = clamp(rot.x, -.71, .71);
  float pitch = clamp(rot.y, -.48, .48);
  vec2 slope = vec2(tan(yaw), tan(pitch)/cos(yaw));
  float lengthSlope = length(slope);
  float lift = smoothstep(.023, .455, lengthSlope) * (1. - smoothstep(.48, 1.16, abs(rot.x)));
  if (lift <= 0.) return c;
  float invLens = min(size.x/1000., .39) / (cos(yaw)*cos(pitch));
  slope *= min(1., .454/max(.001, lengthSlope));
  Star star = Star(vec2(0.), 0., 0., 0., 0.);
  projectStar(star, p, slope, lift, invLens, vec2( .107,  .290), .126, .024, 1.3);
  projectStar(star, p, slope, lift, invLens, vec2(-.290, -.592), .160, .031, 2.8);
  projectStar(star, p, slope, lift, invLens, vec2( .240,  .583), .205, .036, 4.4);
  projectStar(star, p, slope, lift, invLens, vec2(-.388,  .478), .184, .030, 7.2);
  projectStar(star, p, slope, lift, invLens, vec2( .267, -.512), .203, .036, 6.2);
  projectStar(star, p, slope, lift, invLens, vec2(-.443, -.196), .320, .049, 3.4);
  projectStar(star, p, slope, lift, invLens, vec2( .428,  .131), .335, .055, 5.1);
  projectStar(star, p, slope, lift, invLens, vec2(-.138,  .388), .382, .063, 1.8);
  if (star.radius == 0.) return c;
  return facet(c, star.offset, slope, star.radius, star.seed, star.pulse, star.gain);
}

vec4 effect(vec2 pos) {
  vec2 p = (pos - .5*size) / size.x;
  vec2 h = .5*size / size.x;
  float r = CARD_RADIUS;
  vec2 corner = abs(p) - h + r;
  float d = length(max(corner, 0.)) + min(max(corner.x, corner.y), 0.) - r;
  float card = 1. - smoothstep(-.0013, .0013, d);
#ifdef OVERLAY
  vec4 base = vec4(0.);
#else

  vec4 pixel = photoEval(clamp(pos, vec2(.5), size-.5));
  // a photo with rounded corners of its own gets the frame drawn into its transparent parts
  vec3 raw = pixel.rgb;
  if (min(corner.x, corner.y) > 0. && pixel.a < 1.) {
    card = min(card, pixel.a);
    raw /= max(pixel.a, .001);
  }
  vec4 base = vec4(raw*card, card);
#endif

  // leave the photo alone on a card turned nearly edge-on, and over the face
  float fade = 1. - smoothstep(1.15, 2.20, abs(angle.x));
  float edge = smoothstep(.212, .375, length((p+vec2(.04, .24))*vec2(1., .89)));
  if (fade <= .001 || edge == 0.) return vec4(base);
  vec2 v = angle*inversesqrt(1. + dot(angle, angle));
  float k = 2.44*v.x - 1.48*v.y + .44*time;
  vec3 tint = foil(11.*p.y + 7.*p.x - k*2.);
  vec4 c = base;
  if (card > 0.) {
#ifdef OVERLAY
    vec3 gloss = foilReflection(vec3(0.), vec3(.5), pos / size);
    c = vec4(gloss, max(gloss.r, max(gloss.g, gloss.b)))*card*0.65;
#else
    c.rgb = foilReflection(raw, raw, pos / size)*card;
#endif
    c = paint(c, tint, card*.58*dust(p, k));
  }
  // push the frame outside the photo's rounded edge, composited behind its soft border
  float frameDistance = max(d, 0.) - FRAME_WIDTH;
  if (card < 1. && frameDistance*size.x < 10.) {
#ifdef OVERLAY
    c += (1. - max(c.a, card))*frame(pos / size, frameDistance, 9.*p.x + 5.*p.y - 3.*k, tint);
#else
    c += (1. - c.a)*frame(pos / size, frameDistance, 9.*p.x + 5.*p.y - 3.*k, tint);
#endif
  }
  if (card > 0.) c = stars(c, (p+.063*v)*11., k*2.9, card*.99, .98);
  if (d < .094) c = stars(c, (p-.124*v)*4.67, -k*1.77, 1.-smoothstep(0., .094, d), .93);
  if (front > 0.) c = raisedStars(c, p);

#ifdef OVERLAY
  float label = 0.;
#else
  float label = smoothstep(.365, .405, p.x) * (1. - smoothstep(.478, .501, p.x))
              * smoothstep(.318, .415, abs(p.y)) * (1. - smoothstep(.682, .748, abs(p.y)));
#endif
  float border = (1. - smoothstep(.080, .174, abs(p.y)-h.y))
               * (1. - smoothstep(.121, .218, abs(p.x)-h.x));
  vec4 color = mix(base, c, fade*edge*(1. - .98*label)*border);
  return vec4(clamp(color.rgb, 0., color.a), sat(color.a));
}

void main() {
  vec2 pos = vec2(gl_FragCoord.x, canvasSize.y - gl_FragCoord.y) / pixelRatio - margin;
  fragColor = effect(pos);
}
