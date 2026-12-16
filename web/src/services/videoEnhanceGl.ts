import { VIDEO_ENHANCE_PRESETS, type VideoEnhancePresetId } from '@metaserch/shared';

export interface EnhanceUniforms {
  enabled: boolean;
  sharpness: number;
  bloomIntensity: number;
  contrastGain: number;
  vibrance: number;
  bloomThreshold: number;
}

export function computeEnhanceUniforms(
  mode: VideoEnhancePresetId,
  sharpnessPercent: number,
  glowPercent: number,
  contrastPercent: number
): EnhanceUniforms {
  if (mode === 'OFF') {
    return {
      enabled: false,
      sharpness: 0,
      bloomIntensity: 0,
      contrastGain: 0,
      vibrance: 0,
      bloomThreshold: 0.85
    };
  }
  const clamp = (v: number) => Math.max(0, Math.min(1, v / 100));
  return {
    enabled: true,
    sharpness: clamp(sharpnessPercent),
    bloomIntensity: clamp(glowPercent),
    contrastGain: clamp(contrastPercent),
    vibrance: mode === 'ANIME_ULTRA' ? 0.34 : mode === 'FOUR_K_GLOW' ? 0.24 : 0.08,
    bloomThreshold: mode === 'ANIME_ULTRA' ? 0.68 : 0.74
  };
}

export function shouldBypassUpscale(
  sourceWidth: number,
  sourceHeight: number,
  displayWidth: number,
  displayHeight: number
): boolean {
  if (sourceWidth <= 0 || sourceHeight <= 0) return false;
  return sourceWidth >= displayWidth && sourceHeight >= displayHeight;
}

export function computeAspectPreservedRenderSize(
  videoWidth: number,
  videoHeight: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (videoWidth <= 0 || videoHeight <= 0) return { width: 1280, height: 720 };
  const bypassUp = shouldBypassUpscale(videoWidth, videoHeight, maxWidth, maxHeight);
  if (bypassUp) {
    const capScale = Math.min(1, 3840 / videoWidth, 2160 / videoHeight);
    return {
      width: Math.max(2, Math.round(videoWidth * capScale)),
      height: Math.max(2, Math.round(videoHeight * capScale))
    };
  }
  const scale = Math.min(1, maxWidth / videoWidth, maxHeight / videoHeight);
  return {
    width: Math.max(2, Math.round(videoWidth * scale)),
    height: Math.max(2, Math.round(videoHeight * scale))
  };
}

export function getCssFallbackFilter(mode: VideoEnhancePresetId): string {
  return VIDEO_ENHANCE_PRESETS.find((p) => p.id === mode)?.cssFilter ?? 'none';
}

const VERTEX_SHADER_SRC = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const SHARPEN_FRAGMENT_SRC = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_sharpness;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 c = texture(u_tex, v_uv).rgb;
  vec3 n = texture(u_tex, v_uv + vec2(0.0, -u_texel.y)).rgb;
  vec3 s = texture(u_tex, v_uv + vec2(0.0, u_texel.y)).rgb;
  vec3 w = texture(u_tex, v_uv + vec2(-u_texel.x, 0.0)).rgb;
  vec3 e = texture(u_tex, v_uv + vec2(u_texel.x, 0.0)).rgb;

  // Mild edge-preserving denoise blend
  vec3 avg4 = (n + s + w + e) * 0.25;
  vec3 minC = min(c, min(min(n, s), min(w, e)));
  vec3 maxC = max(c, max(max(n, s), max(w, e)));
  vec3 diff = abs(c - avg4);
  float flatMask = smoothstep(0.08, 0.015, max(diff.r, max(diff.g, diff.b)));
  vec3 base = mix(c, mix(c, avg4, 0.32), flatMask * u_sharpness);

  // AMD FidelityFX CAS-style halo-clamped sharpening
  vec3 amp = clamp(min(minC, 1.0 - maxC) / max(maxC, vec3(0.001)), 0.0, 1.0);
  vec3 wCas = sqrt(amp) * (-mix(0.0, 0.19, u_sharpness));
  vec3 sharpened = (base + (n + s + w + e) * wCas) / (1.0 + 4.0 * wCas);
  outColor = vec4(clamp(sharpened, 0.0, 1.0), 1.0);
}`;

const BLOOM_EXTRACT_SRC = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform float u_threshold;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 c = texture(u_tex, v_uv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = smoothstep(u_threshold - 0.08, u_threshold + 0.14, lum);
  outColor = vec4(c * soft, 1.0);
}`;

