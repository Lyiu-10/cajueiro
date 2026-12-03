// A bolsa em 3D (WebGL2, sem biblioteca), feita da foto de estúdio.
// - Corpo e alça: uma malha com a espessura de img/bolsa3d-alt.png (domo no corpo, tubo na alça), frente e verso com a foto.
// - Onde a superfície fica de lado para a câmera, a foto esticaria em riscos; ali entra a própria rede de crochê da bolsa
//   (img/bolsa3d-rede.png), então de perfil ela continua coberta pelo crochê.
// - As franjas são tiras que sempre olham para a câmera, cada uma numa profundidade: de frente ficam idênticas à foto,
//   de lado se espalham em volta da bolsa em vez de virarem uma folha só.
// O ângulo vem do CSS: --ang em .giro, animado pelo scroll como o resto do site.
(() => {
  const giro = document.getElementById("giro");
  if (!giro) return;
  const cv = document.createElement("canvas");
  const gl = cv.getContext("webgl2", { antialias: true, premultipliedAlpha: true, alpha: true });
  const reserva = () => { giro.innerHTML = '<img src="img/bolsa3d-cor.png" alt=""><img src="img/bolsa3d-fio.png" alt="">'; };
  if (!gl) return reserva();
  giro.appendChild(cv);

  const carrega = async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url);
    return createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  };

  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [tipo, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name;
      u[n] = gl.getUniformLocation(p, n);
    }
    return { p, u };
  };

  // rotação em torno do eixo vertical; x para a direita, y para baixo (como na foto), z para a câmera
  const GIRA = `
    uniform float ang, bw, bh;
    vec3 gira(vec3 v) { return vec3(v.x * cos(ang) + v.z * sin(ang), v.y, -v.x * sin(ang) + v.z * cos(ang)); }
    vec4 tela(vec3 m) { vec3 r = gira(m); return vec4(r.x / (bw * .5), 1. - 2. * r.y / bh, -r.z / 400., 1.); }`;

  const corpo = prog(GIRA + `
    in vec2 p; in vec3 hn;            // hn = (espessura, dh/dx, dh/dy)
    uniform float lado, cx; uniform vec2 tam;
    out vec2 uv; out vec3 nM; out vec3 pM;
    void main() {
      pM = vec3(p.x - cx, p.y, lado * hn.x);
      nM = vec3(-hn.y, -hn.z, lado);
      uv = p / tam;
      gl_Position = tela(pM);
    }`, `
    in vec2 uv; in vec3 nM; in vec3 pM;
    uniform sampler2D cor, alt, rede;
    uniform vec2 tamRede; uniform float ang, passo;
    out vec4 o;
    void main() {
      vec3 n = normalize(nM);
      vec3 v = vec3(-sin(ang), 0., cos(ang));                     // direção da câmera, no espaço da bolsa
      float estica = abs(n.z) / max(abs(dot(n, v)), .04);          // quanto a foto estica nesse ponto, visto daqui
      float wf = smoothstep(.75, 1., estica);
      vec4 foto = texture(cor, uv);
      float wx = n.x * n.x, wy = n.y * n.y;
      vec3 crochet = (texture(rede, pM.zy / tamRede).rgb * wx + texture(rede, pM.xz / tamRede).rgb * wy) / max(wx + wy, 1e-4);
      vec3 c = mix(crochet, foto.rgb, wf);
      float a = mix(1., foto.a, wf);                               // de lado, quem recorta é o volume: nada vaza na costura
      vec3 nv = vec3(n.x * cos(ang) + n.z * sin(ang), n.y, -n.x * sin(ang) + n.z * cos(ang));
      if (nv.z < 0.) nv = -nv;                                     // luz dos dois lados: na renda plana, frente e verso ficam iguais
      vec3 L = normalize(vec3(-.35, -.4, 1.));
      c *= min(mix(.6, 1., max(dot(nv, L), 0.) / L.z), 1.06);
      if (passo < .5) { if (a < .98) discard; o = vec4(c, 1.); }
      else { if (a >= .98 || a < .02) discard; o = vec4(c * a, a); }
    }`);

  const fios = prog(GIRA + `
    in vec2 p; in vec3 c; in vec3 te;  // canto da tira (px da foto), (x do centro, profundidade, 1 = fita), (u, v da textura, 1 = emenda)
    uniform float cx; uniform vec2 tam;
    out vec2 uv; out float prof, emenda, fita;
    void main() {
      // cordão: tira que sempre olha para a câmera; fita (o laço verde): plano que gira com a bolsa e afina de perfil
      vec3 r = gira(vec3(c.x - cx + c.z * (p.x - c.x), p.y, c.y));
      prof = r.z;
      uv = te.xy / tam; emenda = te.z; fita = c.z;
      gl_Position = vec4((r.x + (1. - c.z) * (p.x - c.x)) / (bw * .5), 1. - 2. * p.y / bh, -r.z / 400., 1.);
    }`, `
    in vec2 uv; in float prof, emenda, fita;
    uniform sampler2D fio; uniform float ang;
    out vec4 o;
    void main() {
      vec4 t = texture(fio, uv);
      t.a *= mix(1., smoothstep(.25, .7, abs(sin(ang))), emenda);   // a emenda até o corpo só aparece de lado
      t.a *= mix(1., smoothstep(.55, .9, abs(cos(ang))), fita);     // a ponta do laço some quando a bolsa vira (de lado parecia plástico)
      if (t.a < .02) discard;
      vec3 c = t.rgb * mix(.78, 1., clamp((prof + 90.) / 180., 0., 1.));
      o = vec4(c * t.a, t.a);
    }`);

  const textura = (img, rep) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const w = rep ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    return t;
  };

  const buffer = (prg, nome, dados, n) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, dados, gl.STATIC_DRAW);
    const l = gl.getAttribLocation(prg.p, nome);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0);
  };

  Promise.all([fetch("img/bolsa3d.json").then(r => r.json()),
    ...["cor", "fio", "alt", "rede"].map(n => carrega(`img/bolsa3d-${n}.png`))]).then(([M, iCor, iFio, iAlt, iRede]) => {
    const { w: W, h: H, cx: CX, hmax: HMAX } = M;
    const BW = 2 * Math.ceil(Math.hypot(Math.max(CX, W - CX), HMAX) + 8);
    giro.style.aspectRatio = `${BW} / ${H}`;

    // espessura por pixel, lida da imagem
    const c2 = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
    c2.drawImage(iAlt, 0, 0);
    const px = c2.getImageData(0, 0, W, H).data;
    const alt = (x, y) => px[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4] / 255 * HMAX;

    // malha do corpo: grade de PASSO px
    const PASSO = 3, nx = Math.ceil(W / PASSO) + 1, ny = Math.ceil(H / PASSO) + 1;
    const pos = new Float32Array(nx * ny * 2), hn = new Float32Array(nx * ny * 3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = Math.min(i * PASSO, W - 1), y = Math.min(j * PASSO, H - 1), k = j * nx + i;
      pos[k * 2] = x + .5; pos[k * 2 + 1] = y + .5;
      hn[k * 3] = alt(x, y);
      hn[k * 3 + 1] = (alt(x + 2, y) - alt(x - 2, y)) / 4;
      hn[k * 3 + 2] = (alt(x, y + 2) - alt(x, y - 2)) / 4;
    }
    // o anel de vértices logo fora do corpo herda a inclinação do vizinho de dentro: senão, de lado, ele usaria o recorte vazado da foto
    const borda = [];
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      if (hn[k * 3] > 0) continue;
      let melhor = -1, g = 0;
      for (const v of [k - 1, k + 1, k - nx, k + nx]) {
        const gv = Math.hypot(hn[v * 3 + 1], hn[v * 3 + 2]);
        if (hn[v * 3] > 0 && gv > g) { g = gv; melhor = v; }
      }
      if (melhor >= 0) borda.push([k, melhor]);
    }
    for (const [k, v] of borda) { hn[k * 3 + 1] = hn[v * 3 + 1]; hn[k * 3 + 2] = hn[v * 3 + 2]; }
    const idx = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);     // a renda fora do corpo fica no plano do meio: a malha cobre a foto toda
    }

    const vaoCorpo = gl.createVertexArray();
    gl.bindVertexArray(vaoCorpo);
    buffer(corpo, "p", pos, 2);
    buffer(corpo, "hn", hn, 3);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    const nIdx = idx.length;

    // franjas: um quadrilátero por tira
    // e, em cima de cada uma, uma emenda que repete a primeira linha dos cordões até o corpo
    const fp = [], fc = [], ft = [];
    const quad = (x0, x1, ya, yb, m, z, f, ta, tb, e) => {
      for (const [x, y, v] of [[x0, ya, ta], [x0, yb, tb], [x1, ya, ta], [x1, ya, ta], [x0, yb, tb], [x1, yb, tb]]) { fp.push(x, y); fc.push(m, z, f); ft.push(x, v, e); }
    };
    for (const [x0, x1, y0, y1, z, preso, fita] of M.tiras) {
      const m = (x0 + x1) / 2;
      const y5 = Math.min(y0 + 5, y1);               // as primeiras linhas são ralas: de lado, a emenda cobre até onde o cordão já é cheio
      quad(x0, x1, y0, y1, m, z, fita, y0, y1, 0);
      if (preso < y5 && !fita) quad(x0, x1, preso, y5, m, z, 0, y5, y5, 1);
    }
    const vaoFio = gl.createVertexArray();
    gl.bindVertexArray(vaoFio);
    buffer(fios, "p", new Float32Array(fp), 2);
    buffer(fios, "c", new Float32Array(fc), 3);
    buffer(fios, "te", new Float32Array(ft), 3);
    const nFio = fp.length / 2;
    gl.bindVertexArray(null);

    const tCor = textura(iCor), tFio = textura(iFio), tAlt = textura(iAlt), tRede = textura(iRede, true);

    let angAtual = NaN;
    const desenha = ang => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(giro.clientWidth * dpr), h = Math.round(giro.clientHeight * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);

      gl.useProgram(corpo.p);
      const u = corpo.u;
      gl.uniform1f(u.ang, ang); gl.uniform1f(u.bw, BW); gl.uniform1f(u.bh, H);
      gl.uniform1f(u.cx, CX); gl.uniform2f(u.tam, W, H); gl.uniform2f(u.tamRede, iRede.width, iRede.height);
      [[tCor, "cor"], [tAlt, "alt"], [tRede, "rede"]].forEach(([t, n], i) => {
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[n], i);
      });
      gl.bindVertexArray(vaoCorpo);
      // 1) o que é opaco, com profundidade; 2) as bordas macias por cima, misturando
      gl.disable(gl.BLEND); gl.depthMask(true);
      gl.uniform1f(u.passo, 0);
      for (const l of [1, -1]) { gl.uniform1f(u.lado, l); gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_INT, 0); }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniform1f(u.passo, 1);
      for (const l of [1, -1]) { gl.uniform1f(u.lado, l); gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_INT, 0); }

      gl.useProgram(fios.p);
      const f = fios.u;
      gl.uniform1f(f.ang, ang); gl.uniform1f(f.bw, BW); gl.uniform1f(f.bh, H);
      gl.uniform1f(f.cx, CX); gl.uniform2f(f.tam, W, H);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tFio); gl.uniform1i(f.fio, 0);
      gl.bindVertexArray(vaoFio);
      gl.drawArrays(gl.TRIANGLES, 0, nFio);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    };

    const leAngulo = () => parseFloat(getComputedStyle(giro).getPropertyValue("--ang")) || 0;
    let ativo = false, tamanho = "";
    const quadro = () => {
      if (!ativo) return;
      const a = leAngulo() * Math.PI / 180, t = giro.clientWidth + "x" + giro.clientHeight;
      if (Math.abs(a - angAtual) > 1e-4 || t !== tamanho) { angAtual = a; tamanho = t; desenha(a); }
      requestAnimationFrame(quadro);
    };
    new IntersectionObserver(([e]) => {
      const era = ativo; ativo = e.isIntersecting;
      if (ativo && !era) requestAnimationFrame(quadro);
    }, { rootMargin: "200px" }).observe(giro);
    desenha(angAtual = leAngulo() * Math.PI / 180);
    giro.classList.add("pronta");
  }).catch(e => { console.error("bolsa 3D:", e); reserva(); });
})();
