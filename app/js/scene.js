// Everything that stands up off the map: bike and scooter towers, ride arcs, moving riders and venue beams.
// One WebGL layer inside MapLibre, sharing its depth buffer so hills and buildings hide what is behind them.
const LON = -122.44, LAT = 37.77, RAD = Math.PI / 180;
export const TALL = 1.5;                                                    // hills are drawn 1.5 times their real height
const merc = (lon, lat) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2];
const O = merc(LON, LAT), U = 1 / (40075016.686 * Math.cos(LAT * RAD));      // one metre in mercator units
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);

export function groundFrom({w, s, e, n, nx, ny, z}) {
  return ([lon, lat]) => {
    const x = Math.max(0, Math.min(nx - 1.001, (lon - w) / (e - w) * (nx - 1))), y = Math.max(0, Math.min(ny - 1.001, (lat - s) / (n - s) * (ny - 1)));
    const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * nx + i;
    return ((z[k] * (1 - a) + z[k + 1] * a) * (1 - b) + (z[k + nx] * (1 - a) + z[k + nx + 1] * a) * b) * TALL;
  };
}
// Terrain tiles include the sea floor. Raise it to sea level so the bay is flat.
export function seaLevel(maplibre) {
  maplibre.addProtocol('dem', async ({url}, ctl) => {
    const r = await fetch(url.replace('dem://', 'https://'), {signal: ctl.signal}); if (!r.ok) throw new Error(r.status);
    const img = await createImageBitmap(await r.blob(), {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}), c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) if (p[i] < 128) { p[i] = 128; p[i + 1] = p[i + 2] = 0; }
    g.putImageData(d, 0, 0);
    return {data: await (await new Promise(f => c.toBlob(f))).arrayBuffer()};
  });
}

const COLUMN = [`#version 300 es
layout(location=0) in vec3 v; layout(location=1) in vec3 base; layout(location=2) in vec2 size; layout(location=3) in vec3 c;
uniform mat4 M; uniform vec2 k; out vec3 col; out float up; out vec2 side;
void main(){ up = v.z; col = c; side = v.xy;
  gl_Position = M * vec4(base.xy + v.xy * size.y * k.x, base.z + (v.z > 0. ? size.x * k.y : -40.), 1.); }`, `#version 300 es
precision highp float; in vec3 col; in float up; in vec2 side; uniform float cap; out vec4 o;
void main(){ float l = cap > 0. ? 1.15 : (.62 + .38 * dot(normalize(side + 1e-5), vec2(-.8, .6))) * mix(.3, 1., clamp(up, 0., 1.)); o = vec4(min(col * l + cap * .08, 1.), 1.); }`];
const GLOW = [`#version 300 es
layout(location=1) in vec3 base; layout(location=2) in vec2 size; layout(location=3) in vec3 c;
uniform mat4 M; uniform vec2 k; uniform float px; out vec3 col;
void main(){ col = c; gl_Position = M * vec4(base.xy, base.z + size.x * k.y, 1.); gl_PointSize = clamp(px * k.x * size.y / gl_Position.w, 6., 120.); }`, `#version 300 es
precision highp float; in vec3 col; out vec4 o; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = pow(max(0., 1. - d), 2.) * .42; o = vec4(col * a, a * .15); }`];
const PATH = `
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 c; layout(location=3) in vec3 s;
uniform mat4 M; uniform vec2 view; uniform float T;
// a: from + start minute, b: to + minutes, c: color + strength, s: width, arc height, kind (0 rider, 1 arc, 2 beam)
vec4 at(float u){ vec2 d = b.xy - a.xy; float h = 4. * u * (1. - u);
  return M * vec4(mix(a.xy, b.xy, u) + vec2(-d.y, d.x) * .05 * h, mix(a.z, b.z, u) + s.y * h + 6., 1.); }`;
const RIBBON = [`#version 300 es${PATH}
out vec4 col; out float across; out float along; flat out float kind;
void main(){ float f = float(gl_VertexID >> 1) / 24., e = float(gl_VertexID & 1) * 2. - 1., u = f; kind = s.z;
  if (s.z < .5) { float h = (T - a.w) / b.w; if (h < 0. || h > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; } u = mix(max(0., h - .22), h, f); }
  vec4 p = at(u), q = at(u + .004); vec2 d = (q.xy / q.w - p.xy / p.w) * view; d = length(d) > 1e-6 ? normalize(d) : vec2(1., 0.);
  col = c; across = e; along = f; p.xy += vec2(-d.y, d.x) * e * s.x / view * p.w; gl_Position = p; }`, `#version 300 es
precision highp float; in vec4 col; in float across; in float along; flat in float kind; uniform float beat; out vec4 o;
void main(){ float a = col.a * (1. - across * across * .8);
  if (kind < .5) a *= along * along; else if (kind < 1.5) a *= .5 + .5 * smoothstep(.8, 1., 1. - abs(fract(along - beat) - .5) * 2. + .3); else a *= pow(1. - along, 1.4) * (.8 + .2 * sin(beat * 6.283));
  o = vec4(col.rgb * a, a * (kind < 1.5 ? .9 : .5)); }`];
