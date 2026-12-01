/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * MALHA — transforma o desenho (primitivas em mm) em uma malha estruturada (retilínea, com refinamento graduado nas faces
 * das peças) e monta o problema discreto de cada estudo: elétrico (eletrostático, DC ou AC quase-estático),
 * magnético (3D por potencial escalar reduzido; 2D plano por Az; 2D axissimétrico por Aφ) e ondas (grade uniforme).
 * Fábrica (function moduloMalha) para rodar também no Web Worker; usa Materiais e Geometria.
 */
'use strict';

function moduloMalha() {
    const M = (typeof Materiais !== 'undefined') ? Materiais : require('./materiais.js');
    const G = (typeof Geometria !== 'undefined') ? Geometria : require('./geometria.js');
    const E0 = M.E0, MU0 = M.MU0, C0 = M.C0;

    const QUALIDADE = {
        rapida: { cel3: 20000, cel2: 12000, ppw: 8, onda2: 90000, onda3: 80000 },
        normal: { cel3: 55000, cel2: 40000, ppw: 12, onda2: 220000, onda3: 200000 },
        fina:   { cel3: 140000, cel2: 110000, ppw: 18, onda2: 700000, onda3: 600000 }
    };
    const EIXOS = { xy: [0, 1, 2], xz: [0, 2, 1], yz: [1, 2, 0] };

    function listaMateriais(estado) {
        const l = M.BIBLIOTECA.map(M.copia);
        for (const m of estado.materiais || []) {
            const i = l.findIndex(x => x.id === m.id);
            if (i >= 0) l[i] = M.copia(m); else l.push(M.copia(m));
        }
        return l;
    }
    function material(lista, id) { return lista.find(m => m.id === id) || lista[0]; }

    /* ---------- malha 1D graduada ---------- */
    function malha1D(quebras, a, b, hmax, hmin, razao) {
        razao = razao || 1.35;
        let q = quebras.filter(x => x > a + 1e-9 && x < b - 1e-9).concat([a, b]).sort((x, y) => x - y);
        const u = [q[0]];
        for (let i = 1; i < q.length; i++) if (q[i] - u[u.length - 1] > hmin * 0.5) u.push(q[i]); else if (i === q.length - 1) u[u.length - 1] = q[i];
        q = u;
        const n = q.length - 1, nat = [];
        for (let i = 0; i < n; i++) nat.push(Math.min(hmax, Math.max(hmin, (q[i + 1] - q[i]) / 2)));
        const nos = [q[0]];
        for (let i = 0; i < n; i++) {
            const L = q[i + 1] - q[i];
            const hl = i > 0 ? Math.min(nat[i - 1], nat[i]) : nat[i], hr = i < n - 1 ? Math.min(nat[i + 1], nat[i]) : nat[i];
            const tam = graduar(L, hl, hr, Math.min(hmax, Math.max(nat[i], hmin)), razao);
            let x = q[i];
            for (let k = 0; k < tam.length - 1; k++) { x += tam[k]; nos.push(x); }
            nos.push(q[i + 1]);
        }
        return Float64Array.from(nos);
    }
    function graduar(L, hl, hr, hmax, r) {
        if (L <= Math.max(hl, hr) * 1.2) return [L];
        const esq = [], dir = [];
        let a = hl, b = hr, soma = 0;
        for (let guarda = 0; guarda < 100000; guarda++) {
            const na = Math.min(hmax, a * r), nb = Math.min(hmax, b * r);
            const prox = Math.min(na, nb);
            if (soma + prox > L) break;
            if (na <= nb) { esq.push(na); a = na; soma += na; } else { dir.push(nb); b = nb; soma += nb; }
        }
        const t = esq.concat(dir.reverse());
        if (!t.length) return [L];
        const resto = L - soma;
        if (resto > 0.5 * Math.min(...t)) t.splice(esq.length, 0, resto);
        const s = t.reduce((x, y) => x + y, 0);
        return t.map(x => x * L / s);
    }

    /* ---------- domínio ---------- */
    function caixaPrims(prims, filtro) {
        const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (const p of prims) {
            if (filtro && !filtro(p)) continue;
            const [a, b] = G.caixaMundial(p);
            for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[k]); mx[k] = Math.max(mx[k], b[k]); }
        }
        return [mn, mx];
    }
    function dominio(estado, prims, filtro) {
        let [mn, mx] = caixaPrims(prims, filtro);
        if (!isFinite(mn[0])) throw new Error('Desenhe pelo menos uma peça antes de simular.');
        const meio = estado.meio || {};
        if (meio.dominio && meio.dominio.min && meio.dominio.max) return [meio.dominio.min.slice(), meio.dominio.max.slice()];
        const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2], 1e-3);
        const m = (meio.margem != null ? meio.margem : 50) / 100 * ext;
        return [mn.map(v => v - m), mx.map(v => v + m)];
    }

    /* localiza a primitiva de maior prioridade que contém p (índice ou −1) */
    function localizador(prims, ignorar) {
        const caixas = prims.map(p => G.caixaMundial(p));
        return function (p) {
            for (let i = prims.length - 1; i >= 0; i--) {
                if (ignorar && ignorar(prims[i])) continue;
                const c = caixas[i];
                if (p[0] < c[0][0] - 1e-9 || p[0] > c[1][0] + 1e-9 || p[1] < c[0][1] - 1e-9 || p[1] > c[1][1] + 1e-9 || p[2] < c[0][2] - 1e-9 || p[2] > c[1][2] + 1e-9) continue;
                if (G.contem(prims[i], p)) return i;
            }
            return -1;
        };
    }

    /**
     * Grade estruturada do estudo: retorna eixos (m) e um mapeamento coordenada de grade → ponto mundial (mm).
     */
    function construirGrade(estado, prims, cfg) {
        const dim = estado.dim || '3d', q = QUALIDADE[(estado.malha && estado.malha.qualidade) || 'normal'];
        const [mn, mx] = dominio(estado, prims, p => p.papel !== 'receptor');
        const qb = [[], [], []];
        for (const p of prims) { const b = G.quebras(p); for (let a = 0; a < 3; a++) qb[a].push(...b[a]); }
        let eixosIdx, lim;
        if (dim === '3d') { eixosIdx = [0, 1, 2]; lim = [[mn[0], mx[0]], [mn[1], mx[1]], [mn[2], mx[2]]]; }
        else if (dim === 'axi') {
            let R = 0; for (const p of prims) { const [a, b] = G.caixaMundial(p); R = Math.max(R, Math.abs(a[0]), Math.abs(b[0]), Math.abs(a[1]), Math.abs(b[1])); }
            const [bm, bM] = caixaPrims(prims, p => p.papel !== 'receptor');
            const ext = Math.max(R, bM[2] - bm[2]), m = ((estado.meio && estado.meio.margem != null) ? estado.meio.margem : 50) / 100 * ext;
            eixosIdx = [0, 2]; lim = [[0, R + m], [mn[2], mx[2]]];
            if (estado.meio && estado.meio.dominio) lim = [[0, Math.max(Math.abs(mn[0]), Math.abs(mx[0]))], [mn[2], mx[2]]];
            qb[0] = qb[0].map(Math.abs); qb[0].push(0);
        } else { const e = EIXOS[estado.plano || 'xy']; eixosIdx = [e[0], e[1]]; lim = [[mn[e[0]], mx[e[0]]], [mn[e[1]], mx[e[1]]]]; }
        const nd = eixosIdx.length, alvo = cfg.celulas || (nd === 3 ? q.cel3 : q.cel2);
        const vol = lim.reduce((s, l) => s * (l[1] - l[0]), 1);
        let hmax = Math.pow(vol / alvo, 1 / nd);
        const hminUser = estado.malha && estado.malha.hmin > 0 ? estado.malha.hmin : 0;
        let eixos;
        for (let it = 0; it < 30; it++) {
            const hmin = hminUser || hmax / 25;
            eixos = eixosIdx.map((a, k) => malha1D(qb[a], lim[k][0], lim[k][1], hmax, hmin));
            const nc = eixos.reduce((s, e) => s * (e.length - 1), 1);
            if (nc <= alvo * 1.6 || it === 29) break;
            hmax *= 1.15;
        }
        const nCel = eixos.map(e => e.length - 1);
        let ponto;
        if (dim === '3d') ponto = (u, v, w) => [u, v, w];
        else if (dim === 'axi') ponto = (r, z) => [r, 0, z];
        else {
            const e = EIXOS[estado.plano || 'xy'], c = estado.corte || 0;
            ponto = (u, v) => { const p = [0, 0, 0]; p[e[0]] = u; p[e[1]] = v; p[e[2]] = c; return p; };
        }
        return { dim, eixosIdx, eixos, n: nCel, ponto, lim, hmax };
    }

    /* percorre células com subamostras; cb(celula, frações por primitiva {idx: peso}) */
    function rasterizar(grade, loc, sub) {
        const e = grade.eixos, n = grade.n, nd = e.length, s = sub || 2, frac = 1 / Math.pow(s, nd);
        const nc = n.reduce((a, b) => a * b, 1), regiao = new Int16Array(nc), pesos = new Array(nc);
        const cnt = new Map();
        const nz = nd === 3 ? n[2] : 1;
        for (let k = 0; k < nz; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
            const c = i + n[0] * (j + n[1] * k);
            cnt.clear();
            for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) for (let d = 0; d < (nd === 3 ? s : 1); d++) {
                const u = e[0][i] + (a + 0.5) / s * (e[0][i + 1] - e[0][i]), v = e[1][j] + (b + 0.5) / s * (e[1][j + 1] - e[1][j]);
                const p = nd === 3 ? grade.ponto(u, v, e[2][k] + (d + 0.5) / s * (e[2][k + 1] - e[2][k])) : grade.ponto(u, v);
                const r = loc(p); cnt.set(r, (cnt.get(r) || 0) + frac);
            }
            let melhor = -1, pm = -1;
            for (const [r, w] of cnt) if (w > pm) { pm = w; melhor = r; }
            regiao[c] = melhor;
            pesos[c] = cnt.size === 1 ? melhor : Array.from(cnt.entries());
        }
        return { regiao, pesos };
    }

    /* nós dentro de primitivas (com tolerância) */
    function marcarNos(grade, prims, filtro, tolFrac) {
        const e = grade.eixos, nd = e.length, NX = e[0].length, NY = e[1].length, NZ = nd === 3 ? e[2].length : 1;
        const marca = new Int16Array(NX * NY * NZ).fill(-1);
        const lista = prims.map((p, i) => [p, i]).filter(([p]) => filtro(p));
        if (!lista.length) return marca;
        const cx = lista.map(([p]) => G.caixaMundial(p));
        for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
            const hloc = Math.min(e[0][Math.min(i + 1, NX - 1)] - e[0][Math.max(i - 1, 0)], e[1][Math.min(j + 1, NY - 1)] - e[1][Math.max(j - 1, 0)],
                                  nd === 3 ? e[2][Math.min(k + 1, NZ - 1)] - e[2][Math.max(k - 1, 0)] : Infinity) / 2;
            const tol = (tolFrac || 0) * hloc + 1e-9;
            const p = nd === 3 ? grade.ponto(e[0][i], e[1][j], e[2][k]) : grade.ponto(e[0][i], e[1][j]);
            for (let t = lista.length - 1; t >= 0; t--) {
                const c = cx[t];
                if (p[0] < c[0][0] - tol || p[0] > c[1][0] + tol || p[1] < c[0][1] - tol || p[1] > c[1][1] + tol || p[2] < c[0][2] - tol || p[2] > c[1][2] + tol) continue;
                if (G.sdf(lista[t][0], p) <= tol) { marca[i + NX * (j + NY * k)] = lista[t][1]; break; }
            }
        }
        return marca;
    }

    function dilatar(g, grade, camadas) {
        const e = grade.eixos, nd = e.length, NX = e[0].length, NY = e[1].length, NZ = nd === 3 ? e[2].length : 1;
        let a = g;
        for (let c = 0; c < camadas; c++) {
            const b = a.slice();
            for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
                const n = i + NX * (j + NY * k); if (a[n]) continue;
                for (let dk = (nd === 3 ? -1 : 0); dk <= (nd === 3 ? 1 : 0); dk++) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
                    const ii = i + di, jj = j + dj, kk = k + dk;
                    if (ii < 0 || jj < 0 || kk < 0 || ii >= NX || jj >= NY || kk >= NZ) continue;
                    if (a[ii + NX * (jj + NY * kk)]) { b[n] = 1; }
                }
            }
            a = b;
        }
        return a;
    }

    function info(grade) {
        const e = grade.eixos;
        const m = a => a ? a.map(v => v * 1e-3) : null;
        return { dim: grade.dim, eixosIdx: grade.eixosIdx, xs: m(e[0]), ys: m(e[1]), zs: m(e[2]), n: grade.n.slice() };
    }

    function forcaG(grade, prims) {
        if (!prims.some(p => p.papel === 'corpo')) return null;
        const m = marcarNos(grade, prims, p => p.papel === 'corpo', 0);
        let g = new Float32Array(m.length); for (let i = 0; i < m.length; i++) g[i] = m[i] >= 0 ? 1 : 0;
        g = dilatar(g, grade, 1);
        const c = prims.find(p => p.papel === 'corpo');
        return { g, centro: c.t.map(v => v * 1e-3), nome: c.origemNome || c.nome };
    }

    function verificarAxi(prims) {
        const av = [];
        for (const p of prims) {
            const ez = G.eixoZ(p);
            const noEixo = Math.abs(p.t[0]) < 1e-6 && Math.abs(p.t[1]) < 1e-6;
            const ok = p.tipo === 'esfera' ? noEixo : (noEixo && Math.abs(Math.abs(ez[2]) - 1) < 1e-6 && p.tipo !== 'caixa' && p.tipo !== 'setor');
            if (!ok) av.push('"' + (p.origemNome || p.nome) + '" não é simétrico em torno do eixo z: no modo axissimétrico ele vira um anel.');
        }
        return av.slice(0, 4);
    }

    /* ======================= ELÉTRICO ======================= */
    function montarEletrico(estado, cfg) {
        cfg = cfg || {};
        const mats = listaMateriais(estado), prims = G.expandir(estado.objetos).filter(p => p.papel !== 'transdutor' && p.papel !== 'receptor');
        const el = estado.eletrico || {}, modo = el.modo || 'ac', f = modo === 'ac' ? Math.max(el.f || 1e3, 1e-3) : 0, w = 2 * Math.PI * f;
        const amp = el.amplitude != null ? el.amplitude : 1;
        const grade = construirGrade(estado, prims, cfg);
        const avisos = grade.dim === 'axi' ? verificarAxi(prims) : [];
        const bg = material(mats, (estado.meio && estado.meio.material) || 'ar');
        function kappa(m) {
            const pr = M.propriedades(m, f || 0);
            if (modo === 'eletrostatico') return [E0 * pr.epsR, 0];
            if (modo === 'dc') return [pr.sigma, 0];
            return [pr.sigmaEf, w * E0 * pr.epsR];
        }
        const kPrim = prims.map(p => kappa(material(mats, p.material))), kBg = kappa(bg);
        let kmax = Math.hypot(kBg[0], kBg[1]);
        prims.forEach((p, i) => { const m = material(mats, p.material); if (!(m.modelo === 'metal' && m.p.sigma >= 1e5)) kmax = Math.max(kmax, Math.hypot(kPrim[i][0], kPrim[i][1])); });
        // metais: condutor flutuante (coeficiente muito alto, mesma fase do maior dielétrico)
        prims.forEach((p, i) => {
            const m = material(mats, p.material);
            if (p.papel === 'eletrodo' || p.papel === 'terra') kPrim[i] = [kmax, 0];            // todos os nós ficam fixos: o valor não importa
            else if (m.modelo === 'metal' && m.p.sigma >= 1e5) kPrim[i] = [kmax * 1e4, modo === 'ac' ? kmax * 1e4 * 0.01 : 0];
        });
        const kmin = kmax * 1e-9;
        const loc = localizador(prims);
        const { regiao, pesos } = rasterizar(grade, loc, 2);
        const nc = regiao.length, kRe = new Float64Array(nc), kIm = new Float64Array(nc), epsR = new Float64Array(nc), sigEf = new Float64Array(nc);
        const props = prims.map(p => M.propriedades(material(mats, p.material), f || 0)), pBg = M.propriedades(bg, f || 0);
        for (let c = 0; c < nc; c++) {
            const pw = pesos[c];
            const lista = typeof pw === 'number' ? [[pw, 1]] : pw;
            for (const [r, a] of lista) {
                const k = r < 0 ? kBg : kPrim[r], pr = r < 0 ? pBg : props[r];
                kRe[c] += a * Math.max(k[0], modo === 'ac' ? 0 : kmin); kIm[c] += a * k[1];
                epsR[c] += a * pr.epsR; sigEf[c] += a * (modo === 'dc' ? pr.sigma : modo === 'eletrostatico' ? 0 : pr.sigmaEf);
            }
            if (Math.hypot(kRe[c], kIm[c]) < kmin) kRe[c] = kmin;
        }
        // nós de eletrodo
        const marca = marcarNos(grade, prims, p => p.papel === 'eletrodo' || p.papel === 'terra', 0.3);
        {   // nós das células cuja maioria é eletrodo também ficam fixos (coerência com o material da célula)
            const e = grade.eixos, nd = e.length, NX = e[0].length, NY = e[1].length, n = grade.n, nz = nd === 3 ? n[2] : 1;
            for (let k = 0; k < nz; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
                const r = regiao[i + n[0] * (j + n[1] * k)];
                if (r < 0 || (prims[r].papel !== 'eletrodo' && prims[r].papel !== 'terra')) continue;
                for (let a = 0; a < (nd === 3 ? 8 : 4); a++) {
                    const no = (i + (a & 1)) + NX * ((j + ((a >> 1) & 1)) + NY * (k + (nd === 3 ? (a >> 2) : 0)));
                    if (marca[no] < 0) marca[no] = r;
                }
            }
        }
        const N = marca.length, dir = new Uint8Array(N), vRe = new Float64Array(N), vIm = new Float64Array(N), eletNo = new Int16Array(N).fill(-1);
        const eletrodos = [], mapaE = {};
        for (let n = 0; n < N; n++) {
            const r = marca[n]; if (r < 0) continue;
            const p = prims[r], terra = p.papel === 'terra';
            const V = terra ? 0 : amp * (p.f.potencial != null ? p.f.potencial : 1), fase = terra ? 0 : (p.f.fase || 0) * Math.PI / 180;
            const chave = terra ? 'terra' : (V + '|' + fase);
            if (!(chave in mapaE)) { mapaE[chave] = eletrodos.length; eletrodos.push({ nome: terra ? 'Terra (0 V)' : 'Eletrodos a ' + fmt(V) + ' V' + (fase ? ' ∠' + fmt(fase * 180 / Math.PI) + '°' : ''), V, fase, terra, pecas: [] }); }
            const ei = mapaE[chave]; if (!eletrodos[ei].pecas.includes(p.origemNome)) eletrodos[ei].pecas.push(p.origemNome);
            dir[n] = 1; vRe[n] = V * Math.cos(fase); vIm[n] = V * Math.sin(fase); eletNo[n] = ei;
        }
        if (!eletrodos.length) throw new Error('Nenhum eletrodo no desenho: marque peças com o papel "Eletrodo" ou "Terra".');
        if (!eletrodos.some(e => !e.terra && e.V !== 0)) avisos.push('Nenhum eletrodo com tensão diferente de zero: o campo será nulo.');
        aplicarContorno(estado, grade, dir, vRe, vIm, 'eletrico');
        const d = info(grade);
        const prof = grade.dim === '2d' ? (estado.profundidade > 0 ? estado.profundidade : profundidadeAuto(estado, prims)) * 1e-3 : 1;
        return {
            estudo: 'eletrico', modo, f, omega: w, grade: d, kRe, kIm: modo === 'ac' ? kIm : null, epsR, sigEf, dir, vRe, vIm, eletNo, eletrodos,
            regiao, regioes: prims.map(p => ({ nome: p.nome, origem: p.origemNome, papel: p.papel, material: material(mats, p.material).nome, materialId: p.material })),
            fundo: bg.nome, fundoId: bg.id, profundidade: prof, forca: forcaG(grade, prims), avisos
        };
    }

    function profundidadeAuto(estado, prims) {
        const e = EIXOS[estado.plano || 'xy'], [mn, mx] = caixaPrims(prims);
        return Math.max(mx[e[2]] - mn[e[2]], 1);
    }

    function aplicarContorno(estado, grade, dir, vRe, vIm, estudo) {
        const meio = estado.meio || {}, e = grade.eixos, nd = e.length, NX = e[0].length, NY = e[1].length, NZ = nd === 3 ? e[2].length : 1;
        const fechar = estudo === 'magnetico' || meio.fechamento === 'terra';
        const cil = meio.formato === 'cilindro' && grade.dim === '3d';
        for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
            const n = i + NX * (j + NY * k);
            let borda = i === NX - 1 || j === 0 || j === NY - 1 || (nd === 3 && (k === 0 || k === NZ - 1)) || (i === 0 && grade.dim !== 'axi');
            if (cil) {
                const R = Math.min(e[0][NX - 1] - e[0][0], e[1][NY - 1] - e[1][0]) / 2, cx = (e[0][0] + e[0][NX - 1]) / 2, cy = (e[1][0] + e[1][NY - 1]) / 2;
                if (Math.hypot(e[0][i] - cx, e[1][j] - cy) >= R) borda = true;
            }
            if (estudo === 'magnetico' && grade.dim === 'axi' && i === 0) { dir[n] = 1; vRe[n] = 0; if (vIm) vIm[n] = 0; continue; }
            if (borda && fechar && !dir[n]) { dir[n] = 1; vRe[n] = 0; if (vIm) vIm[n] = 0; }
        }
    }

    /* ======================= MAGNÉTICO ======================= */
    function montarMagnetico(estado, cfg) {
        cfg = cfg || {};
        const mats = listaMateriais(estado), prims = G.expandir(estado.objetos).filter(p => p.papel !== 'transdutor' && p.papel !== 'receptor');
        const esc = (estado.magnetico && estado.magnetico.escalaCorrente != null) ? estado.magnetico.escalaCorrente : 1;
        prims.forEach(p => { if (p.papel === 'bobina' || p.papel === 'condutor') p.f = Object.assign({}, p.f, { corrente: (p.f.corrente || 0) * esc }); });
        if (estado.dim === '2d' && prims.some(p => p.papel === 'bobina')) {
            // bobinas no plano: cada lado do enrolamento vira corrente fora do plano (calculado pelo vetor J)
        }
        const grade = construirGrade(estado, prims, cfg);
        const avisos = grade.dim === 'axi' ? verificarAxi(prims) : [];
        const bg = material(mats, (estado.meio && estado.meio.material) || 'ar');
        const muPrim = prims.map(p => { const pr = M.propriedades(material(mats, p.material), 0); return { mu: MU0 * pr.muR, Br: pr.Br }; });
        const muBg = MU0 * M.propriedades(bg, 0).muR;
        const loc = localizador(prims);
        const { regiao, pesos } = rasterizar(grade, loc, 2);
        const nc = regiao.length, e = grade.eixos, nd = e.length, n = grade.n;
        const mu = new Float64Array(nc), nu = new Float64Array(nc);
        const Br = new Float64Array(nc * nd);         // componentes nos eixos da grade
        const J = grade.dim === '3d' ? null : new Float64Array(nc);  // fora do plano (2D) ou azimutal (axi), A/m²
        const condCel = grade.dim === '2d' ? new Int16Array(nc).fill(-1) : null;
        // área rasterizada de cada condutor (2D)
        const areaCond = new Float64Array(prims.length);
        const ax = grade.dim === '2d' ? EIXOS[estado.plano || 'xy'] : null;
        const nz = nd === 3 ? n[2] : 1;
        for (let k = 0; k < nz; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
            const c = i + n[0] * (j + n[1] * k), pw = pesos[c], lista = typeof pw === 'number' ? [[pw, 1]] : pw;
            const vol = (e[0][i + 1] - e[0][i]) * (e[1][j + 1] - e[1][j]);
            let smu = 0, snu = 0;
            for (const [r, a] of lista) {
                const m = r < 0 ? muBg : muPrim[r].mu; smu += a * m; snu += a / m;
                if (r >= 0 && grade.dim === '2d' && prims[r].papel === 'condutor') areaCond[r] += a * vol * 1e-6;
            }
            mu[c] = Math.sqrt(smu / snu); nu[c] = 1 / mu[c];
        }
        for (let k = 0; k < nz; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
            const c = i + n[0] * (j + n[1] * k);
            const um = (e[0][i] + e[0][i + 1]) / 2, vm = (e[1][j] + e[1][j + 1]) / 2;
            const p = nd === 3 ? grade.ponto(um, vm, (e[2][k] + e[2][k + 1]) / 2) : grade.ponto(um, vm);
            const pw = pesos[c], lista = typeof pw === 'number' ? [[pw, 1]] : pw;
            for (const [r, a] of lista) {
                if (r < 0) continue;
                const pr = prims[r];
                if (muPrim[r].Br > 0) {
                    const b = G.remanencia(pr, p, muPrim[r].Br);
                    if (nd === 3) { Br[3 * c] += a * b[0]; Br[3 * c + 1] += a * b[1]; Br[3 * c + 2] += a * b[2]; }
                    else if (grade.dim === 'axi') { Br[2 * c] += a * b[0]; Br[2 * c + 1] += a * b[2]; }
                    else { Br[2 * c] += a * b[ax[0]]; Br[2 * c + 1] += a * b[ax[1]]; }
                }
                if (J) {
                    if (pr.papel === 'bobina') {
                        const jv = G.densidadeCorrente(pr, p);              // A/mm²
                        J[c] += a * 1e6 * (grade.dim === 'axi' ? jv[1] : jv[ax[2]]);
                    } else if (pr.papel === 'condutor' && areaCond[r] > 0) {
                        const d = G.eixoZ(pr);
                        const comp = grade.dim === 'axi' ? 0 : d[ax[2]];
                        J[c] += a * (pr.f.corrente || 0) / areaCond[r] * comp;
                        if (a >= 0.5) condCel[c] = r;
                    }
                }
            }
        }
        const N = (e[0].length) * (e[1].length) * (nd === 3 ? e[2].length : 1), dir = new Uint8Array(N), vRe = new Float64Array(N);
        aplicarContorno(estado, grade, dir, vRe, null, 'magnetico');
        const fil = [], filE = [];
        if (grade.dim === '3d') {
            for (const p of prims) if (p.papel === 'bobina') filE.push(...G.filamentosBobina(p, 2, Math.max(4, Math.min(60, Math.round(p.f.espiras || 1)))));
            for (const p of prims) if (p.papel === 'bobina') fil.push(...G.filamentosBobina(p, 3, Math.max(4, Math.min(16, Math.round(p.f.espiras || 1)))).map(x => Object.assign(x, { bobina: p.origemNome })));
            if (prims.some(p => p.papel === 'condutor')) avisos.push('Condutores retos não fecham o circuito no 3D e foram ignorados; use bobinas no 3D ou o modo 2D plano para condutores.');
        }
        if (grade.dim === '2d' && prims.some(p => p.papel === 'bobina')) avisos.push('No 2D plano cada bobina vira dois lados de corrente fora do plano (seção da bobina cortada pelo plano).');
        const bobinas = prims.filter(p => p.papel === 'bobina').map(p => ({ nome: p.origemNome, N: p.f.espiras || 0, I: p.f.corrente || 0 }));
        const condutores = prims.map((p, i) => p.papel === 'condutor' ? { idx: i, nome: p.nome, I: p.f.corrente || 0, fase: p.f.fasePhase || '', Nr: p.f.Nr || 0, area: areaCond[i] } : null).filter(Boolean);
        const prof = grade.dim === '2d' ? (estado.profundidade > 0 ? estado.profundidade : profundidadeAuto(estado, prims)) * 1e-3 : 1;
        return {
            estudo: 'magnetico', grade: info(grade), mu, nu, Br, temIma: muPrim.some(m => m.Br > 0), J, dir, vRe, filamentos: fil, filamentosEnergia: filE, bobinas, condutores, condCel,
            regiao, regioes: prims.map(p => ({ nome: p.nome, origem: p.origemNome, papel: p.papel, material: material(mats, p.material).nome, materialId: p.material })),
            fundo: bg.nome, fundoId: bg.id, profundidade: prof, forca: forcaG(grade, prims), avisos
        };
    }

    /* ======================= ONDAS ======================= */
    function montarOndas(estado, cfg) {
        cfg = cfg || {};
        const on = estado.ondas || {}, acust = on.tipo === 'acustica';
        const mats = listaMateriais(estado), todas = G.expandir(estado.objetos);
        const prims = todas.filter(p => p.papel !== 'transdutor' && p.papel !== 'receptor');
        const tr = todas.find(p => p.papel === 'transdutor');
        const recs = todas.filter(p => p.papel === 'receptor');
        if (!tr) throw new Error('Ponha um transdutor no desenho (Desenho 3D → Transdutor) para emitir a onda.');
        const fc = Math.max(on.fc || 1e9, 1), forma = on.forma || 'pulso';
        const fmax = faixaMax(on), fmin = Math.max(fc / 20, 1);
        const bg = material(mats, (estado.meio && estado.meio.material) || 'ar');
        const dim = estado.dim === 'axi' ? '2d' : (estado.dim || '2d');
        if (estado.dim === 'axi') { estado = Object.assign({}, estado, { dim: '2d', plano: 'xz' }); }
        const cBg = M.propagacaoAcustica(bg, fc).c;
        // parâmetros de onda por região
        function parOnda(m) {
            if (acust) {
                // modelo de fluido (sem ondas de cisalhamento); sólidos muito rápidos mantêm a impedância ρc mas têm a velocidade
                // limitada a 4× a do meio externo, para o passo de tempo não ficar minúsculo (a reflexão nas faces continua correta)
                const a = M.propagacaoAcustica(m, fc), Z = a.rho * a.c, ce = Math.min(a.c, 4 * cBg), g = a.alfa * ce;
                const eps = 1 / (Z * ce), mu = Z / ce;
                return { eps, dEps: 0, tau: 1, sig: g * eps, mu, sigm: g * mu, v: ce, eta: Z, pec: false, cReal: a.c };
            }
            const d = M.ajustarDebye(m, fmin, Math.max(fmax, fmin * 2));
            const er = d.epsInf + d.dEps / (1 + Math.pow(2 * Math.PI * fc * d.tau, 2));
            return { eps: E0 * d.epsInf, dEps: E0 * d.dEps, tau: d.tau, sig: d.sigma, mu: MU0 * d.muR, sigm: 0, v: C0 / Math.sqrt(er * d.muR), eta: 376.73 * Math.sqrt(d.muR / er), pec: !!d.pec || (m.modelo === 'metal' && m.p.sigma >= 1e5) };
        }
        const pPrim = prims.map(p => parOnda(material(mats, p.material))), pBg = parOnda(bg);
        let vmin = pBg.v; pPrim.forEach(p => { if (!p.pec) vmin = Math.min(vmin, p.v); });
        const q = QUALIDADE[(estado.malha && estado.malha.qualidade) || 'normal'];
        const ppw = on.ppw || q.ppw;
        let h = vmin / fmax / ppw * 1e3;                 // mm
        const [mn, mx] = dominio(estado, todas.filter(p => p.papel !== 'receptor'));
        let eIdx, lim;
        if (dim === '3d') { eIdx = [0, 1, 2]; lim = [0, 1, 2].map(a => [mn[a], mx[a]]); }
        else { const e = EIXOS[estado.plano || 'xz']; eIdx = [e[0], e[1]]; lim = [[mn[e[0]], mx[e[0]]], [mn[e[1]], mx[e[1]]]]; }
        const limite = dim === '3d' ? q.onda3 : q.onda2;
        const avisos = [];
        let ns = lim.map(l => Math.ceil((l[1] - l[0]) / h));
        while (ns.reduce((a, b) => a * (b + 1), 1) > limite) { h *= 1.1; ns = lim.map(l => Math.ceil((l[1] - l[0]) / h)); }
        if (h > vmin / fmax / 5 * 1e3 * 1.0001) avisos.push('A malha ficou grossa para a frequência máxima (' + fmt(vmin / fmax / h * 1e3) + ' pontos por comprimento de onda); reduza o domínio ou a frequência.');
        const aberto = (estado.meio && estado.meio.fechamento) !== 'terra';
        const NL = aberto ? 12 : 0;
        // grade uniforme com camada absorvente em volta
        const nos = lim.map((l, a) => { const n = ns[a] + 2 * NL; const x0 = (l[0] + l[1]) / 2 - n * h / 2; return { x0, n }; });
        const ponto = dim === '3d' ? ((u, v, w) => [u, v, w]) : (() => { const e = EIXOS[estado.plano || 'xz'], c = estado.corte || 0; return (u, v) => { const p = [0, 0, 0]; p[e[0]] = u; p[e[1]] = v; p[e[2]] = c; return p; }; })();
        const NX = nos[0].n + 1, NY = nos[1].n + 1, NZ = dim === '3d' ? nos[2].n + 1 : 1, NN = NX * NY * NZ;
        const loc = localizador(prims);
        const reg = new Int16Array(NN);
        for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
            const u = nos[0].x0 + i * h, v = nos[1].x0 + j * h;
            reg[i + NX * (j + NY * k)] = loc(dim === '3d' ? ponto(u, v, nos[2].x0 + k * h) : ponto(u, v));
        }
        const tabela = pPrim.concat([pBg]);           // índice −1 → último
        const idxBg = tabela.length - 1;
        // transdutor
        const ez = G.eixoZ(tr), comp = eIdx.map(a => ez[a]);
        let eixoN = 0; for (let a = 1; a < comp.length; a++) if (Math.abs(comp[a]) > Math.abs(comp[eixoN])) eixoN = a;
        const sinal = comp[eixoN] >= 0 ? 1 : -1;
        const desal = Math.acos(Math.min(1, Math.abs(comp[eixoN]) / Math.hypot(...comp))) * 180 / Math.PI;
        if (desal > 3) avisos.push('A face do transdutor foi alinhada ao eixo mais próximo (desvio de ' + fmt(desal) + '°); para inclinar o feixe use "Inclinação do feixe" (arranjo em fase).');
        const face = tr.t.map((v, a) => v + ez[a] * tr.d.esp / 2);
        const centro = eIdx.map((a, k) => Math.round((face[a] - nos[k].x0) / h));
        const iFront = centro.slice(); iFront[eixoN] += sinal * 2;
        const idxFront = iFront.every((v, k) => v >= 0 && v < [NX, NY, NZ][k]) ? reg[iFront[0] + NX * (iFront[1] + NY * (iFront[2] || 0))] : -1;
        const meioTr = tabela[idxFront < 0 ? idxBg : idxFront];
        const lamb = meioTr.v / fc;
        const apod = (tr.f && tr.f.apod) || 'hann', ang = (tr.f && tr.f.angulo) || 0;
        const D = ang > 0 ? (apod === 'hann' ? 1.44 : 0.886) * lamb / (ang * Math.PI / 180) * 1e3 : tr.d.abertura;
        const incl = ((tr.f && tr.f.inclinacao) || 0) * Math.PI / 180;
        const tang = [0, 1, 2].slice(0, eIdx.length).filter(a => a !== eixoN);
        const elems = []; let cortados = 0;
        if (dim === '3d') {
            const [ta, tb] = tang, R = D / 2 / h;
            for (let a = -Math.ceil(R); a <= Math.ceil(R); a++) for (let b = -Math.ceil(R); b <= Math.ceil(R); b++) {
                const rr = Math.hypot(a, b); if (rr > R + 1e-9) continue;
                const idx = centro.slice(); idx[ta] += a; idx[tb] += b;
                if (idx.some((v, k) => v < NL + 1 || v >= [NX, NY, NZ][k] - NL - 1)) { cortados++; continue; }
                const w = apod === 'hann' ? Math.pow(Math.cos(Math.PI / 2 * rr / (R + 1)), 2) : 1;
                elems.push({ idx, w, s: a * h * 1e-3 });
            }
        } else {
            const ta = tang[0], R = D / 2 / h;
            for (let a = -Math.ceil(R); a <= Math.ceil(R); a++) {
                if (Math.abs(a) > R + 1e-9) continue;
                const idx = centro.slice(); idx[ta] += a;
                if (idx.some((v, k) => v < NL + 1 || v >= [NX, NY][k] - NL - 1)) { cortados++; continue; }
                const w = apod === 'hann' ? Math.pow(Math.cos(Math.PI / 2 * Math.abs(a) / (R + 1)), 2) : 1;
                elems.push({ idx, w, s: a * h * 1e-3 });
            }
        }
        if (!elems.length) throw new Error('O transdutor ficou fora do domínio ou é menor que a malha.');
        if (cortados) avisos.push('A abertura do transdutor (' + fmt(D) + ' mm) não cabe no domínio e foi cortada; aumente a margem (etapa 5), a frequência ou o ângulo de feixe.');
        // inclinação do feixe: atraso linear ao longo da abertura (no 3D, no primeiro eixo tangente)
        const atrasos = elems.map(el => el.s * Math.sin(incl) / meioTr.v);
        const amin = Math.min(...atrasos); elems.forEach((el, i) => { el.atraso = atrasos[i] - amin; delete el.s; });
        const receptores = recs.map(r => ({ nome: r.origemNome || r.nome, idx: eIdx.map((a, k) => Math.round((r.t[a] - nos[k].x0) / h)) }))
            .filter(r => r.idx.every((v, k) => v >= 0 && v < [NX, NY, NZ][k]));
        const regs = prims.map(p => ({ nome: p.nome, origem: p.origemNome, papel: p.papel, material: material(mats, p.material).nome, materialId: p.material }));
        return {
            estudo: 'ondas', tipo: acust ? 'acustica' : 'em', dim, h: h * 1e-3, NX, NY, NZ, NL, x0: nos.map(o => o.x0 * 1e-3), eixosIdx: eIdx, aberto,
            reg, tabela, idxBg, forma, onda: Object.assign({}, on, { fc, fmax }), transdutor: { nome: tr.origemNome || tr.nome, eixoN, sinal, elems, D, lambda: lamb, v: meioTr.v, eta: meioTr.eta, angulo: ang, incl: incl * 180 / Math.PI, apod, polar: on.polarizacao || 0 },
            receptores, regioes: regs, fundo: bg.nome, fundoId: bg.id, avisos
        };
    }

    function faixaMax(on) {
        const fc = on.fc || 1e9;
        switch (on.forma) {
            case 'cw': return fc * 1.3;
            case 'burst': return fc * (1 + 3 / Math.max(1, on.ciclos || 5));
            case 'quadrada': return fc * Math.max(1, on.harmonicas || 7) * 1.05;
            case 'chirp': return Math.max(fc, on.f2 || fc * 2) * 1.15;
            default: return fc * (1 + 1.5 * (on.bw || 0.6));
        }
    }

    function montar(estado, cfg) {
        if (estado.estudo === 'magnetico') return montarMagnetico(estado, cfg);
        if (estado.estudo === 'ondas') return montarOndas(estado, cfg);
        return montarEletrico(estado, cfg);
    }

    function fmt(v) { return (Math.round(v * 1000) / 1000).toLocaleString('pt-BR'); }

    return { QUALIDADE, EIXOS, listaMateriais, material, malha1D, construirGrade, rasterizar, marcarNos, montar, montarEletrico, montarMagnetico, montarOndas, faixaMax };
}

var Malha = moduloMalha();
if (typeof module !== 'undefined') module.exports = Malha;
