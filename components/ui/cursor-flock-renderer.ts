/**
 * Minimal WebGL2 renderer for <CursorFlock />: instanced, flat-shaded birds and
 * planes plus thin lines, drawn through a perspective camera.
 */

import type { Vec3 } from './cursor-flock-math'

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
export const MODEL_STRIDE = 16
/** position(3) color(3) alpha(1) */
export const LINE_STRIDE = 7

const NEAR = 40
const FAR = 6000

// --- Meshes ----------------------------------------------------------------
// Model space: +z is forward, +y is up, wings extend along x. One unit is
// roughly half a wingspan. The 4th vertex component says what the part is:
const PART = {
  solid: 0, // Drawn in the instance color
  flapping: 1, // Bird wing, folded around the shoulder and the elbow
  hull: 2, // Neutral, slightly tinted by the instance color
  glass: 3, // Dark
}

const SHOULDER = 0.1
const ELBOW = 0.5

function buildBirdMesh() {
  const out: number[] = []
  const tri = (a: Vec3, b: Vec3, c: Vec3, part = PART.solid) => {
    for (const v of [a, b, c]) out.push(...v, part)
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
    tri(rootFront, elbowFront, elbowBack, PART.flapping)
    tri(rootFront, elbowBack, rootBack, PART.flapping)
    tri(elbowFront, tip, elbowBack, PART.flapping)
  }

  return new Float32Array(out)
}

function buildPlaneMesh() {
  const out: number[] = []
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, part: number) => {
    for (const v of [a, b, c, a, c, d]) out.push(...v, part)
  }

  /** Round body along z, from [z, radius, y] cross-sections. */
  const tube = (
    x: number,
    sections: Vec3[],
    sides: number,
    partOf: (section: number, height: number) => number,
  ) => {
    const point = ([z, radius, y]: Vec3, side: number): Vec3 => {
      const angle = ((side + 0.5) / sides) * Math.PI * 2
      return [x + Math.sin(angle) * radius, y + Math.cos(angle) * radius, z]
    }
    for (let i = 0; i + 1 < sections.length; i++) {
      for (let side = 0; side < sides; side++) {
        // The facet's own height: 1 on top, -1 at the bottom
        const height = Math.cos(((side + 1) / sides) * Math.PI * 2)
        quad(
          point(sections[i], side),
          point(sections[i], side + 1),
          point(sections[i + 1], side + 1),
          point(sections[i + 1], side),
          partOf(i, height),
        )
      }
    }
  }

  /** Tapered slab for wings and fins; corners run around the outline. */
  const slab = (corners: [Vec3, Vec3, Vec3, Vec3], root: Vec3, tip: Vec3) => {
    const shift = (v: Vec3, by: Vec3, sign: number): Vec3 => [
      v[0] + by[0] * sign,
      v[1] + by[1] * sign,
      v[2] + by[2] * sign,
    ]
    const thickness = [root, tip, tip, root]
    const top = corners.map((v, i) => shift(v, thickness[i], 1))
    const bottom = corners.map((v, i) => shift(v, thickness[i], -1))
    quad(top[0], top[1], top[2], top[3], PART.solid)
    quad(bottom[0], bottom[1], bottom[2], bottom[3], PART.solid)
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4
      quad(top[i], top[next], bottom[next], bottom[i], PART.solid)
    }
  }

  // Fuselage, nose to tail, with the windshield on the upper nose facets
  tube(
    0,
    [
      [1.02, 0.005, -0.03],
      [0.97, 0.05, -0.025],
      [0.88, 0.085, -0.01],
      [0.76, 0.11, 0],
      [-0.45, 0.11, 0],
      [-0.8, 0.065, 0.035],
      [-1.04, 0.015, 0.06],
    ],
    12,
    (section, height) =>
      section === 2 && height > 0.4 && height < 0.95 ? PART.glass : PART.hull,
  )

  // Vertical fin
  slab(
    [
      [0, 0.08, -0.6],
      [0, 0.42, -0.92],
      [0, 0.42, -1.06],
      [0, 0.06, -0.94],
    ],
    [0.014, 0, 0],
    [0.006, 0, 0],
  )

  for (const side of [1, -1]) {
    // Main wing: swept back, tips raised
    slab(
      [
        [side * 0.07, -0.05, 0.32],
        [side * 0.95, 0.06, -0.24],
        [side * 0.95, 0.06, -0.36],
        [side * 0.07, -0.05, -0.16],
      ],
      [0, 0.02, 0],
      [0, 0.006, 0],
    )
    // Winglet
    slab(
      [
        [side * 0.95, 0.06, -0.25],
        [side * 1, 0.17, -0.35],
        [side * 1, 0.17, -0.41],
        [side * 0.95, 0.06, -0.36],
      ],
      [0.006, 0, 0],
      [0.004, 0, 0],
    )
    // Horizontal stabilizer
    slab(
      [
        [side * 0.03, 0.05, -0.74],
        [side * 0.36, 0.08, -0.95],
        [side * 0.36, 0.08, -1.03],
        [side * 0.03, 0.05, -0.94],
      ],
      [0, 0.011, 0],
      [0, 0.005, 0],
    )
    // Engine, slung under the wing's leading edge
    tube(
      side * 0.34,
      [
        [0.3, 0.004, -0.09],
        [0.32, 0.055, -0.09],
        [0.2, 0.062, -0.09],
        [0.02, 0.036, -0.085],
        [-0.03, 0.004, -0.085],
      ],
      8,
      (section) => (section === 0 ? PART.glass : PART.hull),
    )
  }

  return new Float32Array(out)
}

