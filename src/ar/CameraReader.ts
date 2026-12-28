/** Copies the AR camera image (an opaque WebGL texture) into ordinary pixels, rows top to bottom. */
import type { RGBA } from '../scan/image';

export class CameraReader {
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private target: WebGLTexture | null = null;
  private fbo: WebGLFramebuffer | null = null;

  constructor(private gl: WebGL2RenderingContext) {}

  private init() {
    const gl = this.gl, program = gl.createProgram()!;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(program, s);
      return s;
    };
    // One triangle over the whole target. Flipped, because readPixels starts at the bottom row.
    shader(gl.VERTEX_SHADER, `#version 300 es
      out vec2 uv;
      void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`);
    shader(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      uniform sampler2D image; in vec2 uv; out vec4 color;
      void main() { color = texture(image, uv); }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`camera shader: ${gl.getProgramInfoLog(program)}`);
    this.program = program; this.vao = gl.createVertexArray(); this.target = gl.createTexture(); this.fbo = gl.createFramebuffer();
  }

  /** The caller must reset the 3D engine's cached GL state afterwards. */
  read(source: WebGLTexture, srcW: number, srcH: number, maxSide: number): RGBA {
    if (!this.program) this.init();
    const gl = this.gl, k = Math.min(1, maxSide / Math.max(srcW, srcH)), w = Math.round(srcW * k), h = Math.round(srcH * k);
    const before = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.target);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0);
    for (const cap of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.BLEND, gl.CULL_FACE]) gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.bindSampler(0, null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const data = new Uint8ClampedArray(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data.buffer));
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, before);
    return { data, width: w, height: h };
  }
}
