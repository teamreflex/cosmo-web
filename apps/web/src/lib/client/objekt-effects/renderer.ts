import { crystalSnowUniforms } from "./crystal-snow";
import crystalSnowShader from "./crystal-snow.frag?raw";
import type { CardPose, Uniforms } from "./pose";
import { starLiftUniforms } from "./star-lift";
import starLiftShader from "./star-lift.frag?raw";

export type ObjektEffectName = "snow" | "reprint";

export type CardSide = "front" | "back";

type ObjektEffect = {
  shader: string;
  getUniforms: (pose: CardPose) => Uniforms;
  /** how far it draws past the card's sides, and past its top and bottom, in card widths */
  margin: Record<CardSide, readonly [number, number]>;
};

const effects = {
  snow: {
    shader: crystalSnowShader,
    getUniforms: crystalSnowUniforms,
    margin: { front: [0.24, 0.24], back: [0.225, 0.225] },
  },
  reprint: {
    shader: starLiftShader,
    getUniforms: starLiftUniforms,
    margin: { front: [0.22, 0.18], back: [0.1, 0.1] },
  },
} satisfies Record<ObjektEffectName, ObjektEffect>;

/** One triangle that covers the whole canvas. */
const VERTEX_SHADER = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.);
}`;

export type Photo = {
  texture: WebGLTexture;
  /** height over width */
  ratio: number;
};

export type Program = {
  program: WebGLProgram;
  uniforms: Map<string, { location: WebGLUniformLocation; type: number }>;
};

type Drawing = {
  effect: ObjektEffectName;
  program: Program;
  /** null draws the see-through version, over whatever the card shows */
  photo: Photo | null;
  pose: CardPose;
};

/**
 * Fetched by an `<img>` because the Content-Security-Policy allows image hosts to images only, and
 * handed over as a bitmap because WebGL would decode the `<img>` again on the main thread.
 */
async function fetchImage(src: string, width: number) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();
  return createImageBitmap(image, {
    premultiplyAlpha: "premultiply",
    resizeWidth: Math.min(width, image.naturalWidth),
    resizeQuality: "high",
  });
}

/** Sharper than 2 costs a phone's graphics chip more than anyone can see. */
const getPixelRatio = () => Math.min(window.devicePixelRatio, 2);

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * A canvas and the shaders compiled on it. Compiling can take the graphics driver a second or
 * more, so a renderer outlives the card it was made for and the next card reuses it.
 */
class EffectRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #programs = new Map<string, Promise<Program>>();

  constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.#gl = gl;
  }

  /** Mobile browsers take the context back from pages in the background. */
  get isLost() {
    return this.#gl.isContextLost();
  }

  getProgram(name: ObjektEffectName, isOverlay: boolean) {
    const key = `${name}:${isOverlay}`;
    const program = this.#programs.get(key) ?? this.#compile(effects[name].shader, isOverlay);
    this.#programs.set(key, program);
    return program;
  }

  async #compile(shader: string, isOverlay: boolean): Promise<Program> {
    const gl = this.#gl;
    const program = gl.createProgram();
    const sources = [
      [gl.VERTEX_SHADER, VERTEX_SHADER],
      [gl.FRAGMENT_SHADER, `#version 300 es\n${isOverlay ? "#define OVERLAY\n" : ""}${shader}`],
    ] as const;
    const shaders = sources.map(([type, source]) => {
      const compiled = gl.createShader(type);
      if (compiled) {
        gl.shaderSource(compiled, source);
        gl.compileShader(compiled);
        gl.attachShader(program, compiled);
      }
      return compiled;
    });
    gl.linkProgram(program);

    // asking for the result any earlier blocks the page until the driver is done
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    while (
      parallel &&
      !gl.isContextLost() &&
      gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === false
    ) {
      await nextFrame();
    }

    if (!gl.isContextLost() && !gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = shaders.map((compiled) => compiled && gl.getShaderInfoLog(compiled));
      throw new Error("objekt effect shader failed to compile", {
        cause: [gl.getProgramInfoLog(program), ...logs].filter(Boolean).join("\n"),
      });
    }

    const uniforms: Program["uniforms"] = new Map();
    const count = Number(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) ?? 0);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      const location = info && gl.getUniformLocation(program, info.name);
      if (location) uniforms.set(info.name.replace("[0]", ""), { location, type: info.type });
    }

    // some drivers finish compiling on the first draw, so spend it on a single pixel. Unflushed, it
    // would wait in the queue and block the page when the card first sizes the canvas
    gl.useProgram(program);
    gl.viewport(0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.flush();

    return { program, uniforms };
  }

  /**
   * Loads an image for a card `cardWidth` pixels wide. Null when it can't be fetched or read, which
   * leaves the see-through version.
   */
  async loadPhoto(src: string, cardWidth: number): Promise<Photo | null> {
    const width = Math.round(cardWidth * getPixelRatio());
    // the browser may have cached a copy without CORS headers for the card, which a new URL skips
    const image = await fetchImage(src, width)
      .catch(() => fetchImage(`${src}?cors`, width))
      .catch(() => null);
    if (!image) return null;

    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ratio = image.height / image.width;
    image.close();
    return { texture, ratio };
  }

  deletePhoto(photo: Photo) {
    this.#gl.deleteTexture(photo.texture);
  }

  draw({ effect: name, program: { program, uniforms }, photo, pose }: Drawing) {
    const { canvas } = this;
    const gl = this.#gl;
    const effect = effects[name];
    const [marginX, marginY] = effect.margin[pose.isFront ? "front" : "back"].map((margin) =>
      Math.ceil(margin * pose.width),
    );
    if (marginX === undefined || marginY === undefined) return;

    const pixelRatio = getPixelRatio();
    const width = pose.width + marginX * 2;
    const height = pose.height + marginY * 2;
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    // resizing clears the canvas and is slow, so only when the card or its side changed
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.style.left = `${-marginX}px`;
      canvas.style.top = `${-marginY}px`;
    }

    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, photo?.texture ?? null);

    const values: Uniforms = {
      ...effect.getUniforms(pose),
      margin: [marginX, marginY],
      canvasSize: [pixelWidth, pixelHeight],
      pixelRatio: [pixelRatio],
      photoSize: [pose.width, pose.width * (photo?.ratio ?? 1)],
    };
    for (const [uniform, value] of Object.entries(values)) {
      const target = uniforms.get(uniform);
      // the driver drops a uniform its version of the shader doesn't use
      if (!target) continue;
      if (target.type === gl.FLOAT) gl.uniform1fv(target.location, value);
      else if (target.type === gl.FLOAT_VEC2) gl.uniform2fv(target.location, value);
      else if (target.type === gl.FLOAT_VEC3) gl.uniform3fv(target.location, value);
      else gl.uniform4fv(target.location, value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export type { EffectRenderer };

const idle: EffectRenderer[] = [];

/** Null when the browser has no WebGL 2, and the card goes without its effect. */
export function acquireRenderer(): EffectRenderer | null {
  const renderer = idle.pop();
  if (renderer) return renderer.isLost ? acquireRenderer() : renderer;

  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
  return gl && new EffectRenderer(canvas, gl);
}

export function releaseRenderer(renderer: EffectRenderer) {
  renderer.canvas.remove();
  idle.push(renderer);
}

/** Starts compiling an effect before a card asks for it. */
export async function warmUp(name: ObjektEffectName) {
  const renderer = acquireRenderer();
  if (!renderer) return;
  // handed back while it compiles, so a card opened meanwhile waits for this one
  releaseRenderer(renderer);
  await renderer.getProgram(name, false);
}