const BLUR_FRAGMENT_SRC = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_dir;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 acc = texture(u_tex, v_uv).rgb * 0.227027;
  acc += texture(u_tex, v_uv + u_dir * 1.3846).rgb * 0.316216;
  acc += texture(u_tex, v_uv - u_dir * 1.3846).rgb * 0.316216;
  acc += texture(u_tex, v_uv + u_dir * 3.2307).rgb * 0.070270;
  acc += texture(u_tex, v_uv - u_dir * 3.2307).rgb * 0.070270;
  outColor = vec4(acc, 1.0);
}`;

const COMPOSITE_FRAGMENT_SRC = `#version 300 es
precision mediump float;
uniform sampler2D u_sharp;
uniform sampler2D u_bloom;
uniform float u_bloomGain;
uniform float u_contrast;
uniform float u_vibrance;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 sharp = texture(u_sharp, v_uv).rgb;
  vec3 bloom = texture(u_bloom, v_uv).rgb;

  // Screen-blend highlight glow to avoid blown-out whites
  vec3 glowScaled = bloom * (u_bloomGain * 0.55);
  vec3 combined = 1.0 - (1.0 - sharp) * (1.0 - glowScaled);

  // Gentle S-curve contrast around midpoint 0.5
  vec3 scurve = combined * combined * (3.0 - 2.0 * combined);
  vec3 graded = mix(combined, scurve, u_contrast * 0.48);

  // Adaptive vibrance protecting neutral and lower-saturation tones
  float maxCh = max(graded.r, max(graded.g, graded.b));
  float minCh = min(graded.r, min(graded.g, graded.b));
  float sat = maxCh - minCh;
  float lum = dot(graded, vec3(0.299, 0.587, 0.114));
  vec3 gray = vec3(lum);
  float boost = u_vibrance * (1.0 - clamp(sat * 1.1, 0.0, 1.0));
  vec3 finalRgb = clamp(mix(gray, graded, 1.0 + boost), 0.0, 1.0);

  outColor = vec4(finalRgb, 1.0);
}`;

function compileProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create WebGL shader');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const msg = gl.getShaderInfoLog(shader) || 'Shader compile error';
      gl.deleteShader(shader);
      throw new Error(msg);
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to link WebGL program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const msg = gl.getProgramInfoLog(prog) || 'Program link error';
    gl.deleteProgram(prog);
    throw new Error(msg);
  }
  return prog;
}

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

function createFbo(gl: WebGL2RenderingContext, width: number, height: number): FboTarget {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);

  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, width, height };
}

interface UniformLocs {
  sharpTex: WebGLUniformLocation | null;
  sharpTexel: WebGLUniformLocation | null;
  sharpAmount: WebGLUniformLocation | null;
  extractTex: WebGLUniformLocation | null;
  extractThreshold: WebGLUniformLocation | null;
  blurTex: WebGLUniformLocation | null;
  blurDir: WebGLUniformLocation | null;
  compSharp: WebGLUniformLocation | null;
  compBloom: WebGLUniformLocation | null;
  compBloomGain: WebGLUniformLocation | null;
  compContrast: WebGLUniformLocation | null;
  compVibrance: WebGLUniformLocation | null;
}

export class WebGl2EnhancePipeline {
  private gl: WebGL2RenderingContext | null = null;
  private videoTex: WebGLTexture | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private sharpProg: WebGLProgram | null = null;
  private extractProg: WebGLProgram | null = null;
  private blurProg: WebGLProgram | null = null;
  private compProg: WebGLProgram | null = null;
  private locs: UniformLocs | null = null;
  private sharpTarget: FboTarget | null = null;
  private bloomA: FboTarget | null = null;
  private bloomB: FboTarget | null = null;
  private uniforms: EnhanceUniforms;
  private rvfcHandle: number | null = null;
  private rafHandle: number | null = null;
  private disposed = false;

  private onSeeked = () => {
    this.renderFrame();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.dispose();
    this.onFallback('WebGL2 context lost');
  };

  constructor(
    private video: HTMLVideoElement,
    private canvas: HTMLCanvasElement,
    initialUniforms: EnhanceUniforms,
    private onFallback: (reason: string) => void
  ) {
    this.uniforms = initialUniforms;
    this.init();
  }

  public updateUniforms(next: EnhanceUniforms): void {
    this.uniforms = next;
    if (!this.disposed) {
      this.renderFrame();
    }
  }

  private init(): void {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    });
    if (!gl) {
      this.onFallback('WebGL2 context unavailable on this device');
      return;
    }

    try {
      this.gl = gl;
      this.sharpProg = compileProgram(gl, VERTEX_SHADER_SRC, SHARPEN_FRAGMENT_SRC);
      this.extractProg = compileProgram(gl, VERTEX_SHADER_SRC, BLOOM_EXTRACT_SRC);
      this.blurProg = compileProgram(gl, VERTEX_SHADER_SRC, BLUR_FRAGMENT_SRC);
      this.compProg = compileProgram(gl, VERTEX_SHADER_SRC, COMPOSITE_FRAGMENT_SRC);

      this.locs = {
        sharpTex: gl.getUniformLocation(this.sharpProg, 'u_tex'),
        sharpTexel: gl.getUniformLocation(this.sharpProg, 'u_texel'),
        sharpAmount: gl.getUniformLocation(this.sharpProg, 'u_sharpness'),
        extractTex: gl.getUniformLocation(this.extractProg, 'u_tex'),
        extractThreshold: gl.getUniformLocation(this.extractProg, 'u_threshold'),
        blurTex: gl.getUniformLocation(this.blurProg, 'u_tex'),
        blurDir: gl.getUniformLocation(this.blurProg, 'u_dir'),
        compSharp: gl.getUniformLocation(this.compProg, 'u_sharp'),
        compBloom: gl.getUniformLocation(this.compProg, 'u_bloom'),
        compBloomGain: gl.getUniformLocation(this.compProg, 'u_bloomGain'),
        compContrast: gl.getUniformLocation(this.compProg, 'u_contrast'),
        compVibrance: gl.getUniformLocation(this.compProg, 'u_vibrance')
      };

      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      if (!vao || !vbo) throw new Error('Failed to create vertex buffer');
      this.vao = vao;
      this.vbo = vbo;

      const quad = new Float32Array([
        -1, -1, 0, 0,
        1, -1, 1, 0,
        -1, 1, 0, 1,
        1, 1, 1, 1
      ]);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);

      const vTex = gl.createTexture();
      if (!vTex) throw new Error('Failed to allocate video texture');
      this.videoTex = vTex;
      gl.bindTexture(gl.TEXTURE_2D, vTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.canvas.addEventListener('webglcontextlost', this.onContextLost);
      this.video.addEventListener('seeked', this.onSeeked);
      this.video.addEventListener('loadeddata', this.onSeeked);

      this.renderFrame();
      this.scheduleNextFrame();
    } catch (err) {
      this.dispose();
      this.onFallback((err as Error).message);
    }
  }

  private ensureTargets(w: number, h: number): void {
    const gl = this.gl!;
    const bw = Math.max(64, Math.floor(w / 4));
    const bh = Math.max(36, Math.floor(h / 4));
    if (!this.sharpTarget || this.sharpTarget.width !== w || this.sharpTarget.height !== h) {
      this.deleteFbo(this.sharpTarget);
      this.deleteFbo(this.bloomA);
      this.deleteFbo(this.bloomB);
      this.sharpTarget = createFbo(gl, w, h);
      this.bloomA = createFbo(gl, bw, bh);
      this.bloomB = createFbo(gl, bw, bh);
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private renderFrame(): void {
    if (this.disposed || !this.gl || !this.locs || !this.uniforms.enabled) return;
    if (this.video.readyState < 2 || this.video.videoWidth <= 0 || this.video.videoHeight <= 0) {
      return;
    }

    const gl = this.gl;
    const locs = this.locs;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxW = Math.max(320, Math.round((this.canvas.clientWidth || 1280) * dpr));
    const maxH = Math.max(180, Math.round((this.canvas.clientHeight || 720) * dpr));
    const { width: targetW, height: targetH } = computeAspectPreservedRenderSize(
      this.video.videoWidth,
      this.video.videoHeight,
      maxW,
      maxH
    );

    this.ensureTargets(targetW, targetH);

    try {
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
    } catch (err) {
      this.dispose();
      this.onFallback((err as Error).message || 'Cross-origin texture blocked');
      return;
    }

    gl.bindVertexArray(this.vao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sharpTarget!.fbo);
    gl.viewport(0, 0, targetW, targetH);
    gl.useProgram(this.sharpProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.uniform1i(locs.sharpTex, 0);
    gl.uniform2f(locs.sharpTexel, 1 / targetW, 1 / targetH);
    gl.uniform1f(locs.sharpAmount, this.uniforms.sharpness);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const bw = this.bloomA!.width;
    const bh = this.bloomA!.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA!.fbo);
    gl.viewport(0, 0, bw, bh);
    gl.useProgram(this.extractProg);
    gl.bindTexture(gl.TEXTURE_2D, this.sharpTarget!.tex);
    gl.uniform1i(locs.extractTex, 0);
    gl.uniform1f(locs.extractThreshold, this.uniforms.bloomThreshold);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.useProgram(this.blurProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB!.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA!.tex);
    gl.uniform1i(locs.blurTex, 0);
    gl.uniform2f(locs.blurDir, 1.6 / bw, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA!.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomB!.tex);
    gl.uniform2f(locs.blurDir, 0, 1.6 / bh);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, targetW, targetH);
    gl.useProgram(this.compProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sharpTarget!.tex);
    gl.uniform1i(locs.compSharp, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA!.tex);
    gl.uniform1i(locs.compBloom, 1);
    gl.uniform1f(locs.compBloomGain, this.uniforms.bloomIntensity);
    gl.uniform1f(locs.compContrast, this.uniforms.contrastGain);
    gl.uniform1f(locs.compVibrance, this.uniforms.vibrance);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    const vid = this.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (typeof vid.requestVideoFrameCallback === 'function') {
      this.rvfcHandle = vid.requestVideoFrameCallback(() => {
        this.renderFrame();
        this.scheduleNextFrame();
      });
    } else {
      this.rafHandle = window.requestAnimationFrame(() => {
        this.renderFrame();
        this.scheduleNextFrame();
      });
    }
  }

  private deleteFbo(target: FboTarget | null): void {
    if (!target || !this.gl) return;
    this.gl.deleteFramebuffer(target.fbo);
    this.gl.deleteTexture(target.tex);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.video.removeEventListener('seeked', this.onSeeked);
    this.video.removeEventListener('loadeddata', this.onSeeked);
    const vid = this.video as HTMLVideoElement & {
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    if (this.rvfcHandle !== null && typeof vid.cancelVideoFrameCallback === 'function') {
      vid.cancelVideoFrameCallback(this.rvfcHandle);
    }
    if (this.rafHandle !== null) {
      window.cancelAnimationFrame(this.rafHandle);
    }
    if (this.gl) {
      this.deleteFbo(this.sharpTarget);
      this.deleteFbo(this.bloomA);
      this.deleteFbo(this.bloomB);
      if (this.videoTex) this.gl.deleteTexture(this.videoTex);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.vbo) this.gl.deleteBuffer(this.vbo);
      if (this.sharpProg) this.gl.deleteProgram(this.sharpProg);
      if (this.extractProg) this.gl.deleteProgram(this.extractProg);
      if (this.blurProg) this.gl.deleteProgram(this.blurProg);
      if (this.compProg) this.gl.deleteProgram(this.compProg);
    }
    this.sharpTarget = null;
    this.bloomA = null;
    this.bloomB = null;
    this.gl = null;
  }
}
