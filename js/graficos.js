/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * GRÁFICOS — escala de cor "plasma" (matplotlib), mapas de campo em canvas (com contornos, setas e contornos de regiões),
 * gráficos de linha em SVG com dica ao passar o mouse, gráfico polar e FFT.
 */
'use strict';

const Graficos = (function () {
    const PLASMA = ['0d0887', '220690', '310597', '3f049c', '4c02a1', '5901a5', '6600a7', '7201a8', '7e03a8', '8a09a5', '9511a1', 'a01a9c', 'aa2395', 'b32c8e',
        'bc3587', 'c43e7f', 'cc4778', 'd35171', 'da5a6a', 'e06363', 'e66c5c', 'eb7655', 'f0804e', 'f58b47', 'f89540', 'fba139', 'fdac33', 'feb82c', 'fdc527',
        'fcd225', 'f8df25', 'f4ed27', 'f0f921'].map(h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]);
    // divergente (azul – cinza – laranja) para grandezas com sinal (Re, componentes, onda instantânea)
    const DIVERG = [[37, 99, 190], [120, 150, 205], [215, 218, 224], [235, 160, 110], [200, 80, 30]];
    // paleta categórica de referência (validada: ordem fixa)
    const CORES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#8a5cd0', '#6b7280'];

    function interp(tab, t) {
        if (!(t >= 0)) t = 0; if (t > 1) t = 1;
        const x = t * (tab.length - 1), i = Math.min(tab.length - 2, Math.floor(x)), f = x - i, a = tab[i], b = tab[i + 1];
        return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
    }
    function cor(t, divergente) { return interp(divergente ? DIVERG : PLASMA, t); }
    function corCss(t, d) { const c = cor(t, d); return 'rgb(' + c.map(Math.round).join(',') + ')'; }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

    /* ---------- número com unidade (prefixos SI) ---------- */
    function fmt(v, un, dig) {
        if (v == null || !isFinite(v)) return v === Infinity ? '∞' : '—';
        dig = dig || 4;
        if (v === 0) return '0' + (un ? ' ' + un : '');
        const p = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
        if (!un) { const a = Math.abs(v); if (a >= 1e-3 && a < 1e6) return Number(v.toPrecision(dig)).toLocaleString('pt-BR'); return v.toExponential(dig - 1).replace('.', ','); }
        const a = Math.abs(v); let esc2 = p.find(q => a >= q[0] * 0.9999) || p[p.length - 1];
        return Number((v / esc2[0]).toPrecision(dig)).toLocaleString('pt-BR') + ' ' + esc2[1] + un;
    }

    /* ---------- FFT (raiz 2) ---------- */
    function fft(re, im) {
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
        for (let len = 2; len <= n; len <<= 1) {
            const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
            for (let i = 0; i < n; i += len) {
                let cr = 1, ci = 0;
                for (let k = 0; k < len / 2; k++) {
                    const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
                    re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
                    const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
                }
            }
        }
    }
    /** Espectro de amplitude de um sinal amostrado com passo dt: {f[], a[]} até fmax. */
    function espectro(s, dt, fmax) {
        let n = 1; while (n < s.length * 2) n <<= 1;
        const re = new Float64Array(n), im = new Float64Array(n); for (let i = 0; i < s.length; i++) re[i] = s[i];
        fft(re, im);
        const f = [], a = [], df = 1 / (n * dt);
        for (let k = 1; k < n / 2; k++) { const fk = k * df; if (fmax && fk > fmax) break; f.push(fk); a.push(2 * Math.hypot(re[k], im[k]) * dt); }
        return { f, a };
    }

    /* ---------- gráfico de linhas (SVG) ---------- */
    let idGraf = 0;
    function eixoTicks(a, b, log, n) {
        if (log) {
            const t = [], e0 = Math.floor(Math.log10(a)), e1 = Math.ceil(Math.log10(b));
            const passo = Math.max(1, Math.ceil((e1 - e0) / (n || 6)));
            for (let e = e0; e <= e1; e += passo) { const v = Math.pow(10, e); if (v >= a * 0.999 && v <= b * 1.001) t.push(v); }
            if (t.length < 3) {   // menos de duas décadas: acrescenta 2× e 5×
                const u = [];
                for (let e = e0 - 1; e <= e1; e++) for (const m of [1, 2, 5]) { const v = m * Math.pow(10, e); if (v >= a * 0.999 && v <= b * 1.001) u.push(v); }
                if (u.length >= 2) return u;
                return [a, b];
            }
            return t;
        }
        const span = b - a || 1, raw = span / (n || 5), m = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / m;
        const st = (r > 5 ? 10 : r > 2 ? 5 : r > 1 ? 2 : 1) * m, t = [];
        for (let v = Math.ceil(a / st) * st; v <= b + st * 1e-9; v += st) t.push(Math.abs(v) < st * 1e-9 ? 0 : v);
        return t;
    }
    /**
     * opc: { series:[{nome, x[], y[], cor?, tracejado?, pontos?}], titulo, xlabel, ylabel, xlog, ylog, xun, yun, w, h, ymin, ymax }
     */
    function linhas(opc) {
        const W = opc.w || 640, H = opc.h || 300, ml = 64, mr = 16, mt = opc.titulo ? 28 : 12, mb = 42, id = 'g' + (++idGraf);
        const S = (opc.series || []).filter(s => s.x && s.x.length);
        let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
        for (const s of S) for (let i = 0; i < s.x.length; i++) {
            const x = s.x[i], y = s.y[i]; if (!isFinite(x) || !isFinite(y)) continue; if (opc.xlog && x <= 0) continue; if (opc.ylog && y <= 0) continue;
            xa = Math.min(xa, x); xb = Math.max(xb, x); ya = Math.min(ya, y); yb = Math.max(yb, y);
        }
        if (!isFinite(xa)) return '<div class="vazio">Sem dados para o gráfico.</div>';
        if (opc.ymin != null) ya = opc.ymin; if (opc.ymax != null) yb = opc.ymax;
        if (xa === xb) { xa -= 1; xb += 1; }
        if (ya === yb) { const d = Math.abs(ya) * 0.1 || 1; ya -= d; yb += d; }
        if (!opc.ylog) { const pad = (yb - ya) * 0.06; if (opc.ymin == null) ya -= pad; if (opc.ymax == null) yb += pad; }
        const X = v => ml + (opc.xlog ? (Math.log10(v) - Math.log10(xa)) / (Math.log10(xb) - Math.log10(xa)) : (v - xa) / (xb - xa)) * (W - ml - mr);
        const Y = v => mt + (1 - (opc.ylog ? (Math.log10(v) - Math.log10(ya)) / (Math.log10(yb) - Math.log10(ya)) : (v - ya) / (yb - ya))) * (H - mt - mb);
        let o = '<svg class="grafico" id="' + id + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opc.titulo || 'gráfico') + '">';
        if (opc.titulo) o += '<text x="' + ml + '" y="17" class="g-titulo">' + esc(opc.titulo) + '</text>';
        for (const t of eixoTicks(ya, yb, opc.ylog, 5)) { const y = Y(t); o += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y + '" y2="' + y + '" class="g-grade"/><text x="' + (ml - 6) + '" y="' + (y + 4) + '" class="g-tick" text-anchor="end">' + esc(fmt(t, opc.yun, 3)) + '</text>'; }
        for (const t of eixoTicks(xa, xb, opc.xlog, 6)) { const x = X(t); o += '<line y1="' + mt + '" y2="' + (H - mb) + '" x1="' + x + '" x2="' + x + '" class="g-grade"/><text x="' + x + '" y="' + (H - mb + 16) + '" class="g-tick" text-anchor="middle">' + esc(fmt(t, opc.xun, 3)) + '</text>'; }
        o += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + (H - mb) + '" y2="' + (H - mb) + '" class="g-eixo"/>';
        if (opc.xlabel) o += '<text x="' + ((ml + W - mr) / 2) + '" y="' + (H - 6) + '" class="g-rot" text-anchor="middle">' + esc(opc.xlabel) + '</text>';
        if (opc.ylabel) o += '<text transform="translate(13 ' + ((mt + H - mb) / 2) + ') rotate(-90)" class="g-rot" text-anchor="middle">' + esc(opc.ylabel) + '</text>';
        o += '<clipPath id="' + id + 'c"><rect x="' + ml + '" y="' + mt + '" width="' + (W - ml - mr) + '" height="' + (H - mt - mb) + '"/></clipPath><g clip-path="url(#' + id + 'c)">';
        S.forEach((s, k) => {
            const c = s.cor || CORES[k % CORES.length]; let d = '', pen = false;
            for (let i = 0; i < s.x.length; i++) {
                const x = s.x[i], y = s.y[i];
                if (!isFinite(x) || !isFinite(y) || (opc.xlog && x <= 0) || (opc.ylog && y <= 0)) { pen = false; continue; }
                d += (pen ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1); pen = true;
            }
            o += '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2" stroke-linejoin="round"' + (s.tracejado ? ' stroke-dasharray="6 4"' : '') + '/>';
            if (s.pontos || s.x.length <= 25) for (let i = 0; i < s.x.length; i++) if (isFinite(s.y[i]) && !(opc.ylog && s.y[i] <= 0)) o += '<circle cx="' + X(s.x[i]).toFixed(1) + '" cy="' + Y(s.y[i]).toFixed(1) + '" r="4" fill="' + c + '" stroke="#fff" stroke-width="2"/>';
        });
        o += '</g><line class="g-mira" y1="' + mt + '" y2="' + (H - mb) + '" x1="-10" x2="-10"/><rect class="g-alvo" x="' + ml + '" y="' + mt + '" width="' + (W - ml - mr) + '" height="' + (H - mt - mb) + '" fill="transparent"/></svg>';
        let leg = '';
        if (S.length >= 2) leg = '<div class="g-legenda">' + S.map((s, k) => '<span><i style="background:' + (s.cor || CORES[k % CORES.length]) + '"></i>' + esc(s.nome) + '</span>').join('') + '</div>';
        const dados = { S: S.map(s => ({ nome: s.nome, x: Array.from(s.x), y: Array.from(s.y), cor: s.cor })), xa, xb, ml, mr, W, xlog: !!opc.xlog, xun: opc.xun, yun: opc.yun, xlabel: opc.xlabel };
        registro[id] = dados;
        return '<div class="g-caixa" data-grafico="' + id + '">' + o + leg + '<div class="g-dica" hidden></div></div>';
    }
    const registro = {};
    /** Liga a dica com mira vertical a todos os gráficos dentro de el. */
    function ativar(el) {
        el.querySelectorAll('.g-caixa').forEach(cx => {
            if (cx.dataset.ativo) return; cx.dataset.ativo = '1';
            const id = cx.dataset.grafico, d = registro[id]; if (!d) return;
            const svg = cx.querySelector('svg'), mira = svg.querySelector('.g-mira'), dica = cx.querySelector('.g-dica');
            svg.addEventListener('pointermove', ev => {
                const r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width * d.W;
                if (px < d.ml || px > d.W - d.mr) { dica.hidden = true; mira.setAttribute('x1', -10); mira.setAttribute('x2', -10); return; }
                const t = (px - d.ml) / (d.W - d.ml - d.mr);
                const xv = d.xlog ? Math.pow(10, Math.log10(d.xa) + t * (Math.log10(d.xb) - Math.log10(d.xa))) : d.xa + t * (d.xb - d.xa);
                let linhasD = [], xr = null;
                d.S.forEach((s, k) => {
                    let bi = -1, bd = Infinity;
                    for (let i = 0; i < s.x.length; i++) { const dd = Math.abs((d.xlog ? Math.log10(s.x[i]) - Math.log10(xv) : s.x[i] - xv)); if (dd < bd) { bd = dd; bi = i; } }
                    if (bi >= 0) { if (xr == null) xr = s.x[bi]; linhasD.push('<span><i style="background:' + (s.cor || CORES[k % CORES.length]) + '"></i>' + esc(s.nome) + ': <b>' + esc(fmt(s.y[bi], d.yun)) + '</b></span>'); }
                });
                mira.setAttribute('x1', px); mira.setAttribute('x2', px);
                dica.innerHTML = '<b>' + esc((d.xlabel ? d.xlabel.split(' (')[0] + ' = ' : '') + fmt(xr, d.xun)) + '</b>' + linhasD.join('');
                dica.hidden = false;
                const cr = cx.getBoundingClientRect(), left = ev.clientX - cr.left;
                dica.style.left = Math.min(cr.width - dica.offsetWidth - 4, Math.max(4, left + 12)) + 'px';
                dica.style.top = (ev.clientY - cr.top + 12) + 'px';
            });
            svg.addEventListener('pointerleave', () => { dica.hidden = true; mira.setAttribute('x1', -10); mira.setAttribute('x2', -10); });
        });
    }

    /* ---------- gráfico polar (padrão de feixe, dB) ---------- */
    function polar(angDeg, ampDb, opc) {
        opc = opc || {};
        const W = 320, H = 200, cx = W / 2, cy = H - 18, R = H - 34, faixa = opc.faixa || 30;
        let o = '<svg class="grafico" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="padrão do feixe">';
        for (const db of [0, -10, -20, -30].filter(v => v >= -faixa)) {
            const r = R * (1 + db / faixa);
            o += '<path d="M' + (cx - r) + ' ' + cy + ' A' + r + ' ' + r + ' 0 0 1 ' + (cx + r) + ' ' + cy + '" class="g-grade" fill="none"/>';
            o += '<text x="' + (cx + r - 2) + '" y="' + (cy + 12) + '" class="g-tick" text-anchor="middle">' + db + ' dB</text>';
        }
        for (const a of [-60, -30, 0, 30, 60]) { const t = (a - 90) * Math.PI / 180; o += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + R * Math.cos(t)) + '" y2="' + (cy + R * Math.sin(t)) + '" class="g-grade"/><text x="' + (cx + (R + 9) * Math.cos(t)) + '" y="' + (cy + (R + 9) * Math.sin(t) + 3) + '" class="g-tick" text-anchor="middle">' + a + '°</text>'; }
        let d = '';
        angDeg.forEach((a, i) => { const r = R * Math.max(0, 1 + Math.max(-faixa, ampDb[i]) / faixa), t = (a - 90) * Math.PI / 180; d += (i ? 'L' : 'M') + (cx + r * Math.cos(t)).toFixed(1) + ' ' + (cy + r * Math.sin(t)).toFixed(1); });
        o += '<path d="' + d + '" fill="rgba(37,125,224,.12)" stroke="' + CORES[0] + '" stroke-width="2"/>';
        if (opc.alvo) { const t1 = (-opc.alvo / 2 - 90) * Math.PI / 180, t2 = (opc.alvo / 2 - 90) * Math.PI / 180; o += '<path d="M' + cx + ' ' + cy + ' L' + (cx + R * Math.cos(t1)) + ' ' + (cy + R * Math.sin(t1)) + ' M' + cx + ' ' + cy + ' L' + (cx + R * Math.cos(t2)) + ' ' + (cy + R * Math.sin(t2)) + '" stroke="' + CORES[1] + '" stroke-dasharray="5 4" stroke-width="2"/>'; }
        return o + '</svg>';
    }

    /* ---------- mapa de campo em canvas ---------- */
    /**
     * m: { us[] (bordas das células, m), vs[] (bordas), val Float64Array(nu*nv) (centros), reg Int16Array opcional, vet {u,v} opcional,
     *      linhas Float64Array opcional (campo para contornos), espelhar (axi), log, divergente, min, max }
     */
    function mapa(canvas, m, opc) {
        opc = opc || {};
        const ctx = canvas.getContext('2d'), dpr = window.devicePixelRatio || 1;
        const cw = canvas.clientWidth || 600, ch = canvas.clientHeight || 400;
        canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
        const nu = m.us.length - 1, nv = m.vs.length - 1;
        let u0 = m.espelhar ? -m.us[nu] : m.us[0], u1 = m.us[nu], v0 = m.vs[0], v1 = m.vs[nv];
        if (m.janela) { [u0, u1, v0, v1] = m.janela; }
        const pad = 8, leg = 70, aw = cw - 2 * pad - leg, ah = ch - 2 * pad;
        const esc2 = Math.min(aw / (u1 - u0), ah / (v1 - v0)), W = (u1 - u0) * esc2, H = (v1 - v0) * esc2;
        const ox = pad + (aw - W) / 2, oy = pad + (ah - H) / 2;
        const trf = { ox, oy, esc: esc2, u0, u1, v0, v1, W, H };
        // faixa
        let mn = Infinity, mx = -Infinity;
        for (let i = 0; i < m.val.length; i++) { const v = m.val[i]; if (!isFinite(v)) continue; if (m.log && v <= 0) continue; if (v < mn) mn = v; if (v > mx) mx = v; }
        if (m.min != null && isFinite(m.min)) mn = m.min; if (m.max != null && isFinite(m.max)) mx = m.max;
        if (m.divergente && !(m.min != null)) { const a = Math.max(Math.abs(mn), Math.abs(mx)); mn = -a; mx = a; }
        if (!(mx > mn)) { mx = mn + 1; }
        const lmn = m.log ? Math.log10(Math.max(mn, mx * 1e-6)) : mn, lmx = m.log ? Math.log10(mx) : mx;
        // índices por coluna/linha de pixel
        const PW = Math.max(1, Math.round(W * dpr)), PH = Math.max(1, Math.round(H * dpr));
        const img = ctx.createImageData(PW, PH), col = new Int32Array(PW), row = new Int32Array(PH);
        const busca = (arr, x) => { let a = 0, b = arr.length - 1; if (x <= arr[0]) return 0; if (x >= arr[b]) return b - 1; while (b - a > 1) { const c = (a + b) >> 1; if (arr[c] <= x) a = c; else b = c; } return a; };
        const fora = new Uint8Array(PW + PH);
        for (let px = 0; px < PW; px++) { let u = u0 + (px + 0.5) / PW * (u1 - u0); if (m.espelhar) u = Math.abs(u); col[px] = busca(m.us, u); fora[px] = u < m.us[0] || u > m.us[nu] ? 1 : 0; }
        for (let py = 0; py < PH; py++) { const v = v1 - (py + 0.5) / PH * (v1 - v0); row[py] = busca(m.vs, v); fora[PW + py] = v < m.vs[0] || v > m.vs[nv] ? 1 : 0; }
        for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
            const c = col[px] + nu * row[py], v = (fora[px] || fora[PW + py]) ? NaN : m.val[c], k = 4 * (px + PW * py);
            if (!isFinite(v)) { img.data[k] = img.data[k + 1] = img.data[k + 2] = 235; img.data[k + 3] = 255; continue; }
            const t = ((m.log ? Math.log10(Math.max(v, 1e-300)) : v) - lmn) / (lmx - lmn), rgb = cor(t, m.divergente);
            img.data[k] = rgb[0]; img.data[k + 1] = rgb[1]; img.data[k + 2] = rgb[2]; img.data[k + 3] = 255;
        }
        const tmp = document.createElement('canvas'); tmp.width = PW; tmp.height = PH; tmp.getContext('2d').putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, ox, oy, W, H);
        const U = u => ox + (u - u0) * esc2, V = v => oy + (v1 - v) * esc2;
        ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, W, H); ctx.clip();
        const espelhos = m.espelhar ? [1, -1] : [1];
        // contornos das regiões
        if (m.reg && opc.regioes !== false) {
            ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1; ctx.beginPath();
            for (const s of espelhos) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
                const r = m.reg[i + nu * j];
                if (i < nu - 1 && m.reg[i + 1 + nu * j] !== r) { ctx.moveTo(U(s * m.us[i + 1]), V(m.vs[j])); ctx.lineTo(U(s * m.us[i + 1]), V(m.vs[j + 1])); }
                if (j < nv - 1 && m.reg[i + nu * (j + 1)] !== r) { ctx.moveTo(U(s * m.us[i]), V(m.vs[j + 1])); ctx.lineTo(U(s * m.us[i + 1]), V(m.vs[j + 1])); }
            }
            ctx.stroke();
        }
        // contornos de um campo escalar (equipotenciais / linhas de fluxo)
        if (m.linhas && opc.contornos !== false) {
            let a = Infinity, b = -Infinity; for (const v of m.linhas) { if (isFinite(v)) { a = Math.min(a, v); b = Math.max(b, v); } }
            const nl = opc.nLinhas || 18, uc = new Float64Array(nu), vc = new Float64Array(nv);
            for (let i = 0; i < nu; i++) uc[i] = (m.us[i] + m.us[i + 1]) / 2; for (let j = 0; j < nv; j++) vc[j] = (m.vs[j] + m.vs[j + 1]) / 2;
            ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1; ctx.beginPath();
            for (let L = 1; L < nl; L++) {
                const lv = a + (b - a) * L / nl;
                for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
                    const q = [m.linhas[i + nu * j], m.linhas[i + 1 + nu * j], m.linhas[i + 1 + nu * (j + 1)], m.linhas[i + nu * (j + 1)]];
                    const P = [[uc[i], vc[j]], [uc[i + 1], vc[j]], [uc[i + 1], vc[j + 1]], [uc[i], vc[j + 1]]], pts = [];
                    for (let e = 0; e < 4; e++) { const A = q[e], Bq = q[(e + 1) % 4]; if ((A - lv) * (Bq - lv) < 0) { const t = (lv - A) / (Bq - A); pts.push([P[e][0] + t * (P[(e + 1) % 4][0] - P[e][0]), P[e][1] + t * (P[(e + 1) % 4][1] - P[e][1])]); } }
                    if (pts.length >= 2) for (const s of espelhos) { ctx.moveTo(U(s * pts[0][0]), V(pts[0][1])); ctx.lineTo(U(s * pts[1][0]), V(pts[1][1])); if (pts.length === 4) { ctx.moveTo(U(s * pts[2][0]), V(pts[2][1])); ctx.lineTo(U(s * pts[3][0]), V(pts[3][1])); } }
                }
            }
            ctx.stroke();
        }
        // setas
        if (m.vet && opc.setas !== false) {
            const passo = 26, nuP = Math.floor(W / passo), nvP = Math.floor(H / passo);
            let vm = 0; const amostras = [];
            for (let a = 0; a < nuP; a++) for (let b = 0; b < nvP; b++) {
                const px = ox + (a + 0.5) * W / nuP, py = oy + (b + 0.5) * H / nvP;
                const u0p = u0 + (px - ox) / esc2, sg = m.espelhar && u0p < 0 ? -1 : 1, u = m.espelhar ? Math.abs(u0p) : u0p;
                const v = v1 - (py - oy) / esc2, c = busca(m.us, u) + nu * busca(m.vs, v);
                if (u < m.us[0] || u > m.us[nu] || v < m.vs[0] || v > m.vs[nv]) continue;
                const fu = m.vet.u[c] * sg, fv = m.vet.v[c], mm = Math.hypot(fu, fv); if (mm > vm) vm = mm;
                amostras.push([px, py, fu, fv, mm]);
            }
            ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.3;
            for (const [px, py, fu, fv, mm] of amostras) {
                if (!(mm > vm * 1e-3)) continue;
                const L = passo * 0.42 * (0.35 + 0.65 * Math.sqrt(mm / vm)), dx = fu / mm * L, dy = -fv / mm * L;
                ctx.beginPath(); ctx.moveTo(px - dx / 2, py - dy / 2); ctx.lineTo(px + dx / 2, py + dy / 2); ctx.stroke();
                const ang = Math.atan2(dy, dx); ctx.beginPath(); ctx.moveTo(px + dx / 2, py + dy / 2);
                ctx.lineTo(px + dx / 2 - 5 * Math.cos(ang - 0.45), py + dy / 2 - 5 * Math.sin(ang - 0.45)); ctx.lineTo(px + dx / 2 - 5 * Math.cos(ang + 0.45), py + dy / 2 - 5 * Math.sin(ang + 0.45)); ctx.fill();
            }
        }
        if (opc.desenhar) opc.desenhar(ctx, U, V);
        ctx.restore();
        ctx.strokeStyle = '#9fb3ae'; ctx.lineWidth = 1; ctx.strokeRect(ox, oy, W, H);
        // legenda de cor
        const lx = cw - leg + 14, ly = pad + 6, lh = ch - 2 * pad - 30;
        for (let y = 0; y < lh; y++) { ctx.fillStyle = corCss(1 - y / lh, m.divergente); ctx.fillRect(lx, ly + y, 14, 1); }
        ctx.strokeStyle = '#9fb3ae'; ctx.strokeRect(lx, ly, 14, lh);
        ctx.fillStyle = '#1d2b2b'; ctx.font = '11px Segoe UI, Roboto, Arial'; ctx.textAlign = 'left';
        for (let k = 0; k <= 4; k++) {
            const t = k / 4, val = m.log ? Math.pow(10, lmn + t * (lmx - lmn)) : lmn + t * (lmx - lmn);
            ctx.fillText(fmt(val, '', 3), lx + 18, ly + lh - t * lh + 4);
        }
        if (m.unidade) ctx.fillText(m.unidade, lx - 4, ly + lh + 18);
        // escala de comprimento
        const alvo = W / 5 / esc2, p10 = Math.pow(10, Math.floor(Math.log10(alvo))), barra = [1, 2, 5].map(k => k * p10).filter(x => x <= alvo).pop() || p10;
        ctx.fillStyle = '#1d2b2b'; ctx.fillRect(ox + 8, oy + H - 12, barra * esc2, 3);
        ctx.fillText(fmt(barra, 'm', 2), ox + 8, oy + H - 16);
        trf.busca = (px, py) => {
            if (px < ox || px > ox + W || py < oy || py > oy + H) return null;
            let u = u0 + (px - ox) / esc2; if (m.espelhar) u = Math.abs(u); const v = v1 - (py - oy) / esc2;
            if (u < m.us[0] || u > m.us[nu] || v < m.vs[0] || v > m.vs[nv]) return null;
            const c = busca(m.us, u) + nu * busca(m.vs, v); return { u, v, c, val: m.val[c] };
        };
        trf.U = U; trf.V = V;
        return trf;
    }

    return { PLASMA, CORES, cor, corCss, fmt, esc, fft, espectro, linhas, ativar, polar, mapa };
})();
if (typeof module !== 'undefined') module.exports = Graficos;
