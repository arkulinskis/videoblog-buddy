/* vb-shots.js (New Dawn, 2026-12-25): 3D shots. For a few seconds the recorded screen becomes a real slab in space: it turns,
   lies on the table or glides past, then settles back exactly where it was. It is part of the picture (preview and export
   alike), drawn with a small WebGL2 renderer of its own (no library), and it only runs while a shot is on.
   scene.shots = [{s, e, k}] (seconds of the take). Blur boxes are painted into the screen first, so what is hidden stays hidden.
     VB.SHOTS                     [[key, name, what it does]...]
     VB.shotAt(shots, t)          -> {k, on: 0..1 (eased in and out), u: 0..1 through the shot} or null
     VB.drawShot(g, W, H, D, pose, radius, shadow, paint)  D = the flat rect; paint(ctx, w, h, scale) draws the flat screen */
(function () {
  'use strict';
  var VB = window.VB, clamp = VB.clamp, RAD = Math.PI / 180;
  VB.SHOTS = [['left', 'Turn left', 'The screen turns, its left side comes closer'], ['right', 'Turn right', 'The screen turns, its right side comes closer'],
    ['table', 'On the table', 'The screen lies down, seen from above'], ['orbit', 'Glide past', 'A slow swing from one side to the other'],
    ['push', 'Push in', 'Starts far and tilted, comes to you'], ['float', 'Float', 'A gentle drift, good under a voice-over']];
  VB.SHOT_LEN = 4;
  VB.canShoot = function () { return !!renderer(); };
  VB.shotAt = function (shots, t) {
    for (var i = 0; i < (shots || []).length; i++) {
      var q = shots[i];
      if (t >= q.s && t <= q.e) { var d = q.e - q.s, m = Math.min(1, d / 2.4); return { k: q.k, on: Math.min(VB.ease((t - q.s) / m), VB.ease((q.e - t) / m)), u: (t - q.s) / d, t: t - q.s }; }
    }
    return null;
  };
  /* angles in degrees, scale, shift in parts of the picture */
  function pose(q) {
    var u = q.u, w = u * 2 - 1, p;
    switch (q.k) {
      case 'right': p = { ry: -27 + 4 * w, rx: 7, rz: 1.5, s: 0.87, x: -0.01, y: 0 }; break;
      case 'table': p = { ry: 0, rx: 50, rz: -20 + 7 * u, s: 0.92, x: 0, y: 0.02 }; break;
      case 'orbit': p = { ry: -25 * w, rx: 8, rz: -1.5 * w, s: 0.89, x: 0, y: 0 }; break;
      case 'push': p = { ry: 20 - 15 * VB.ease(u * 1.15), rx: 15 - 10 * VB.ease(u * 1.15), rz: 0, s: 0.74 + 0.36 * VB.ease(u * 1.15), x: 0, y: 0 }; break;
      case 'float': p = { ry: 9 * Math.sin(q.t * 0.9), rx: 5 + 3 * Math.sin(q.t * 0.7 + 1), rz: 1.2 * Math.sin(q.t * 0.5), s: 0.95, x: 0, y: 0.008 * Math.sin(q.t * 1.3) }; break;
      default: p = { ry: 27 - 4 * w, rx: 7, rz: -1.5, s: 0.87, x: 0.01, y: 0 };
    }
    var k = q.on;
    return { ry: p.ry * k * RAD, rx: p.rx * k * RAD, rz: p.rz * k * RAD, s: 1 + (p.s - 1) * k, x: p.x * k, y: p.y * k };
  }
  VB.shotPose = pose;

  var R = null, dead = false;
  function renderer() {
    if (R && !R.gl.isContextLost()) return R;
    if (dead) return null;
    var c = document.createElement('canvas'); c.width = c.height = 4;
    var gl = c.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) { dead = true; return null; }
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); return s; }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec3 a;in vec3 n;in vec2 t;uniform mat3 r;uniform vec4 c;uniform vec3 v;out vec2 uv;out vec3 nn;out float face;' +
      'void main(){vec3 q=r*a;q.xy+=c.zw;float w=v.z-q.z;gl_Position=vec4(c.x*w+2.*q.x*v.z/v.x,c.y*w+2.*q.y*v.z/v.y,-q.z/v.z*.5*w,w);uv=t;nn=normalize(r*n);face=n.z;}'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;in vec2 uv;in vec3 nn;in float face;uniform sampler2D s;uniform float k;out vec4 o;' +
      'void main(){vec3 L=normalize(vec3(-.35,.75,.8));if(face>.5){vec3 c=texture(s,uv).rgb;float d=dot(normalize(nn),L);float l=mix(1.,.86+.17*d,k);o=vec4(c*l,1.);}' +
      'else{float d=max(dot(normalize(nn),L),0.);o=vec4(mix(vec3(.13,.14,.16),vec3(.86,.88,.92),d*d*.85+.12),1.);}}'));
    gl.linkProgram(p); gl.useProgram(p);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    [['a', 3, 0], ['n', 3, 12], ['t', 2, 24]].forEach(function (x) { var l = gl.getAttribLocation(p, x[0]); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, x[1], gl.FLOAT, false, 32, x[2]); });
    var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameteri(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.enable(gl.DEPTH_TEST);
    R = { gl: gl, c: c, u: { r: gl.getUniformLocation(p, 'r'), c: gl.getUniformLocation(p, 'c'), v: gl.getUniformLocation(p, 'v'), k: gl.getUniformLocation(p, 'k') }, plate: document.createElement('canvas'), key: '' };
    return R;
  }
  function outline(w, h, r) {
    var out = [], n = r > 0.5 ? 10 : 1; r = Math.max(0.01, Math.min(r, w / 2, h / 2));
    [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].forEach(function (q) {
      for (var i = 0; i <= n; i++) { var a = (q[2] + 90 * i / n) * RAD; out.push([q[0] * (w / 2 - r) + Math.cos(a) * r, q[1] * (h / 2 - r) + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
    });
    return out;
  }
  function slab(w, h, r, th) {
    var P = outline(w, h, r), v = [];
    function f(p) { v.push(p[0], p[1], 0, 0, 0, 1, p[0] / w + 0.5, 0.5 - p[1] / h); }
    for (var i = 0; i < P.length; i++) {
      var a = P[i], b = P[(i + 1) % P.length];
      f([0, 0]); f(a); f(b);
      [[a, 0], [a, 1], [b, 0], [b, 0], [a, 1], [b, 1]].forEach(function (q) { v.push(q[0][0], q[0][1], -th * q[1], q[0][2], q[0][3], 0, 0, 0); });
    }
    return new Float32Array(v);
  }
  VB.drawShot = function (g, W, H, D, q, radius, shadow, paint) {
    var r = renderer(); if (!r) return false;
    var gl = r.gl, p = pose(q), m = Math.min(W, H), over = q.k === 'push' ? 1.25 : 1;
    var pw = Math.max(2, Math.round(D.w * over)), ph = Math.max(2, Math.round(D.h * over));
    if (r.plate.width !== pw || r.plate.height !== ph) { r.plate.width = pw; r.plate.height = ph; }
    var pg = r.plate.getContext('2d'); pg.setTransform(over, 0, 0, over, -D.x * over, -D.y * over); paint(pg);
    if (r.c.width !== W || r.c.height !== H) { r.c.width = W; r.c.height = H; }
    var th = m * 0.016, key = [D.w, D.h, radius, th].join();
    if (r.key !== key) { r.key = key; r.n = 0; var data = slab(D.w, D.h, radius || 0, th); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); r.n = data.length / 8; }
    var cx = Math.cos(p.rx), sx = Math.sin(p.rx), cy = Math.cos(p.ry), sy = Math.sin(p.ry), cz = Math.cos(p.rz), sz = Math.sin(p.rz), S = p.s, F = 1.9 * Math.max(W, H);
    /* tilt back (x), then turn (y), after spinning flat (z): columns of X * Y * Z, times the scale */
    function rot(x, y, z) { var a = x * cz - y * sz, b = x * sz + y * cz, c = a * cy + z * sy, d = -a * sy + z * cy; return [c * S, (b * cx + d * sx) * S, (d * cx - b * sx) * S]; }
    var X = rot(1, 0, 0), Y = rot(0, 1, 0), Z = rot(0, 0, 1), ox = p.x * W, oy = -p.y * H, mx = D.x + D.w / 2, my = D.y + D.h / 2;
    if (shadow || q.on > 0) {
      g.save(); g.beginPath();
      outline(D.w, D.h, radius || 0).forEach(function (o, i) {
        var a = o[0] * X[0] + o[1] * Y[0] + ox, b = o[0] * X[1] + o[1] * Y[1] + oy, c = o[0] * X[2] + o[1] * Y[2], k = F / (F - c);
        if (i) g.lineTo(mx + a * k, my - b * k); else g.moveTo(mx + a * k, my - b * k);
      });
      g.closePath(); var sh = (shadow || 0) + m * 0.06 * q.on;
      g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = sh; g.shadowOffsetY = (shadow || 0) / 4 + m * 0.045 * q.on; g.fillStyle = '#000'; g.fill(); g.restore();
    }
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, r.plate); gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniformMatrix3fv(r.u.r, false, X.concat(Y, Z)); gl.uniform4f(r.u.c, 2 * mx / W - 1, 1 - 2 * my / H, ox, oy); gl.uniform3f(r.u.v, W, H, F); gl.uniform1f(r.u.k, q.on);
    gl.drawArrays(gl.TRIANGLES, 0, r.n);
    if (gl.isContextLost()) { R = null; return false; }
    g.drawImage(r.c, 0, 0, W, H);
    return { x: Math.sin(p.ry), y: Math.sin(p.rx), on: q.on };
  };
})();
