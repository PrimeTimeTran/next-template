/**
 * Minimal WebGL2 renderer for <CursorFlock />: instanced, flat-shaded birds plus
 * the thin lines connecting neighbours, drawn through a perspective camera.
 */

export type Vec3 = [number, number, number]

export interface Camera {
  position: Vec3
  right: Vec3
  up: Vec3
  forward: Vec3
  /** Distance at which one world unit is exactly one CSS pixel. */
  focal: number
  width: number
  height: number
}

/** position(3) scale(1) forward(3) alpha(1) up(3) color(3) wing angles(2) */
export const BIRD_STRIDE = 16
/** position(3) color(3) alpha(1) */
export const LINE_STRIDE = 7

const NEAR = 40
const FAR = 6000

// --- Bird mesh -------------------------------------------------------------
// Model space: +z is forward, +y is up, wings extend along x. One unit is
// roughly half a wingspan. The 4th component marks wing vertices, which the
// vertex shader folds around the shoulder and the elbow.
const SHOULDER = 0.1
const ELBOW = 0.5

function buildBirdMesh() {
  const out: number[] = []
  const tri = (a: Vec3, b: Vec3, c: Vec3, wing = 0) => {
    for (const v of [a, b, c]) out.push(...v, wing)
  }

  // Body: a beak and a tail point joined by a diamond-shaped ring
  const beak: Vec3 = [0, 0.02, 0.72]
  const rump: Vec3 = [0, 0.03, -0.5]
  const ring: Vec3[] = [
    [0, 0.13, 0.16],
    [SHOULDER, 0, 0.16],
    [0, -0.12, 0.16],
    [-SHOULDER, 0, 0.16],
  ]
  ring.forEach((v, i) => {
    const next = ring[(i + 1) % ring.length]
    tri(beak, v, next)
    tri(rump, next, v)
  })

  // Tail fan with a notch
  const notch: Vec3 = [0, 0.03, -0.66]
  tri([0, 0.04, -0.3], [0.2, 0.03, -0.82], notch)
  tri([0, 0.04, -0.3], notch, [-0.2, 0.03, -0.82])

  // Wings: a broad inner panel and a swept, tapering outer panel
  for (const side of [1, -1]) {
    const rootFront: Vec3 = [side * SHOULDER, 0.03, 0.26]
    const rootBack: Vec3 = [side * SHOULDER, 0.03, -0.2]
    const elbowFront: Vec3 = [side * ELBOW, 0.03, 0.32]
    const elbowBack: Vec3 = [side * ELBOW, 0.03, -0.14]
    const tip: Vec3 = [side * 1.08, 0.03, -0.16]
    tri(rootFront, elbowFront, elbowBack, 1)
    tri(rootFront, elbowBack, rootBack, 1)
    tri(elbowFront, tip, elbowBack, 1)
  }

  return new Float32Array(out)
}

// --- Shaders ---------------------------------------------------------------
const BIRD_VERTEX = `#version 300 es
layout(location=0) in vec4 aVertex;
layout(location=1) in vec4 aPosScale;
layout(location=2) in vec4 aForwardAlpha;
layout(location=3) in vec3 aUp;
layout(location=4) in vec3 aColor;
layout(location=5) in vec2 aWing;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec3 vColor;
out float vAlpha;

void main() {
  vec3 p = aVertex.xyz;
  if (aVertex.w > 0.5) {
    float side = sign(p.x);
    float span = abs(p.x);
    float inner = min(span, ${ELBOW}) - ${SHOULDER};
    float outer = max(span - ${ELBOW}, 0.0);
    p.x = side * (${SHOULDER} + inner * cos(aWing.x) + outer * cos(aWing.y));
    p.y += inner * sin(aWing.x) + outer * sin(aWing.y);
  }
  vec3 forward = normalize(aForwardAlpha.xyz);
  vec3 right = normalize(cross(aUp, forward));
  vec3 up = cross(forward, right);
  vWorld = aPosScale.xyz + (right * p.x + up * p.y + forward * p.z) * aPosScale.w;
  vColor = aColor;
  vAlpha = aForwardAlpha.w;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`

// The face normal comes from screen-space derivatives, so it stays correct while
// the wings fold and always points at the viewer (both wing sides get lit).
const BIRD_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vColor;
in float vAlpha;
out vec4 outColor;