const HEAD = [`#version 300 es${PATH}
uniform float px; out vec4 col;
void main(){ float h = (T - a.w) / b.w; if (h < 0. || h > 1. || s.z > .5) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; return; }
  col = c; gl_Position = at(h); gl_PointSize = px * (1.6 + s.x * 2.6); }`, `#version 300 es
precision highp float; in vec4 col; out vec4 o; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = (smoothstep(.45, .3, d) + pow(max(0., 1. - d), 2.) * .5) * col.a; o = vec4(mix(col.rgb, vec3(1.), .2) * a, a); }`];

const mul = (a, b) => { const o = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[k * 4 + j] * b[i * 4 + k]; return o; };
const SIDES = 10, STRIP = 50;
export function makeScene(map, ground) {
  const spot = (p, lift = 0) => { const m = merc(p[0], p[1]); return [(m[0] - O[0]) / U, (m[1] - O[1]) / U, ground(p) + lift]; };
  let gl, prog, vao, buf, M = null, cols = [], colData = new Float32Array(0), arcs = 0, rides = null, dirty = {}, grown = new Map(), moving = false, drawn = 0;
  const scale = () => { const z = map.getZoom(); return [2 ** ((14 - z) * .8), 2 ** ((14 - z) * .8)]; };
  const make = ([v, f], names) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); }
    gl.linkProgram(p); return {p, u: Object.fromEntries(names.map(n => [n, gl.getUniformLocation(p, n)]))};
  };
  const pack = rows => { const d = new Float32Array(rows.length * 15); rows.forEach((r, i) => d.set(r, i * 15)); return d; };
  const strip = (a, b, t0, dur, c, o, w, h, kind) => [...a, t0, ...b, dur, ...rgb(c), o, w, h, kind];
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function attach(b, sizes, stride, skip = 0, first = 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, b); let o = skip * stride * 4;
    sizes.forEach((n, i) => { gl.enableVertexAttribArray(first + i); gl.vertexAttribPointer(first + i, n, gl.FLOAT, false, stride * 4, o); gl.vertexAttribDivisor(first + i, 1); o += n * 4; });
  }
  const layer = {
    id: 'scene', type: 'custom', renderingMode: '3d',
    onAdd(_, g) {
      gl = g;
      prog = {col: make(COLUMN, ['M', 'k', 'cap']), glow: make(GLOW, ['M', 'k', 'px']), rib: make(RIBBON, ['M', 'view', 'T', 'beat']), head: make(HEAD, ['M', 'view', 'T', 'px'])};
      vao = gl.createVertexArray(); buf = {shape: gl.createBuffer(), col: gl.createBuffer(), arc: gl.createBuffer(), ride: gl.createBuffer()};
      const v = [], p = i => [Math.cos(i / SIDES * 2 * Math.PI), Math.sin(i / SIDES * 2 * Math.PI)];
      for (let i = 0; i < SIDES; i++) { const a = p(i), b = p(i + 1); v.push(...a, 0, ...b, 0, ...a, 1, ...b, 0, ...b, 1, ...a, 1); }
      for (let i = 0; i < SIDES; i++) v.push(0, 0, 1, ...p(i), 1, ...p(i + 1), 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.shape); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      dirty = {col: true, arc: dirty.arc, ride: dirty.ride};
    },
    render(_, m) {
      const k = scale(), cv = gl.canvas, dpr = devicePixelRatio || 1, up = -map.transform.elevation * U;
      M = mul(m, [U, 0, 0, 0, 0, U, 0, 0, 0, 0, U, 0, O[0], O[1], up, 1]);
      const M32 = new Float32Array(M);
      const t = performance.now(), ease = 1 - Math.exp(-Math.min(400, t - drawn) / 110); drawn = t; moving = false;
      cols.forEach((c, i) => { const now = grown.get(c.key) ?? 0, d = c.h - now; if (Math.abs(d) > .4) { const h = calm ? c.h : now + d * ease; grown.set(c.key, h); colData[i * 8 + 3] = h; moving = dirty.col = true; } });
      gl.bindVertexArray(vao); gl.disable(gl.CULL_FACE);
      if (dirty.col) { gl.bindBuffer(gl.ARRAY_BUFFER, buf.col); gl.bufferData(gl.ARRAY_BUFFER, colData, gl.DYNAMIC_DRAW); dirty.col = false; }
      for (const n of ['arc', 'ride']) if (dirty[n]) { gl.bindBuffer(gl.ARRAY_BUFFER, buf[n]); gl.bufferData(gl.ARRAY_BUFFER, dirty[n], gl.STATIC_DRAW); dirty[n] = null; }
      if (cols.length) {
        gl.disable(gl.BLEND); gl.useProgram(prog.col.p); gl.uniformMatrix4fv(prog.col.u.M, false, M32); gl.uniform2f(prog.col.u.k, ...k);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.shape); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 0);
        attach(buf.col, [3, 2, 3], 8, 0, 1);
        gl.uniform1f(prog.col.u.cap, 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, SIDES * 6, cols.length);
        gl.uniform1f(prog.col.u.cap, 1); gl.drawArraysInstanced(gl.TRIANGLES, SIDES * 6, SIDES * 3, cols.length);
      }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      if (cols.length) {
        gl.disableVertexAttribArray(0); gl.useProgram(prog.glow.p); gl.uniformMatrix4fv(prog.glow.u.M, false, M32); gl.uniform2f(prog.glow.u.k, ...k);
        gl.uniform1f(prog.glow.u.px, Math.hypot(M[1], M[5], M[9]) * cv.height * 3.4);
        gl.drawArraysInstanced(gl.POINTS, 0, 1, cols.length);
      }
      const beat = calm ? 0 : performance.now() / 2400 % 1;
      const draw = (b, from, n) => {
        for (const q of [prog.rib, prog.head]) {
          gl.useProgram(q.p); gl.uniformMatrix4fv(q.u.M, false, M32); gl.uniform2f(q.u.view, cv.width, cv.height); gl.uniform1f(q.u.T, scene.time);
          if (q === prog.rib) gl.uniform1f(q.u.beat, beat); else gl.uniform1f(q.u.px, dpr * Math.max(1.15, Math.min(2, 2 ** ((map.getZoom() - 13) * .4))));
          attach(b, [4, 4, 4, 3], 15, from);
          if (q === prog.rib) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, STRIP, n); else gl.drawArraysInstanced(gl.POINTS, 0, 1, n);
        }
      };
      if (arcs) draw(buf.arc, 0, arcs);
      if (rides) {
        const edge = t => { let lo = 0, hi = rides.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rides[m] < t) lo = m + 1; else hi = m; } return lo; };
        const lo = edge(scene.time - 120), hi = edge(scene.time + .001);
        if (hi > lo) draw(buf.ride, lo, hi - lo);
      }
      gl.depthMask(true); gl.bindVertexArray(null);
      if (moving || (arcs && !calm)) map.triggerRepaint();
    }
  };
  const scene = {
    layer, time: 0,
    // [{key, pos, h (m), r (m), c}]
    columns(list) {
      cols = list; colData = new Float32Array(list.length * 8);
      const keep = new Map();
      list.forEach((c, i) => { c.at = spot(c.pos); const h = grown.get(c.key) ?? 0; keep.set(c.key, h); colData.set([...c.at, h, c.r, ...rgb(c.c)], i * 8); });
      grown = keep; dirty.col = true; map.triggerRepaint();
    },
    // [{a, b, c, w}] or [{at, c, w, tall}] for a beam of light
    arcs(list) {
      arcs = list.length;
      dirty.arc = pack(list.map(x => { if (x.at) { const p = spot(x.at); return strip(p, [p[0], p[1], p[2] + x.tall], 0, 1, x.c, .95, x.w, 0, 2); }
        const a = spot(x.a), b = spot(x.b); return strip(a, b, 0, 1, x.c, .95, x.w, 30 + far(a, b) * .24, 1); }));
      map.triggerRepaint();
    },
    // rows sorted by start: {t, d, a, b, c, o, w}
    rides(rows) {
      rides = rows ? Float32Array.from(rows, r => r.t) : null;
      if (rows) dirty.ride = pack(rows.map(r => { const a = spot(r.a), b = spot(r.b); return strip(a, b, r.t, r.d, r.c, r.o, r.w, 25 + far(a, b) * .2, 0); }));
      map.triggerRepaint();
    },
    // the tower under a screen point, nearest to the camera
    pick({x, y}) {
      if (!M) return null;
      const W = map.getCanvas().clientWidth, H = map.getCanvas().clientHeight, k = scale(); let best = null, bw = Infinity;
      const px = (a, z) => { const w = M[3] * a[0] + M[7] * a[1] + M[11] * z + M[15]; return w <= 0 ? null : [((M[0] * a[0] + M[4] * a[1] + M[8] * z + M[12]) / w + 1) / 2 * W, (1 - (M[1] * a[0] + M[5] * a[1] + M[9] * z + M[13]) / w) / 2 * H, w]; };
      const f = Math.hypot(M[0], M[4], M[8]) * W / 2;
      for (const c of cols) {
        if (c.dumb) continue;
        const p = px(c.at, c.at[2]), q = px(c.at, c.at[2] + c.h * k[1]); if (!p || !q) continue;
        const dx = q[0] - p[0], dy = q[1] - p[1], u = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(x - p[0] - u * dx, y - p[1] - u * dy) <= Math.max(7, c.r * k[0] * f / p[2] + 3) && p[2] < bw) { best = c; bw = p[2]; }
      }
      return best;
    }
  };
  return scene;
}
