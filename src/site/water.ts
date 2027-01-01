/**
 * Water for the first page. The scene draws flat white shapes (streams, drops, pools) into a small picture.
 * The graphics card blurs it, so that neighbouring shapes run together like liquid, and then lights it as water.
 */
const QUAD = `#version 300 es
in vec2 at; out vec2 uv; void main() { uv = at * .5 + .5; gl_Position = vec4(at, 0, 1); }`;

const BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 color; uniform sampler2D from; uniform vec2 by;
void main() {
  float sum = texture(from, uv).r * .1964826;
  sum += (texture(from, uv + by * 1.411765).r + texture(from, uv - by * 1.411765).r) * .2969069;
  sum += (texture(from, uv + by * 3.294118).r + texture(from, uv - by * 3.294118).r) * .0944704;
  sum += (texture(from, uv + by * 5.176471).r + texture(from, uv - by * 5.176471).r) * .0103814;
  color = vec4(sum, 0, 0, 1);
}`;

/** The height of small waves: now in red, one step ago in green. */
const RIPPLE = `#version 300 es
precision highp float; in vec2 uv; out vec4 color;
uniform sampler2D from, shape; uniform vec2 texel; uniform float moved, aspect; uniform vec4 hits[8]; uniform int count;
void main() {
  vec2 at = uv + vec2(0, moved);
  vec2 was = texture(from, at).rg;
  float around = texture(from, at + vec2(texel.x, 0)).r + texture(from, at - vec2(texel.x, 0)).r + texture(from, at + vec2(0, texel.y)).r + texture(from, at - vec2(0, texel.y)).r;
  float next = (around * .5 - was.g) * .982;
  for (int i = 0; i < count; i++) { vec2 d = (uv - hits[i].xy) * vec2(aspect, 1); next += hits[i].w * exp(-dot(d, d) / (hits[i].z * hits[i].z)); }
  next *= smoothstep(.2, .6, texture(shape, uv).r) * step(at.y, 1.) * step(0., at.y);
  color = vec4(clamp(next, -1., 1.), was.r, 0, 1);
}`;

const LIGHT = `#version 300 es
precision highp float; in vec2 uv; out vec4 color;
uniform sampler2D near, far, ripple, words; uniform vec2 size, texel; uniform float time, page, shrunk; uniform vec4 box;
const vec3 SKY = vec3(.737, .851, .918), DEEP = vec3(.33, .60, .75), INK = vec3(.043, .133, .188);
float wave(vec2 p) {
  p += vec2(sin(p.y * .9 + time * .5), cos(p.x * .7 - time * .4)) * .9;
  return sin(p.x * 1.1 + time * .6) * sin(p.y * 1.3 - time * .7) + .5 * sin(p.x * 2.3 - p.y * 1.7 + time);
}
float net(vec2 p) {
  float bright = 0.;
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    p += vec2(sin(p.y * 1.25 + time * .42 + k * 1.7), cos(p.x * 1.15 - time * .36 + k * 2.3)) * .75;
    bright += .022 / (abs(sin(p.x) * cos(p.y)) + .035);
  }
  return clamp(bright - .28, 0., 1.);
}
float height(vec2 at) { return texture(near, at).r * .55 + texture(far, at).r * .75; }
void main() {
  float edge = texture(near, uv).r, soft = fwidth(edge) * .9 + .004;
  float inside = smoothstep(.5 - soft, .5 + soft, edge);
  float shade = smoothstep(.12, .85, texture(far, uv + vec2(-.006 * size.y / size.x, .012)).r) * .16 * (1. - inside);
  if (inside < .003 && shade < .003) { color = vec4(0); return; }
  vec2 step1 = texel * 1.5;
  vec2 slope = vec2(height(uv + vec2(step1.x, 0)) - height(uv - vec2(step1.x, 0)), height(uv + vec2(0, step1.y)) - height(uv - vec2(0, step1.y)));
  vec2 cell = 1. / vec2(textureSize(ripple, 0));
  vec2 rings = vec2(texture(ripple, uv + vec2(cell.x, 0)).r - texture(ripple, uv - vec2(cell.x, 0)).r, texture(ripple, uv + vec2(0, cell.y)).r - texture(ripple, uv - vec2(0, cell.y)).r);
  vec2 place = vec2(uv.x * size.x, page + (1. - uv.y) * size.y);
  float deep = smoothstep(.75, 1., texture(far, uv).r);
  vec2 p = place * .0105;
#ifdef SOFT
  vec2 swell = vec2(0);
#else
  vec2 swell = vec2(wave(p + vec2(.12, 0)) - wave(p - vec2(.12, 0)), wave(p + vec2(0, .12)) - wave(p - vec2(0, .12))) * .055 * deep;
#endif
  vec3 normal = normalize(vec3(-slope * 6.5 - rings * 2.6 - swell, 1.));
  vec3 sun = normalize(vec3(-.45, .75, .75));
  float facing = dot(normal.xy, sun.xy);
  vec3 water = mix(SKY, DEEP, clamp(.10 - facing * .75, 0., .72));
  water = mix(water, vec3(1.), smoothstep(.0, .9, facing) * .55);
  float light = net(place * .0052 + normal.xy * .9);
  water = mix(water, vec3(1.), light * .5 * deep);
  vec2 bent = uv - normal.xy * vec2(.020 * size.y / size.x, .020);
  vec2 word = (vec2(bent.x * size.x, page + (1. - bent.y) * size.y) - box.xy) / box.zw;
  if (word.x > 0. && word.x < 1. && word.y > 0. && word.y < 1.) water = mix(water, INK, textureLod(words, word, shrunk).a * .94);
  float glint = pow(max(dot(normal, normalize(sun + vec3(0, 0, 1))), 0.), 90.);
  water = mix(water, vec3(1.), min(glint * (.25 + .75 * (1. - deep)), 1.));
  float rim = smoothstep(.5, .62, edge) * (1. - smoothstep(.62, .86, edge));
  water = mix(water, vec3(1.), rim * clamp(-facing * 1.6, 0., 1.) * .55);
  color = vec4(water * inside + INK * shade, inside + shade);
}`;

export interface Water {
  /** No graphics card: the processor draws, with less detail. */
  readonly isSoft: boolean;
  /** The sharpness to begin with. */
  start(): number;
  /** Draws some water and says how many milliseconds one picture takes. Ends early when that is more than `most`. */
  cost(most: number): number;
  /** `page`: the place of the page where the picture begins. `paint` draws in page pixels, white is water. */
  draw(page: number, time: number, paint: (ink: CanvasRenderingContext2D) => void): void;
  /** Something falls into the water at this place of the page. */
  hit(x: number, y: number, radius: number, strength: number): void;
  /** Words that lie under the surface, drawn once and then bent by the waves. */
  words(box: { x: number; y: number; width: number; height: number }, paint: (ink: CanvasRenderingContext2D) => void): void;
  /** `quality` 1 is the sharpest. */
  resize(quality: number): void;
}

const INK_SCALE = 0.5;
const SOFT_INK_SCALE = 0.35;
/** So many dots can a processor light in time. */
const SOFT_DOTS = 800_000;
const RIPPLE_SCALE = 0.2;
const MAX_HITS = 8;

/** Null when this browser cannot do it. Then the page keeps its still picture. `maySoft`: also try it without a graphics card. */
export function createWater(canvas: HTMLCanvasElement, maySoft: boolean): Water | null {
  const wish: WebGLContextAttributes = { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' };
  const card = canvas.getContext('webgl2', { ...wish, failIfMajorPerformanceCaveat: true });
  const gl = card ?? (maySoft ? canvas.getContext('webgl2', wish) : null);
  const isSoft = !card;
  const inkScale = isSoft ? SOFT_INK_SCALE : INK_SCALE;
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
  gl.getExtension('OES_texture_float_linear');

  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = (source: string) => {
    const made = gl.createProgram();
    gl.attachShader(made, compile(gl.VERTEX_SHADER, QUAD));
    gl.attachShader(made, compile(gl.FRAGMENT_SHADER, source));
    gl.bindAttribLocation(made, 0, 'at');
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made) ?? 'water');
    const places = new Map<string, WebGLUniformLocation | null>();
    return { use: () => gl.useProgram(made), at: (name: string) => places.get(name) ?? places.set(name, gl.getUniformLocation(made, name)).get(name)! };
  };
  const blur = program(BLUR);
  const ripple = program(RIPPLE);
  const light = program(isSoft ? LIGHT.replace('\n', '\n#define SOFT\n') : LIGHT);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = (): WebGLTexture => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return made;
  };
  const target = () => ({ picture: texture(), frame: gl.createFramebuffer() });
  const fit = ({ picture, frame }: ReturnType<typeof target>, width: number, height: number): void => {
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const flat = document.createElement('canvas');
  const ink = flat.getContext('2d', { willReadFrequently: false })!;
  const sheet = document.createElement('canvas');
  const pen = sheet.getContext('2d')!;
  const flatPicture = texture();
  const [near, far, spare] = [target(), target(), target()];
  let rings = [target(), target()] as [ReturnType<typeof target>, ReturnType<typeof target>];
  const wordsPicture = texture();
  // Smaller copies of the words, so that their edges stay even when the picture is small.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.generateMipmap(gl.TEXTURE_2D);
  let box = { x: 0, y: 0, width: 1, height: 1 };
  let size = { width: 1, height: 1, inkWidth: 1, inkHeight: 1, ringWidth: 1, ringHeight: 1 };
  let hits: { x: number; y: number; radius: number; strength: number }[] = [];
  let lastPage: number | null = null;

  const bind = (unit: number, picture: WebGLTexture): void => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, picture); };
  const run = (frame: WebGLFramebuffer | null, width: number, height: number): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  /** `reach` is in page pixels. */
  const smooth = (from: WebGLTexture, to: ReturnType<typeof target>, reach: number): void => {
    blur.use();
    gl.uniform1i(blur.at('from'), 0);
    bind(0, from);
    gl.uniform2f(blur.at('by'), reach / size.width, 0);
    run(spare.frame, size.inkWidth, size.inkHeight);
    bind(0, spare.picture);
    gl.uniform2f(blur.at('by'), 0, reach / size.height);
    run(to.frame, size.inkWidth, size.inkHeight);
  };

  // More than this nobody sees in moving water, and phones stay cool.
  const finest = (): number => Math.min(devicePixelRatio, 1.5, 2200 / canvas.clientWidth);

  const water: Water = {
    isSoft,
    start: () => (isSoft ? Math.min(1, Math.sqrt(SOFT_DOTS / (canvas.clientWidth * canvas.clientHeight)) / finest()) : 1),
    cost(most) {
      const pixel = new Uint8Array(4);
      const one = (): number => {
        const from = performance.now();
        water.draw(0, 0, (pen) => pen.fillRect(0, size.height * 0.45, size.width, size.height));
        // Reading from the picture waits until it is drawn.
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return performance.now() - from;
      };
      one(); // The first one also prepares everything.
      const first = one();
      return first > most ? first : (first + one() + one()) / 3;
    },
    resize(quality) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const density = finest() * quality;
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      size = { width, height, inkWidth: Math.ceil(width * inkScale), inkHeight: Math.ceil(height * inkScale), ringWidth: Math.ceil(width * RIPPLE_SCALE), ringHeight: Math.ceil(height * RIPPLE_SCALE) };
      flat.width = size.inkWidth;
      flat.height = size.inkHeight;
      for (const one of [near, far, spare]) fit(one, size.inkWidth, size.inkHeight);
      for (const one of rings) fit(one, size.ringWidth, size.ringHeight);
      lastPage = null;
    },
    hit(x, y, radius, strength) {
      if (hits.length < MAX_HITS) hits.push({ x, y, radius, strength });
    },
    words(at, paint) {
      box = at;
      const density = Math.min(devicePixelRatio, 2);
      // Setting the size also clears it.
      sheet.width = Math.max(1, Math.round(at.width * density));
      sheet.height = Math.max(1, Math.round(at.height * density));
      pen.scale(density, density);
      paint(pen);
      bind(0, wordsPicture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    draw(page, time, paint) {
      ink.setTransform(1, 0, 0, 1, 0, 0);
      ink.clearRect(0, 0, flat.width, flat.height);
      ink.setTransform(inkScale, 0, 0, inkScale, 0, -page * inkScale);
      ink.fillStyle = ink.strokeStyle = '#fff';
      paint(ink);
      gl.disable(gl.BLEND);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      bind(0, flatPicture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flat);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      smooth(flatPicture, near, 1.8);
      smooth(near.picture, far, 4.4);

      const moved = lastPage === null ? 0 : (lastPage - page) / size.height;
      lastPage = page;
      ripple.use();
      gl.uniform1i(ripple.at('from'), 0);
      gl.uniform1i(ripple.at('shape'), 1);
      gl.uniform2f(ripple.at('texel'), 1 / size.ringWidth, 1 / size.ringHeight);
      gl.uniform1f(ripple.at('aspect'), size.width / size.height);
      for (let step = 0; step < 2; step++) {
        const list = step === 0 ? hits : [];
        gl.uniform1i(ripple.at('count'), list.length);
        if (list.length) gl.uniform4fv(ripple.at('hits'), list.flatMap((one) => [one.x / size.width, 1 - (one.y - page) / size.height, one.radius / size.height, one.strength]));
        gl.uniform1f(ripple.at('moved'), step === 0 ? moved : 0);
        bind(0, rings[0].picture);
        bind(1, near.picture);
        run(rings[1].frame, size.ringWidth, size.ringHeight);
        rings = [rings[1], rings[0]];
      }
      hits = [];

      light.use();
      for (const [i, [name, picture]] of ([['near', near.picture], ['far', far.picture], ['ripple', rings[0].picture], ['words', wordsPicture]] as const).entries()) {
        bind(i, picture);
        gl.uniform1i(light.at(name), i);
      }
      gl.uniform2f(light.at('size'), size.width, size.height);
      gl.uniform2f(light.at('texel'), 2 / size.width, 2 / size.height);
      gl.uniform1f(light.at('time'), time);
      gl.uniform1f(light.at('page'), page);
      gl.uniform1f(light.at('shrunk'), Math.max(0, Math.log2((Math.min(devicePixelRatio, 2) * size.width) / canvas.width)));
      gl.uniform4f(light.at('box'), box.x, box.y, box.width, box.height);
      run(null, canvas.width, canvas.height);
    },
  };
  return water;
}