void main() {
  vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float sun = max(dot(normal, normalize(vec3(-0.4, 0.85, 0.35))), 0.0);
  float sky = normal.y * 0.5 + 0.5;
  vec3 color = vColor * (0.5 + 0.25 * sky + 0.45 * sun) + 0.12 * sun;
  outColor = vec4(min(color, 1.0) * vAlpha, vAlpha);
}`

const LINE_VERTEX = `#version 300 es
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
uniform mat4 uViewProj;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = uViewProj * vec4(aPosition, 1.0);
}`

const LINE_FRAGMENT = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vec4(vColor.rgb * vColor.a, vColor.a);
}`

function createProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) continue // Only happens when the context is lost
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader) // Freed together with the program
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const logs = (gl.getAttachedShaders(program) ?? []).map((s) =>
      gl.getShaderInfoLog(s),
    )
    throw new Error(
      `CursorFlock shader error: ${gl.getProgramInfoLog(program)} ${logs.join(' ')}`,
    )
  }
  return program
}

/** Column-major projection * view matrix. */
function viewProjection(cam: Camera) {
  const { right: r, up: u, forward: f, position: p } = cam
  const sx = (2 * cam.focal) / cam.width
  const sy = (2 * cam.focal) / cam.height
  const a = (FAR + NEAR) / (FAR - NEAR)
  const b = (-2 * FAR * NEAR) / (FAR - NEAR)
  const dot = (v: Vec3) => v[0] * p[0] + v[1] * p[1] + v[2] * p[2]
  // prettier-ignore
  return new Float32Array([
    sx * r[0], sy * u[0], a * f[0], f[0],
    sx * r[1], sy * u[1], a * f[1], f[1],
    sx * r[2], sy * u[2], a * f[2], f[2],
    -sx * dot(r), -sy * dot(u), -a * dot(f) + b, -dot(f),
  ])
}

export function createFlockRenderer(gl: WebGL2RenderingContext) {
  const birdProgram = createProgram(gl, BIRD_VERTEX, BIRD_FRAGMENT)
  const lineProgram = createProgram(gl, LINE_VERTEX, LINE_FRAGMENT)
  const birdMatrix = gl.getUniformLocation(birdProgram, 'uViewProj')
  const lineMatrix = gl.getUniformLocation(lineProgram, 'uViewProj')

  const mesh = buildBirdMesh()
  const meshBuffer = gl.createBuffer()
  const birdBuffer = gl.createBuffer()
  const lineBuffer = gl.createBuffer()

  /** Declares consecutive float attributes on the currently bound buffer. */
  const layout = (first: number, sizes: number[], divisor: number) => {
    const stride = sizes.reduce((sum, size) => sum + size, 0) * 4
    let offset = 0
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(first + i)
      gl.vertexAttribPointer(first + i, size, gl.FLOAT, false, stride, offset)
      gl.vertexAttribDivisor(first + i, divisor)
      offset += size * 4
    })
  }

  const birdVao = gl.createVertexArray()
  gl.bindVertexArray(birdVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer)
  gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
  layout(0, [4], 0)
  gl.bindBuffer(gl.ARRAY_BUFFER, birdBuffer)
  layout(1, [4, 4, 3, 3, 2], 1)

  const lineVao = gl.createVertexArray()
  gl.bindVertexArray(lineVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer)
  layout(0, [3, 4], 0)
  gl.bindVertexArray(null)

  return {
    /** `birds` must be ordered far to near so translucent birds blend correctly. */
    render(cam: Camera, birds: number[], lines: number[]) {
      const matrix = viewProjection(cam)
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) // Premultiplied alpha

      if (birds.length) {
        gl.useProgram(birdProgram)
        gl.uniformMatrix4fv(birdMatrix, false, matrix)
        gl.bindVertexArray(birdVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, birdBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(birds), gl.DYNAMIC_DRAW)
        gl.drawArraysInstanced(
          gl.TRIANGLES,
          0,
          mesh.length / 4,
          birds.length / BIRD_STRIDE,
        )
      }

      if (lines.length) {
        gl.useProgram(lineProgram)
        gl.uniformMatrix4fv(lineMatrix, false, matrix)
        gl.bindVertexArray(lineVao)
        gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.DYNAMIC_DRAW)
        gl.depthMask(false)
        gl.drawArrays(gl.LINES, 0, lines.length / LINE_STRIDE)
        gl.depthMask(true)
      }
      gl.bindVertexArray(null)
    },

    dispose() {
      gl.deleteProgram(birdProgram)
      gl.deleteProgram(lineProgram)
      gl.deleteBuffer(meshBuffer)
      gl.deleteBuffer(birdBuffer)
      gl.deleteBuffer(lineBuffer)
      gl.deleteVertexArray(birdVao)
      gl.deleteVertexArray(lineVao)
    },
  }
}