// --- Shaders ---------------------------------------------------------------
const MODEL_VERTEX = `#version 300 es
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
  int part = int(aVertex.w + 0.5);
  if (part == ${PART.flapping}) {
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
  if (part == ${PART.hull}) vColor = mix(vec3(0.7, 0.72, 0.76), aColor, 0.12);
  if (part == ${PART.glass}) vColor = vec3(0.1, 0.12, 0.17);
  vAlpha = aForwardAlpha.w;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`

// The face normal comes from screen-space derivatives, so it stays correct while
// the wings fold and always points at the viewer (both wing sides get lit).
const MODEL_FRAGMENT = `#version 300 es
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
  const modelProgram = createProgram(gl, MODEL_VERTEX, MODEL_FRAGMENT)
  const lineProgram = createProgram(gl, LINE_VERTEX, LINE_FRAGMENT)
  const modelMatrix = gl.getUniformLocation(modelProgram, 'uViewProj')
  const lineMatrix = gl.getUniformLocation(lineProgram, 'uViewProj')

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

  const createModel = (mesh: Float32Array<ArrayBuffer>) => {
    const vao = gl.createVertexArray()
    const vertices = gl.createBuffer()
    const instances = gl.createBuffer()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
    layout(0, [4], 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, instances)
    layout(1, [4, 4, 3, 3, 2], 1)
    return { vao, vertices, instances, vertexCount: mesh.length / 4 }
  }
  type Model = ReturnType<typeof createModel>
  const birdModel = createModel(buildBirdMesh())
  const planeModel = createModel(buildPlaneMesh())

  const lineVao = gl.createVertexArray()
  gl.bindVertexArray(lineVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer)
  layout(0, [3, 4], 0)
  gl.bindVertexArray(null)

  const drawModels = (model: Model, data: number[]) => {
    gl.bindVertexArray(model.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, model.instances)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW)
    gl.drawArraysInstanced(
      gl.TRIANGLES,
      0,
      model.vertexCount,
      data.length / MODEL_STRIDE,
    )
  }

  return {
    /** Models must be ordered far to near so translucent ones blend correctly. */
    render(cam: Camera, birds: number[], planes: number[], lines: number[]) {
      const matrix = viewProjection(cam)
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) // Premultiplied alpha

      gl.useProgram(modelProgram)
      gl.uniformMatrix4fv(modelMatrix, false, matrix)
      if (planes.length) {
        // Depth first, so a half-faded plane doesn't show its own far side
        gl.colorMask(false, false, false, false)
        drawModels(planeModel, planes)
        gl.colorMask(true, true, true, true)
        gl.depthFunc(gl.LEQUAL)
        drawModels(planeModel, planes)
        gl.depthFunc(gl.LESS)
      }
      if (birds.length) drawModels(birdModel, birds)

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
      gl.deleteProgram(modelProgram)
      gl.deleteProgram(lineProgram)
      for (const model of [birdModel, planeModel]) {
        gl.deleteVertexArray(model.vao)
        gl.deleteBuffer(model.vertices)
        gl.deleteBuffer(model.instances)
      }
      gl.deleteBuffer(lineBuffer)
      gl.deleteVertexArray(lineVao)
    },
  }
}
