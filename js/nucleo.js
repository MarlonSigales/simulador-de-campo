/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * NÚCLEO NUMÉRICO
 *  - Elementos finitos de Lagrange de 1ª ordem (Q1: quadriláteros e hexaedros) em malha retilínea, matriz guardada em estêncil
 *    estruturado (9 ou 27 vizinhos), gradiente conjugado com Jacobi (real) e COCG (complexo simétrico).
 *  - Elétrico: ∇·(κ∇φ) = 0, κ = σ + jωε (AC quase-estático), κ = ε (eletrostático) ou κ = σ (DC).
 *  - Magnético 3D: potencial escalar reduzido (H = Hs − ∇ψ, Hs por Biot–Savart das bobinas), ∇·μ(Hs − ∇ψ) + ∇·Br = 0.
 *  - Magnético 2D: Az (plano) e Aφ (axissimétrico) com correntes e ímãs.
 *  - Força e torque: tensor de Maxwell aplicado numa camada de elementos em volta do corpo (método de Coulomb / trabalho virtual).
 *  - Ondas no tempo: elementos de aresta de ordem mínima em malha uniforme com massa concentrada (esquema de Yee), meios dispersivos
 *    (um polo de Debye + condução), camada absorvente graduada, transdutor em abertura com apodização e inclinação por atraso
 *    (fonte de campo total/espalhado: emite só para a frente e separa o eco), sinais recebidos e mapas.
 * Fábrica (function moduloNucleo) para rodar no Web Worker.
 */
'use strict';

function moduloNucleo() {
    const E0 = 8.8541878128e-12, MU0 = 1.25663706212e-6, PI = Math.PI;

    /* =================== grade e estêncil =================== */
    function dimsGrade(g) {
        const nd = g.zs ? 3 : 2, NX = g.xs.length, NY = g.ys.length, NZ = nd === 3 ? g.zs.length : 1;
        const S = nd === 3 ? 27 : 9, N = NX * NY * NZ, B = nd === 3 ? NX * NY + NX + 1 : NX + 1;
        const offs = new Int32Array(S);
        for (let dk = (nd === 3 ? -1 : 0); dk <= (nd === 3 ? 1 : 0); dk++) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++)
            offs[(di + 1) + 3 * (dj + 1) + (nd === 3 ? 9 * (dk + 1) : 0)] = di + NX * dj + NX * NY * dk;
        return { nd, NX, NY, NZ, S, N, B, offs, nx: NX - 1, ny: NY - 1, nz: Math.max(NZ - 1, 1), axi: g.dim === 'axi' };
    }

    function S1(h) { return [1 / h, -1 / h, -1 / h, 1 / h]; }
    function M1(h) { return [h / 3, h / 6, h / 6, h / 3]; }
    function Mr(ra, rb) { const h = rb - ra; return [h * (3 * ra + rb) / 12, h * (ra + rb) / 12, h * (ra + rb) / 12, h * (ra + 3 * rb) / 12]; }
    function Sr(ra, rb) { const h = rb - ra, rm = (ra + rb) / 2; return [rm / h, -rm / h, -rm / h, rm / h]; }

    /* matriz de elemento (coeficiente 1) */
    function matElem(d, hx, hy, hz, ra, rb, op) {
        if (d.nd === 3) {
            const sx = S1(hx), sy = S1(hy), sz = S1(hz), mx = M1(hx), my = M1(hy), mz = M1(hz), K = new Float64Array(64);
            for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
                const ax = a & 1, ay = (a >> 1) & 1, az = a >> 2, bx = b & 1, by = (b >> 1) & 1, bz = b >> 2;
                const ix = 2 * ax + bx, iy = 2 * ay + by, iz = 2 * az + bz;
                K[a * 8 + b] = sx[ix] * my[iy] * mz[iz] + mx[ix] * sy[iy] * mz[iz] + mx[ix] * my[iy] * sz[iz];
            }
            return K;
        }
        const K = new Float64Array(16);
        if (op === 'axiA') {
            const gp = [-Math.sqrt(0.6), 0, Math.sqrt(0.6)], gw = [5 / 9, 8 / 9, 5 / 9];
            for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) {
                const r = ra + (gp[p] + 1) / 2 * hx, t = (gp[q] + 1) / 2, s = (gp[p] + 1) / 2, w = gw[p] * gw[q] / 4 * hx * hy;
                const L = [1 - s, s], dL = [-1 / hx, 1 / hx], Z = [1 - t, t], dZ = [-1 / hy, 1 / hy];
                for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
                    const ax = a & 1, az = a >> 1, bx = b & 1, bz = b >> 1;
                    const Na = L[ax] * Z[az], Nb = L[bx] * Z[bz];
                    const ca = dL[ax] * Z[az] + Na / r, cb = dL[bx] * Z[bz] + Nb / r;
                    K[a * 4 + b] += w * r * (ca * cb + L[ax] * dZ[az] * L[bx] * dZ[bz]);
                }
            }
            return K;
        }
        const sx = d.axi ? Sr(ra, rb) : S1(hx), mx = d.axi ? Mr(ra, rb) : M1(hx), sy = S1(hy), my = M1(hy);
        for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
            const ix = 2 * (a & 1) + (b & 1), iy = 2 * (a >> 1) + (b >> 1);
            K[a * 4 + b] = sx[ix] * my[iy] + mx[ix] * sy[iy];
        }
        return K;
    }

    function noLocal(d, i, j, k, a) { return d.nd === 3 ? (i + (a & 1)) + d.NX * ((j + ((a >> 1) & 1)) + d.NY * (k + (a >> 2))) : (i + (a & 1)) + d.NX * (j + (a >> 1)); }

    function montarEstencil(g, d, cRe, cIm, op) {
        const { nd, NX, S, N, nx, ny, nz } = d, nl = nd === 3 ? 8 : 4;
        const Are = new Float64Array(N * S), Aim = cIm ? new Float64Array(N * S) : null;
        const sIdx = new Int32Array(nl * nl);
        for (let a = 0; a < nl; a++) for (let b = 0; b < nl; b++) {
            const dx = (b & 1) - (a & 1), dy = ((b >> 1) & 1) - ((a >> 1) & 1), dz = nd === 3 ? (b >> 2) - (a >> 2) : 0;
            sIdx[a * nl + b] = (dx + 1) + 3 * (dy + 1) + (nd === 3 ? 9 * (dz + 1) : 0);
        }
        let cache = null, chave = '';
        for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const c = i + nx * (j + ny * k), cr = cRe[c], ci = cIm ? cIm[c] : 0;
            if (cr === 0 && ci === 0) continue;
            const hx = g.xs[i + 1] - g.xs[i], hy = g.ys[j + 1] - g.ys[j], hz = nd === 3 ? g.zs[k + 1] - g.zs[k] : 0;
            const ch = hx + ',' + hy + ',' + hz + (d.axi ? ',' + i : '');
            if (ch !== chave) { cache = matElem(d, hx, hy, hz, g.xs[i], g.xs[i + 1], op); chave = ch; }
            for (let a = 0; a < nl; a++) {
                const na = noLocal(d, i, j, k, a), base = na * S;
                for (let b = 0; b < nl; b++) {
                    const v = cache[a * nl + b], s = base + sIdx[a * nl + b];
                    Are[s] += cr * v; if (Aim) Aim[s] += ci * v;
                }
            }
        }
        return { Are, Aim };
    }

    /* y = A x (vetores com folga B) */
    function matvec(A, d, x, y) {
        const { S, N, B, offs } = d;
        for (let n = 0; n < N; n++) {
            let s = 0; const base = n * S, ix = B + n;
            for (let t = 0; t < S; t++) s += A[base + t] * x[ix + offs[t]];
            y[ix] = s;
        }
    }
    function matvecC(Ar, Ai, d, xr, xi, yr, yi) {
        const { S, N, B, offs } = d;
        for (let n = 0; n < N; n++) {
            let sr = 0, si = 0; const base = n * S, ix = B + n;
            for (let t = 0; t < S; t++) {
                const ar = Ar[base + t], ai = Ai[base + t], o = ix + offs[t], vr = xr[o], vi = xi[o];
                sr += ar * vr - ai * vi; si += ar * vi + ai * vr;
            }
            yr[ix] = sr; yi[ix] = si;
        }
    }

    function vetor(d) { return new Float64Array(d.N + 2 * d.B); }

    /** Gradiente conjugado (real, Jacobi). x (com folga) já traz os valores de Dirichlet; b é a fonte (com folga). */
    function pcg(A, d, dir, b, x, opc) {
        const { N, B, S } = d, tol = opc.tol || 1e-9, maxit = opc.maxit || 20000;
        const r = vetor(d), z = vetor(d), p = vetor(d), q = vetor(d), dinv = new Float64Array(N);
        const ctr = (S - 1) / 2;
        for (let n = 0; n < N; n++) dinv[n] = dir[n] ? 0 : 1 / (A[n * S + ctr] || 1);
        matvec(A, d, x, q);
        let nb = 0;
        for (let n = 0; n < N; n++) { const i = B + n; r[i] = dir[n] ? 0 : b[i] - q[i]; nb += dir[n] ? 0 : b[i] * b[i]; }
        let nr0 = 0; for (let n = 0; n < N; n++) nr0 += r[B + n] * r[B + n];
        const ref = Math.sqrt(Math.max(nb, nr0)) || 1;
        for (let n = 0; n < N; n++) { const i = B + n; z[i] = r[i] * dinv[n]; p[i] = z[i]; }
        let rz = 0; for (let n = 0; n < N; n++) rz += r[B + n] * z[B + n];
        let it = 0, res = Math.sqrt(nr0) / ref;
        for (; it < maxit && res > tol; it++) {
            matvec(A, d, p, q);
            let pq = 0; for (let n = 0; n < N; n++) { const i = B + n; if (dir[n]) q[i] = 0; pq += p[i] * q[i]; }
            if (pq === 0) break;
            const al = rz / pq; let nr = 0;
            for (let n = 0; n < N; n++) { const i = B + n; x[i] += al * p[i]; r[i] -= al * q[i]; nr += r[i] * r[i]; }
            res = Math.sqrt(nr) / ref;
            let rzn = 0; for (let n = 0; n < N; n++) { const i = B + n; z[i] = r[i] * dinv[n]; rzn += r[i] * z[i]; }
            const be = rzn / rz; rz = rzn;
            for (let n = 0; n < N; n++) { const i = B + n; p[i] = z[i] + be * p[i]; }
            if (opc.progresso && it % 50 === 0) opc.progresso(it, res);
        }
        return { iter: it, residuo: res };
    }

    /** COCG (complexo simétrico, Jacobi). */
    function cocg(Ar, Ai, d, dir, br, bi, xr, xi, opc) {
        const { N, B, S } = d, tol = opc.tol || 1e-9, maxit = opc.maxit || 20000, ctr = (S - 1) / 2;
        const rr = vetor(d), ri = vetor(d), zr = vetor(d), zi = vetor(d), pr = vetor(d), pi = vetor(d), qr = vetor(d), qi = vetor(d);
        const dr = new Float64Array(N), di = new Float64Array(N);
        for (let n = 0; n < N; n++) { if (dir[n]) continue; const a = Ar[n * S + ctr], c = Ai[n * S + ctr], m = a * a + c * c || 1; dr[n] = a / m; di[n] = -c / m; }
        matvecC(Ar, Ai, d, xr, xi, qr, qi);
        let nb = 0, n0 = 0;
        for (let n = 0; n < N; n++) { const i = B + n; if (dir[n]) { rr[i] = ri[i] = 0; continue; } rr[i] = br[i] - qr[i]; ri[i] = bi[i] - qi[i]; nb += br[i] * br[i] + bi[i] * bi[i]; n0 += rr[i] * rr[i] + ri[i] * ri[i]; }
        const ref = Math.sqrt(Math.max(nb, n0)) || 1;
        let rhoR = 0, rhoI = 0;
        for (let n = 0; n < N; n++) {
            const i = B + n; zr[i] = rr[i] * dr[n] - ri[i] * di[n]; zi[i] = rr[i] * di[n] + ri[i] * dr[n]; pr[i] = zr[i]; pi[i] = zi[i];
            rhoR += rr[i] * zr[i] - ri[i] * zi[i]; rhoI += rr[i] * zi[i] + ri[i] * zr[i];
        }
        let it = 0, res = Math.sqrt(n0) / ref;
        for (; it < maxit && res > tol; it++) {
            matvecC(Ar, Ai, d, pr, pi, qr, qi);
            let sR = 0, sI = 0;
            for (let n = 0; n < N; n++) { const i = B + n; if (dir[n]) { qr[i] = qi[i] = 0; continue; } sR += pr[i] * qr[i] - pi[i] * qi[i]; sI += pr[i] * qi[i] + pi[i] * qr[i]; }
            const m = sR * sR + sI * sI; if (m === 0) break;
            const aR = (rhoR * sR + rhoI * sI) / m, aI = (rhoI * sR - rhoR * sI) / m;
            let nr = 0;
            for (let n = 0; n < N; n++) {
                const i = B + n;
                xr[i] += aR * pr[i] - aI * pi[i]; xi[i] += aR * pi[i] + aI * pr[i];
                rr[i] -= aR * qr[i] - aI * qi[i]; ri[i] -= aR * qi[i] + aI * qr[i];
                nr += rr[i] * rr[i] + ri[i] * ri[i];
            }
            res = Math.sqrt(nr) / ref;
            let nR = 0, nI = 0;
            for (let n = 0; n < N; n++) {
                const i = B + n; zr[i] = rr[i] * dr[n] - ri[i] * di[n]; zi[i] = rr[i] * di[n] + ri[i] * dr[n];
                nR += rr[i] * zr[i] - ri[i] * zi[i]; nI += rr[i] * zi[i] + ri[i] * zr[i];
            }
            const mm = rhoR * rhoR + rhoI * rhoI || 1e-300;
            const bR = (nR * rhoR + nI * rhoI) / mm, bI = (nI * rhoR - nR * rhoI) / mm;
            rhoR = nR; rhoI = nI;
            for (let n = 0; n < N; n++) {
                const i = B + n, a = pr[i], c = pi[i];
                pr[i] = zr[i] + bR * a - bI * c; pi[i] = zi[i] + bR * c + bI * a;
            }
            if (opc.progresso && it % 50 === 0) opc.progresso(it, res);
        }
        return { iter: it, residuo: res };
    }

    /* =================== utilidades de célula =================== */
    function percorrer(d, g, cb) {
        const { nd, nx, ny, nz } = d;
        for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const hx = g.xs[i + 1] - g.xs[i], hy = g.ys[j + 1] - g.ys[j], hz = nd === 3 ? g.zs[k + 1] - g.zs[k] : 1;
            cb(i + nx * (j + ny * k), i, j, k, hx, hy, hz);
        }
    }
    /* gradiente no centro da célula de um campo nodal (vetor sem folga) */
    function gradCel(d, f, i, j, k, hx, hy, hz, out) {
        if (d.nd === 3) {
            let gx = 0, gy = 0, gz = 0, m = 0;
            for (let a = 0; a < 8; a++) {
                const v = f[noLocal(d, i, j, k, a)];
                gx += (a & 1 ? 1 : -1) * v; gy += ((a >> 1) & 1 ? 1 : -1) * v; gz += (a >> 2 ? 1 : -1) * v; m += v;
            }
            out[0] = gx / (4 * hx); out[1] = gy / (4 * hy); out[2] = gz / (4 * hz); out[3] = m / 8;
        } else {
            let gx = 0, gy = 0, m = 0;
            for (let a = 0; a < 4; a++) { const v = f[noLocal(d, i, j, k, a)]; gx += (a & 1 ? 1 : -1) * v; gy += (a >> 1 ? 1 : -1) * v; m += v; }
            out[0] = gx / (2 * hx); out[1] = gy / (2 * hy); out[2] = 0; out[3] = m / 4;
        }
    }
    function volCel(d, g, i, hx, hy, hz, prof) {
        if (d.nd === 3) return hx * hy * hz;
        if (d.axi) return 2 * PI * (g.xs[i] + hx / 2) * hx * hy;
        return hx * hy * prof;
    }
    function semFolga(d, v) { return v.slice(d.B, d.B + d.N); }

    /** Força e torque pela camada em volta do corpo: F_i = −∫ T_ij ∂_j g dV. T(cel) recebe o tensor (3×3 ou 2×2). */
    function forcaCamada(d, g, gnod, tensor, prof, centro, eixos) {
        const F = [0, 0, 0]; let tau = 0, cont = 0; const gr = [0, 0, 0, 0];
        percorrer(d, g, (c, i, j, k, hx, hy, hz) => {
            gradCel(d, gnod, i, j, k, hx, hy, hz, gr);
            if (gr[0] === 0 && gr[1] === 0 && gr[2] === 0) return;
            const T = tensor(c), v = volCel(d, g, i, hx, hy, hz, prof), nd = d.nd;
            cont++;
            const f = [0, 0, 0];
            for (let a = 0; a < nd; a++) for (let b = 0; b < nd; b++) f[a] -= T[a * nd + b] * gr[b] * v;
            for (let a = 0; a < 3; a++) F[a] += f[a];
            if (nd === 2 && !d.axi && centro) {
                const u = (g.xs[i] + hx / 2) - centro[0], w = (g.ys[j] + hy / 2) - centro[1];
                tau += u * f[1] - w * f[0];
            }
        });
        return { F, tau, elementos: cont };
    }

    /* =================== ELÉTRICO =================== */
    function resolverEletrico(P, opc) {
        const g = P.grade, d = dimsGrade(g), ac = !!P.kIm;
        const est = montarEstencil(g, d, P.kRe, P.kIm, 'lap');
        const xr = vetor(d), xi = vetor(d), br = vetor(d), bi = vetor(d);
        for (let n = 0; n < d.N; n++) if (P.dir[n]) { xr[d.B + n] = P.vRe[n]; xi[d.B + n] = P.vIm[n]; }
        if (opc.chute && opc.chute.length === d.N * 2) for (let n = 0; n < d.N; n++) if (!P.dir[n]) { xr[d.B + n] = opc.chute[n]; xi[d.B + n] = opc.chute[d.N + n]; }
        let conv;
        if (ac) conv = cocg(est.Are, est.Aim, d, P.dir, br, bi, xr, xi, opc);
        else conv = pcg(est.Are, d, P.dir, br, xr, opc);
        // correntes / cargas pelos resíduos nos nós de eletrodo
        const qr = vetor(d), qi = vetor(d);
        if (ac) matvecC(est.Are, est.Aim, d, xr, xi, qr, qi); else matvec(est.Are, d, xr, qr);
        const fator = d.axi ? 2 * PI : (d.nd === 2 ? P.profundidade : 1);
        const I = P.eletrodos.map(() => [0, 0]);
        for (let n = 0; n < d.N; n++) { const e = P.eletNo[n]; if (e >= 0) { I[e][0] += qr[d.B + n] * fator; I[e][1] += qi[d.B + n] * fator; } }
        // campos nas células
        const nc = P.kRe.length, nd = d.nd, Er = new Float64Array(nc * 3), Ei = new Float64Array(nc * 3);
        const fr = semFolga(d, xr), fi = semFolga(d, xi), gr = [0, 0, 0, 0], gi = [0, 0, 0, 0];
        const nreg = P.regioes.length + 1, W = new Float64Array(nreg), Pd = new Float64Array(nreg), Vol = new Float64Array(nreg), Emax = new Float64Array(nreg), Esum = new Float64Array(nreg);
        let Wt = 0, Pt = 0, EmaxT = 0;
        const k = P.modo === 'ac' ? 0.25 : 0.5;     // energia média (fasor de pico) ou estática
        percorrer(d, g, (c, i, j, kk, hx, hy, hz) => {
            gradCel(d, fr, i, j, kk, hx, hy, hz, gr);
            if (ac) gradCel(d, fi, i, j, kk, hx, hy, hz, gi);
            for (let a = 0; a < 3; a++) { Er[3 * c + a] = -gr[a]; Ei[3 * c + a] = ac ? -gi[a] : 0; }
            const E2 = gr[0] * gr[0] + gr[1] * gr[1] + gr[2] * gr[2] + (ac ? gi[0] * gi[0] + gi[1] * gi[1] + gi[2] * gi[2] : 0);
            const v = volCel(d, g, i, hx, hy, hz, P.profundidade), r = P.regiao[c] + 1;
            const w = k * E0 * P.epsR[c] * E2 * v, p = (P.modo === 'dc' ? 1 : 0.5) * P.sigEf[c] * E2 * v;
            W[r] += w; Pd[r] += p; Vol[r] += v; Wt += w; Pt += p;
            const Em = Math.sqrt(E2); Esum[r] += Em * v; if (Em > Emax[r]) Emax[r] = Em; if (Em > EmaxT) EmaxT = Em;
        });
        const regs = [];
        for (let r = 0; r < nreg; r++) if (Vol[r] > 0) regs.push({ nome: r === 0 ? 'Meio externo (' + P.fundo + ')' : P.regioes[r - 1].nome + ' — ' + P.regioes[r - 1].material,
            volume: Vol[r], energia: W[r], potencia: Pd[r], Emedio: Esum[r] / Vol[r], Emax: Emax[r] });
        // grandezas do par de terminais
        const ex = P.eletrodos.map((e, i) => i).filter(i => !P.eletrodos[i].terra && P.eletrodos[i].V !== 0);
        const res = { modo: P.modo, f: P.f, iter: conv.iter, residuo: conv.residuo, eletrodos: P.eletrodos.map((e, i) => Object.assign({}, e, { I: I[i] })),
                      energia: Wt, potencia: Pt, Emax: EmaxT, regioes: regs, nos: d.N, celulas: nc };
        if (ex.length >= 1) {
            const e0 = P.eletrodos[ex[0]], V = [e0.V * Math.cos(e0.fase), e0.V * Math.sin(e0.fase)];
            let It = [0, 0]; for (const i of ex) { It[0] += I[i][0]; It[1] += I[i][1]; }
            if (P.modo === 'eletrostatico') { res.C = It[0] / e0.V; res.Cenergia = 2 * Wt / (e0.V * e0.V); res.Q = It[0]; }
            else if (P.modo === 'dc') { res.G = It[0] / e0.V; res.R = e0.V / It[0]; res.I = It[0]; }
            else {
                const m = V[0] * V[0] + V[1] * V[1], Y = [(It[0] * V[0] + It[1] * V[1]) / m, (It[1] * V[0] - It[0] * V[1]) / m];
                const w = P.omega, my = Y[0] * Y[0] + Y[1] * Y[1];
                res.Y = Y; res.G = Y[0]; res.C = Y[1] / w; res.Z = [Y[0] / my, -Y[1] / my]; res.Zmod = 1 / Math.sqrt(my);
                res.Zfase = Math.atan2(-Y[1], Y[0]) * 180 / PI; res.tand = Y[1] !== 0 ? Y[0] / Y[1] : Infinity; res.I = Math.hypot(It[0], It[1]);
                res.Rp = Y[0] > 0 ? 1 / Y[0] : Infinity;
            }
        }
        if (P.forca) {
            const st = P.modo === 'ac' ? 0.5 : 1;
            const tensor = (c) => {
                const e = E0 * P.epsR[c], T = new Array(nd * nd), Ec = [Er[3 * c], Er[3 * c + 1], Er[3 * c + 2]], Eq = [Ei[3 * c], Ei[3 * c + 1], Ei[3 * c + 2]];
                let E2 = 0; for (let a = 0; a < nd; a++) E2 += Ec[a] * Ec[a] + Eq[a] * Eq[a];
                for (let a = 0; a < nd; a++) for (let b = 0; b < nd; b++) T[a * nd + b] = st * e * (Ec[a] * Ec[b] + Eq[a] * Eq[b] - (a === b ? 0.5 * E2 : 0));
                return T;
            };
            const fz = forcaCamada(d, g, P.forca.g, tensor, P.profundidade, null);
            res.forca = { F: d.axi ? [0, 0, fz.F[1]] : fz.F, corpo: P.forca.nome, elementos: fz.elementos };
        }
        return { resumo: res, campo: { phiRe: fr, phiIm: ac ? fi : null, Er, Ei: ac ? Ei : null }, solucao: ac ? concat(fr, fi) : concat(fr, new Float64Array(fr.length)) };
    }
    function concat(a, b) { const c = new Float64Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; }

    /* =================== MAGNÉTICO =================== */
    function hBiotSavart(fil, nSeg) {
        // devolve função H(p) (A/m) de todos os filamentos, discretizados em polígonos de área igual ao círculo
        nSeg = nSeg || 40;
        const segs = [];
        const fatorR = Math.sqrt(2 * PI / (nSeg * Math.sin(2 * PI / nSeg)));
        for (const f of fil) {
            const R = f.R * fatorR;
            for (let s = 0; s < nSeg; s++) {
                const a0 = 2 * PI * s / nSeg, a1 = 2 * PI * (s + 1) / nSeg;
                const A = [0, 1, 2].map(k => f.c[k] + R * (Math.cos(a0) * f.ux[k] + Math.sin(a0) * f.uy[k]));
                const Bp = [0, 1, 2].map(k => f.c[k] + R * (Math.cos(a1) * f.ux[k] + Math.sin(a1) * f.uy[k]));
                segs.push(A[0], A[1], A[2], Bp[0], Bp[1], Bp[2], f.I / (4 * PI), f.gmd * f.gmd);
            }
        }
        const S = new Float64Array(segs), ns = S.length / 8;
        return function (px, py, pz, out) {
            let hx = 0, hy = 0, hz = 0;
            for (let s = 0; s < ns; s++) {
                const o = 8 * s;
                const ax = S[o] - px, ay = S[o + 1] - py, az = S[o + 2] - pz, bx = S[o + 3] - px, by = S[o + 4] - py, bz = S[o + 5] - pz;
                const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
                const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
                const den = la * lb * (la * lb + ax * bx + ay * by + az * bz) + S[o + 7] * la * lb;
                if (den < 1e-40) continue;
                const k = S[o + 6] * (la + lb) / den;
                hx += k * cx; hy += k * cy; hz += k * cz;
            }
            out[0] = hx; out[1] = hy; out[2] = hz;
        };
    }
    function elipticas(k) {
        let a = 1, b = Math.sqrt(Math.max(0, 1 - k * k)), soma = k * k / 2, pot = 0.5;
        for (let i = 0; i < 30; i++) { const an = (a + b) / 2, bn = Math.sqrt(a * b), cn = (a - b) / 2; pot *= 2; soma += pot * cn * cn; a = an; b = bn; if (Math.abs(cn) < 1e-16) break; }
        const K = PI / (2 * a); return { K, E: K * (1 - soma) };
    }
    /** Indutância mútua entre dois filamentos circulares (H). */
    function mutua(f1, f2) {
        const dc = [f2.c[0] - f1.c[0], f2.c[1] - f1.c[1], f2.c[2] - f1.c[2]];
        const cosn = f1.n[0] * f2.n[0] + f1.n[1] * f2.n[1] + f1.n[2] * f2.n[2];
        const ax = dc[0] * f1.n[0] + dc[1] * f1.n[1] + dc[2] * f1.n[2];
        const perp = Math.hypot(dc[0] - ax * f1.n[0], dc[1] - ax * f1.n[1], dc[2] - ax * f1.n[2]);
        if (Math.abs(Math.abs(cosn) - 1) < 1e-9 && perp < 1e-9 * (f1.R + f2.R)) {
            if (Math.abs(ax) < 1e-12 && Math.abs(f1.R - f2.R) < 1e-12) return MU0 * f1.R * (Math.log(8 * f1.R / f1.gmd) - 2);
            const k2 = 4 * f1.R * f2.R / ((f1.R + f2.R) * (f1.R + f2.R) + ax * ax), k = Math.sqrt(Math.min(k2, 1 - 1e-15)), e = elipticas(k);
            return Math.sign(cosn) * MU0 * Math.sqrt(f1.R * f2.R) * ((2 / k - k) * e.K - 2 / k * e.E);
        }
        // fórmula de Neumann numérica
        const n = 36; let s = 0;
        for (let a = 0; a < n; a++) {
            const ta = 2 * PI * (a + 0.5) / n, pa = [0, 1, 2].map(q => f1.c[q] + f1.R * (Math.cos(ta) * f1.ux[q] + Math.sin(ta) * f1.uy[q]));
            const da = [0, 1, 2].map(q => f1.R * 2 * PI / n * (-Math.sin(ta) * f1.ux[q] + Math.cos(ta) * f1.uy[q]));
            for (let b = 0; b < n; b++) {
                const tb = 2 * PI * (b + 0.5) / n, pb = [0, 1, 2].map(q => f2.c[q] + f2.R * (Math.cos(tb) * f2.ux[q] + Math.sin(tb) * f2.uy[q]));
                const db = [0, 1, 2].map(q => f2.R * 2 * PI / n * (-Math.sin(tb) * f2.ux[q] + Math.cos(tb) * f2.uy[q]));
                const r = Math.max(Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]), 0.5 * (f1.gmd + f2.gmd));
                s += (da[0] * db[0] + da[1] * db[1] + da[2] * db[2]) / r;
            }
        }
        return MU0 / (4 * PI) * s;
    }

    function resolverMagnetico(P, opc) {
        if (P.grade.dim === '3d') return magnetico3D(P, opc);
        return magnetico2D(P, opc);
    }

    function magnetico3D(P, opc) {
        const g = P.grade, d = dimsGrade(g), nc = P.mu.length;
        const H = hBiotSavart(P.filamentos, 40), Hs = new Float64Array(nc * 3), tmp = [0, 0, 0];
        let cont = 0;
        percorrer(d, g, (c, i, j, k, hx, hy, hz) => {
            H(g.xs[i] + hx / 2, g.ys[j] + hy / 2, g.zs[k] + hz / 2, tmp);
            Hs[3 * c] = tmp[0]; Hs[3 * c + 1] = tmp[1]; Hs[3 * c + 2] = tmp[2];
            if (opc.progresso && ++cont % 20000 === 0) opc.progresso(0, 1, 'Biot–Savart ' + Math.round(100 * cont / nc) + '%');
        });
        const est = montarEstencil(g, d, P.mu, null, 'lap');
        const b = vetor(d), x = vetor(d);
        percorrer(d, g, (c, i, j, k, hx, hy, hz) => {
            const dm = P.mu[c] - MU0;
            const sx = dm * Hs[3 * c] + P.Br[3 * c], sy = dm * Hs[3 * c + 1] + P.Br[3 * c + 1], sz = dm * Hs[3 * c + 2] + P.Br[3 * c + 2];
            if (sx === 0 && sy === 0 && sz === 0) return;
            for (let a = 0; a < 8; a++) {
                const n = noLocal(d, i, j, k, a);
                b[d.B + n] += sx * (a & 1 ? 1 : -1) * hy * hz / 4 + sy * ((a >> 1) & 1 ? 1 : -1) * hx * hz / 4 + sz * (a >> 2 ? 1 : -1) * hx * hy / 4;
            }
        });
        const conv = pcg(est.Are, d, P.dir, b, x, opc);
        const psi = semFolga(d, x), Bc = new Float64Array(nc * 3), Hc = new Float64Array(nc * 3), gr = [0, 0, 0, 0];
        const nreg = P.regioes.length + 1, Bmax = new Float64Array(nreg), Bsum = new Float64Array(nreg), Vol = new Float64Array(nreg);
        let Wdif = 0, BmaxT = 0;
        percorrer(d, g, (c, i, j, k, hx, hy, hz) => {
            gradCel(d, psi, i, j, k, hx, hy, hz, gr);
            let H2 = 0, Hs2 = 0, B2 = 0;
            for (let a = 0; a < 3; a++) {
                const h = Hs[3 * c + a] - gr[a], bb = P.mu[c] * h + P.Br[3 * c + a];
                Hc[3 * c + a] = h; Bc[3 * c + a] = bb; H2 += h * h; Hs2 += Hs[3 * c + a] * Hs[3 * c + a]; B2 += bb * bb;
            }
            const v = hx * hy * hz, r = P.regiao[c] + 1, Bm = Math.sqrt(B2);
            Wdif += 0.5 * (P.mu[c] * H2 - MU0 * Hs2) * v;
            Vol[r] += v; Bsum[r] += Bm * v; if (Bm > Bmax[r]) Bmax[r] = Bm; if (Bm > BmaxT) BmaxT = Bm;
        });
        // energia no ar (exata pelos filamentos) + diferença no domínio
        let Wair = 0; const F = P.filamentosEnergia && P.filamentosEnergia.length ? P.filamentosEnergia : P.filamentos;
        for (let a = 0; a < F.length; a++) for (let c = a; c < F.length; c++) { const m = mutua(F[a], F[c]); Wair += (a === c ? 0.5 : 1) * F[a].I * F[c].I * m; }
        const res = { iter: conv.iter, residuo: conv.residuo, Bmax: BmaxT, nos: d.N, celulas: nc, regioes: regsMag(P, Vol, Bsum, Bmax) };
        if (!P.temIma) {
            res.energia = Wair + Wdif;
            if (P.bobinas.length === 1 && P.bobinas[0].I) { res.L = 2 * res.energia / (P.bobinas[0].I * P.bobinas[0].I); res.Lar = 2 * Wair / (P.bobinas[0].I * P.bobinas[0].I); }
        }
        if (P.forca) {
            const tensor = (c) => {
                const T = new Array(9), nu = 1 / P.mu[c], Bv = [Bc[3 * c], Bc[3 * c + 1], Bc[3 * c + 2]], B2 = Bv[0] * Bv[0] + Bv[1] * Bv[1] + Bv[2] * Bv[2];
                for (let a = 0; a < 3; a++) for (let q = 0; q < 3; q++) T[3 * a + q] = nu * (Bv[a] * Bv[q] - (a === q ? 0.5 * B2 : 0));
                return T;
            };
            const fz = forcaCamada(d, g, P.forca.g, tensor, 1, null);
            res.forca = { F: fz.F, corpo: P.forca.nome, elementos: fz.elementos, alerta: camadaEmFerro(d, g, P) };
        }
        return { resumo: res, campo: { psi, B: Bc, H: Hc } };
    }

    function camadaEmFerro(d, g, P) {
        let ferro = 0, tot = 0; const gr = [0, 0, 0, 0];
        percorrer(d, g, (c, i, j, k, hx, hy, hz) => {
            gradCel(d, P.forca.g, i, j, k, hx, hy, hz, gr);
            if (gr[0] || gr[1] || gr[2]) { tot++; if (P.mu[c] > 1.5 * MU0) ferro++; }
        });
        return tot && ferro / tot > 0.05 ? 'A camada de cálculo da força cruza material magnético (' + Math.round(100 * ferro / tot) + '%): aumente a folga ou refine a malha.' : '';
    }
    function regsMag(P, Vol, Bsum, Bmax) {
        const o = [];
        for (let r = 0; r < Vol.length; r++) if (Vol[r] > 0) o.push({ nome: r === 0 ? 'Meio externo (' + P.fundo + ')' : P.regioes[r - 1].nome + ' — ' + P.regioes[r - 1].material, volume: Vol[r], Bmedio: Bsum[r] / Vol[r], Bmax: Bmax[r] });
        return o;
    }

    function magnetico2D(P, opc) {
        const g = P.grade, d = dimsGrade(g), nc = P.nu.length, axi = d.axi;
        const est = montarEstencil(g, d, P.nu, null, axi ? 'axiA' : 'lap');
        const b = vetor(d), x = vetor(d);
        percorrer(d, g, (c, i, j, k, hx, hy) => {
            const J = P.J ? P.J[c] : 0, bx = P.Br[2 * c], by = P.Br[2 * c + 1], nu = P.nu[c];
            if (!J && !bx && !by) return;
            const ra = g.xs[i], rb = g.xs[i + 1];
            for (let a = 0; a < 4; a++) {
                const ax = a & 1, ay = a >> 1, sx = ax ? 1 : -1, sy = ay ? 1 : -1, n = noLocal(d, i, j, 0, a);
                let v;
                if (axi) {
                    const ir = ax ? hx * (ra + 2 * rb) / 6 : hx * (2 * ra + rb) / 6;     // ∫ L_a r dr
                    v = J * ir * hy / 2 + nu * (-bx * sy * ir + by * (ax ? rb : -ra) * hy / 2);
                } else {
                    v = J * hx * hy / 4 + nu * (bx * sy * hx / 2 - by * sx * hy / 2);
                }
                b[d.B + n] += v;
            }
        });
        const conv = pcg(est.Are, d, P.dir, b, x, opc);
        const A = semFolga(d, x), Bc = new Float64Array(nc * 2), gr = [0, 0, 0, 0];
        const nreg = P.regioes.length + 1, Bmax = new Float64Array(nreg), Bsum = new Float64Array(nreg), Vol = new Float64Array(nreg);
        let W = 0, BmaxT = 0;
        const intA = new Float64Array(P.regioes.length);
        percorrer(d, g, (c, i, j, k, hx, hy) => {
            gradCel(d, A, i, j, 0, hx, hy, 1, gr);
            let br, bz;
            if (axi) { const rc = g.xs[i] + hx / 2; br = -gr[1]; bz = gr[0] + gr[3] / rc; }
            else { br = gr[1]; bz = -gr[0]; }
            Bc[2 * c] = br; Bc[2 * c + 1] = bz;
            const B2 = br * br + bz * bz, v = volCel(d, g, i, hx, hy, 1, P.profundidade), r = P.regiao[c] + 1, Bm = Math.sqrt(B2);
            W += 0.5 * P.nu[c] * B2 * v;
            Vol[r] += v; Bsum[r] += Bm * v; if (Bm > Bmax[r]) Bmax[r] = Bm; if (Bm > BmaxT) BmaxT = Bm;
            if (P.condCel && P.condCel[c] >= 0) intA[P.condCel[c]] += gr[3] * hx * hy;
        });
        const res = { iter: conv.iter, residuo: conv.residuo, Bmax: BmaxT, nos: d.N, celulas: nc, regioes: regsMag(P, Vol, Bsum, Bmax), axi };
        if (!P.temIma) {
            res.energia = W;
            const fontes = axi ? P.bobinas : [];
            if (fontes.length === 1 && fontes[0].I) res.L = 2 * W / (fontes[0].I * fontes[0].I);
        }
        if (P.condutores && P.condutores.length) {
            const fases = {};
            res.condutores = P.condutores.map(cd => {
                const ac = cd.area > 0 ? cd.area : 1e-30, lam = intA[cd.idx] / ac * P.profundidade;   // Wb por espira
                if (cd.fase) { const f = cd.fase.replace('-', ''), s = cd.fase[0] === '-' ? -1 : 1; fases[f] = (fases[f] || 0) + s * (cd.Nr || 1) * lam; }
                return { nome: cd.nome, I: cd.I, fluxoEspira: lam };
            });
            res.fluxoFase = fases;
        }
        if (P.forca) {
            const tensor = (c) => {
                const nu = MU0 ? 1 / MU0 : 0, bx = Bc[2 * c], by = Bc[2 * c + 1], B2 = bx * bx + by * by, nl = P.nu[c];
                return [nl * (bx * bx - 0.5 * B2), nl * bx * by, nl * bx * by, nl * (by * by - 0.5 * B2)];
            };
            const fz = forcaCamada(d, g, P.forca.g, tensor, P.profundidade, axi ? null : [P.forca.centro[P.grade.eixosIdx[0]], P.forca.centro[P.grade.eixosIdx[1]]]);
            res.forca = { F: axi ? [0, 0, fz.F[1]] : fz.F, torque: axi ? 0 : fz.tau, corpo: P.forca.nome, elementos: fz.elementos, alerta: camadaEmFerro(d, g, { forca: P.forca, mu: P.nu.map(v => 1 / v) }) };
        }
        return { resumo: res, campo: { A, B: Bc } };
    }

    /* =================== ONDAS NO TEMPO =================== */
    function sinal(on, t) {
        const fc = on.fc, A = on.amplitude != null ? on.amplitude : 1;
        switch (on.forma) {
            case 'cw': { const rampa = 3 / fc, w = t < rampa ? 0.5 - 0.5 * Math.cos(PI * t / rampa) : 1; return A * w * Math.sin(2 * PI * fc * t); }
            case 'burst': { const n = Math.max(1, on.ciclos || 5), T = n / fc; if (t < 0 || t > T) return 0; return A * Math.sin(2 * PI * fc * t) * (0.5 - 0.5 * Math.cos(2 * PI * t / T)); }
            case 'quadrada': {
                const n = Math.max(1, on.ciclos || 5), T = n / fc; if (t < 0 || t > T) return 0;
                const nh = Math.max(1, on.harmonicas || 7); let s = 0;
                for (let h = 1; h <= nh; h += 2) s += Math.sin(2 * PI * h * fc * t) / h * (Math.sin(PI * h / (nh + 2)) / (PI * h / (nh + 2)));
                const borda = Math.min(1, t / (0.5 / fc), (T - t) / (0.5 / fc));
                return A * 4 / PI * s * Math.max(0, borda);
            }
            case 'chirp': {
                const f1 = on.fc, f2 = on.f2 || 2 * on.fc, T = on.duracao || 20 / f1; if (t < 0 || t > T) return 0;
                const k = (f2 - f1) / T, w = Math.min(1, t / (0.1 * T), (T - t) / (0.1 * T));
                return A * Math.sin(2 * PI * (f1 * t + 0.5 * k * t * t)) * (0.5 - 0.5 * Math.cos(PI * Math.max(0, w)));
            }
            default: {
                const B = Math.max(0.05, on.bw || 0.6) * fc, sf = B / 2.355, st = 1 / (2 * PI * sf), t0 = 4 * st;
                return A * Math.exp(-0.5 * Math.pow((t - t0) / st, 2)) * Math.sin(2 * PI * fc * (t - t0));
            }
        }
    }
    function duracaoSinal(on) {
        switch (on.forma) {
            case 'burst': case 'quadrada': return Math.max(1, on.ciclos || 5) / on.fc;
            case 'chirp': return on.duracao || 20 / on.fc;
            case 'cw': return Infinity;
            default: { const B = Math.max(0.05, on.bw || 0.6) * on.fc, st = 1 / (2 * PI * B / 2.355); return 8 * st; }
        }
    }

    function resolverOndas(P, opc) {
        if (P.dim === '3d') return ondas3D(P, opc);
        return ondas2D(P, opc);
    }

    /* coeficientes dos nós (E/p) e da camada absorvente */
    function prepararOndas(P, dimN) {
        const { NX, NY, NZ, NL, h, tabela, idxBg, reg } = P;
        const NN = NX * NY * NZ;
        let vmax = 0; for (const t of tabela) if (!t.pec) vmax = Math.max(vmax, 1 / Math.sqrt(t.eps * t.mu));
        const dt = 0.97 * h / (vmax * Math.sqrt(dimN));
        let vminMeio = Infinity; for (const t of tabela) if (!t.pec) vminMeio = Math.min(vminMeio, t.v);
        // taxa de absorção na camada (1/s), graduação cúbica
        const smax = 11.5 * vmax * 4 / (2 * Math.max(NL, 1) * h);
        const dist = (i, n) => NL ? Math.max(0, NL - i, i - (n - 1 - NL)) / NL : 0;
        const sNo = new Float32Array(NN);
        for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
            const dd = Math.max(dist(i, NX), dist(j, NY), NZ > 1 ? dist(k, NZ) : 0);
            sNo[i + NX * (j + NY * k)] = dd > 0 ? smax * dd * dd * dd : 0;
        }
        const par = (n) => tabela[reg[n] < 0 ? idxBg : reg[n]];
        return { NN, dt, vmax, vminMeio, sNo, par };
    }

    function ondas2D(P, opc) {
        const { NX, NY, h, tabela } = P, pr = prepararOndas(P, 2), { NN, dt, sNo, par } = pr;
        const on = P.onda, tr = P.transdutor, acust = P.tipo === 'acustica';
        // coeficientes de E (nó)
        const ca = new Float32Array(NN), cb = new Float32Array(NN), cj = new Float32Array(NN), aj = new Float32Array(NN), bj = new Float32Array(NN);
        const sigReal = new Float32Array(NN), pecNo = new Uint8Array(NN);
        let disp = false;
        for (let n = 0; n < NN; n++) {
            const t = par(n), s = sNo[n];
            if (t.pec) { pecNo[n] = 1; continue; }
            const sig = t.sig + t.eps * s, al = t.dEps ? (2 * t.tau - dt) / (2 * t.tau + dt) : 0, be = t.dEps ? 2 * t.dEps / (2 * t.tau + dt) : 0;
            const cB = t.eps / dt + sig / 2 + be / 2, cA = t.eps / dt - sig / 2 + be / 2;
            ca[n] = cA / cB; cb[n] = 1 / (cB * h); cj[n] = 0.5 * (1 + al) / cB; aj[n] = al; bj[n] = be; sigReal[n] = s > 0 ? -1 : t.sig;
            if (be) disp = true;
        }
        // contorno fechado: parede refletora (EM: condutor elétrico; acústica: parede rígida)
        if (!P.aberto && !acust) for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) if (i === 0 || j === 0 || i === NX - 1 || j === NY - 1) pecNo[i + NX * j] = 1;
        // coeficientes de H: Hx em (i, j+½) [índice i + NX j], Hy em (i+½, j) [índice i + NX j]
        const dax = new Float32Array(NN), dbx = new Float32Array(NN), day = new Float32Array(NN), dby = new Float32Array(NN);
        for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
            const n = i + NX * j;
            if (j < NY - 1) { const m = n + NX, mu = (par(n).mu + par(m).mu) / 2, sm = (sNo[n] + sNo[m]) / 2 + (par(n).sigm / par(n).mu + par(m).sigm / par(m).mu) / 2, q = sm * dt / 2; dax[n] = (1 - q) / (1 + q); dbx[n] = dt / mu / (1 + q) / h; }
            if (i < NX - 1) { const m = n + 1, mu = (par(n).mu + par(m).mu) / 2, sm = (sNo[n] + sNo[m]) / 2 + (par(n).sigm / par(n).mu + par(m).sigm / par(m).mu) / 2, q = sm * dt / 2; day[n] = (1 - q) / (1 + q); dby[n] = dt / mu / (1 + q) / h; }
        }
        const Ez = new Float64Array(NN), Hx = new Float64Array(NN), Hy = new Float64Array(NN), Jp = disp ? new Float64Array(NN) : null;
        // duração
        const Lu = (NX - 2 * P.NL) * h, Lv = (NY - 2 * P.NL) * h, diag = Math.hypot(Lu, Lv);
        const dur = duracaoSinal(on), tIda = 2.2 * diag / pr.vminMeio;
        let T = (on.forma === 'cw' ? tIda + 12 / on.fc : tIda + dur) * (on.tempo || 1);
        const maxPassos = opc.maxPassos || 20000;
        let nPassos = Math.ceil(T / dt), cortado = false;
        if (nPassos > maxPassos) { nPassos = maxPassos; cortado = true; }
        // transdutor: elementos na linha; índices de H corrigidos e nó atrás (espalhado)
        const eN = tr.eixoN, sg = tr.sinal, el = tr.elems;
        const ne = el.length, noE = new Int32Array(ne), noH = new Int32Array(ne), noAtras = new Int32Array(ne), w = new Float64Array(ne), atr = new Float64Array(ne);
        // c1 do rotacional: E fora do plano (eixo 2 local), normal a: a = 0 → +1 (H = Hy), a = 1 → −1 (H = Hx)
        const c1 = eN === 0 ? 1 : -1;
        for (let e = 0; e < ne; e++) {
            const [i, j] = el[e].idx; noE[e] = i + NX * j; w[e] = el[e].w; atr[e] = el[e].atraso;
            const off = eN === 0 ? 1 : NX;
            noH[e] = sg > 0 ? noE[e] - off : noE[e];
            noAtras[e] = sg > 0 ? noE[e] - off : noE[e] + off;
        }
        const Hcorr = eN === 0 ? Hy : Hx, dbc = eN === 0 ? dby : dbx;
        const eta = tr.eta, v = tr.v;
        // gravação
        const rec = new Float32Array(ne * nPassos), sIn = new Float32Array(nPassos);
        const rcpt = (P.receptores || []).map(r => ({ nome: r.nome, n: r.idx[0] + NX * r.idx[1], s: new Float32Array(nPassos) }));
        const env = new Float32Array(NN);
        const passoSnap = Math.max(1, Math.round(nPassos / 80)), est = Math.max(1, Math.ceil(Math.max(NX, NY) / 360));
        const SX = Math.ceil(NX / est), SY = Math.ceil(NY / est), quadros = [];
        const nreg = tabela.length, Eabs = new Float64Array(nreg + 1);
        let Einj = 0, Eret = 0;
        const reg = P.reg, idxBg = P.idxBg, area = h * h;
        for (let it = 0; it < nPassos; it++) {
            const tn = it * dt;
            // H
            for (let j = 0; j < NY - 1; j++) { const o = NX * j; for (let i = 0; i < NX; i++) { const n = o + i; Hx[n] = dax[n] * Hx[n] - dbx[n] * (Ez[n + NX] - Ez[n]); } }
            for (let j = 0; j < NY; j++) { const o = NX * j; for (let i = 0; i < NX - 1; i++) { const n = o + i; Hy[n] = day[n] * Hy[n] + dby[n] * (Ez[n + 1] - Ez[n]); } }
            // correção de H do transdutor (campo total/espalhado)
            for (let e = 0; e < ne; e++) { const Einc = w[e] * sinal(on, tn - atr[e]); Hcorr[noH[e]] += (sg > 0 ? -c1 : c1) * dbc[noH[e]] * Einc; }
            // E
            for (let j = 1; j < NY - 1; j++) {
                const o = NX * j;
                for (let i = 1; i < NX - 1; i++) {
                    const n = o + i;
                    if (pecNo[n]) { Ez[n] = 0; continue; }
                    const rot = (Hy[n] - Hy[n - 1]) - (Hx[n] - Hx[n - NX]);
                    let ez;
                    if (Jp && bj[n]) { const e0 = Ez[n]; ez = ca[n] * e0 + cb[n] * rot - cj[n] * Jp[n]; Jp[n] = aj[n] * Jp[n] + bj[n] * (ez - e0); Eabs[reg[n] < 0 ? idxBg : reg[n]] += Jp[n] * ez * dt * area; }
                    else ez = ca[n] * Ez[n] + cb[n] * rot;
                    Ez[n] = ez;
                    const sr = sigReal[n];
                    if (sr > 0) Eabs[reg[n] < 0 ? idxBg : reg[n]] += sr * ez * ez * dt * area;
                    const a = ez < 0 ? -ez : ez; if (a > env[n]) env[n] = a;
                }
            }
            if (P.aberto === false && acust) {   // parede rígida: velocidade normal nula nas bordas (atualiza p das bordas com H externo = 0)
                for (let i = 0; i < NX; i++) for (const j of [0, NY - 1]) { const n = i + NX * j; const rot = (i < NX - 1 ? Hy[n] : 0) - (i > 0 ? Hy[n - 1] : 0) - (j < NY - 1 ? Hx[n] : 0) + (j > 0 ? Hx[n - NX] : 0); Ez[n] = ca[n] * Ez[n] + cb[n] * rot; }
                for (let j = 1; j < NY - 1; j++) for (const i of [0, NX - 1]) { const n = i + NX * j; const rot = (i < NX - 1 ? Hy[n] : 0) - (i > 0 ? Hy[n - 1] : 0) - Hx[n] + Hx[n - NX]; Ez[n] = ca[n] * Ez[n] + cb[n] * rot; }
            }
            const th = tn + dt / 2 + h / (2 * v);
            for (let e = 0; e < ne; e++) { const n = noE[e]; if (!pecNo[n]) Ez[n] += cb[n] * w[e] * sinal(on, th - atr[e]) / eta; }
            // gravação
            const st = sinal(on, (it + 1) * dt); sIn[it] = st;
            for (let e = 0; e < ne; e++) { const val = Ez[noAtras[e]]; rec[e * nPassos + it] = val; Eret += val * val / eta * dt * h; const si = w[e] * st; Einj += si * si / eta * dt * h; }
            for (const r of rcpt) r.s[it] = Ez[r.n];
            if (it % passoSnap === 0) {
                const q = new Float32Array(SX * SY);
                for (let j = 0; j < SY; j++) for (let i = 0; i < SX; i++) q[i + SX * j] = Ez[Math.min(NX - 1, i * est) + NX * Math.min(NY - 1, j * est)];
                quadros.push({ t: tn, q });
            }
            if (opc.progresso && it % 200 === 0) opc.progresso(it, nPassos, 'Propagando: ' + Math.round(100 * it / nPassos) + '%');
            if (opc.cancelado && opc.cancelado()) break;
        }
        return posOndas(P, { dt, nPassos, rec, ne, w, atr, sIn, rcpt, env, quadros, SX, SY, est, Eabs, Einj, Eret, cortado, dim: 2 });
    }

    function ondas3D(P, opc) {
        const { NX, NY, NZ, h, tabela } = P, pr = prepararOndas(P, 3), { NN, dt, sNo, par } = pr;
        const on = P.onda, tr = P.transdutor, acust = P.tipo === 'acustica';
        const sx = 1, sy = NX, sz = NX * NY, offA = [sx, sy, sz];
        const nreg = tabela.length, reg = P.reg, idxBg = P.idxBg;
        const Lu = (NX - 2 * P.NL) * h, Lv = (NY - 2 * P.NL) * h, Lw = (NZ - 2 * P.NL) * h, diag = Math.hypot(Lu, Lv, Lw);
        const dur = duracaoSinal(on), tIda = 2.2 * diag / pr.vminMeio;
        let T = (on.forma === 'cw' ? tIda + 10 / on.fc : tIda + dur) * (on.tempo || 1);
        const maxPassos = opc.maxPassos || 5000;
        let nPassos = Math.ceil(T / dt), cortado = false;
        if (nPassos > maxPassos) { nPassos = maxPassos; cortado = true; }
        const eN = tr.eixoN, sg = tr.sinal, el = tr.elems, ne = el.length;
        const tang = [0, 1, 2].filter(a => a !== eN), pEixo = tang[(tr.polar || 0) % 2], qEixo = 3 - eN - pEixo;
        const c1 = ((pEixo + 1) % 3 === eN) ? 1 : -1;
        const rec = new Float32Array(ne * nPassos), sIn = new Float32Array(nPassos);
        const rcpt = (P.receptores || []).map(r => ({ nome: r.nome, n: r.idx[0] + NX * (r.idx[1] + NY * r.idx[2]), s: new Float32Array(nPassos) }));
        const env = new Float32Array(NN), Eabs = new Float64Array(nreg + 1);
        let Einj = 0, Eret = 0;
        // corte para quadros e envoltória: plano que contém o eixo do transdutor e a polarização
        const c0 = el.reduce((s, e) => s.map((v, k) => v + e.idx[k] / ne), [0, 0, 0]).map(Math.round);
        const cortePlano = { normal: qEixo, indice: c0[qEixo] };
        const ax2 = [0, 1, 2].filter(a => a !== qEixo), dims = [NX, NY, NZ];
        const est = Math.max(1, Math.ceil(Math.max(dims[ax2[0]], dims[ax2[1]]) / 300)), SX = Math.ceil(dims[ax2[0]] / est), SY = Math.ceil(dims[ax2[1]] / est);
        const passoSnap = Math.max(1, Math.round(nPassos / 70)), quadros = [];
        const noCorte = (a, b) => { const id = [0, 0, 0]; id[ax2[0]] = a; id[ax2[1]] = b; id[qEixo] = cortePlano.indice; return id[0] + NX * (id[1] + NY * id[2]); };

        if (acust) {
            // pressão nos nós, velocidades nas faces (eixos a): v_a em n representa n+½ no eixo a
            const ca = new Float32Array(NN), cb = new Float32Array(NN), sigR = new Float32Array(NN);
            for (let n = 0; n < NN; n++) { const t = par(n), sig = t.sig + t.eps * sNo[n], cB = t.eps / dt + sig / 2, cA = t.eps / dt - sig / 2; ca[n] = cA / cB; cb[n] = 1 / (cB * h); sigR[n] = sNo[n] > 0 ? 0 : t.sig; }
            const V = [new Float64Array(NN), new Float64Array(NN), new Float64Array(NN)], da = [], db = [];
            for (let a = 0; a < 3; a++) {
                const A1 = new Float32Array(NN), B1 = new Float32Array(NN), o = offA[a];
                for (let n = 0; n < NN - o; n++) { const p1 = par(n), p2 = par(n + o), mu = (p1.mu + p2.mu) / 2, sm = (sNo[n] + sNo[n + o]) / 2 + (p1.sigm / p1.mu + p2.sigm / p2.mu) / 2, q = sm * dt / 2; A1[n] = (1 - q) / (1 + q); B1[n] = dt / mu / (1 + q) / h; }
                da.push(A1); db.push(B1);
            }
            const p = new Float64Array(NN);
            const noE = el.map(e => e.idx[0] + NX * (e.idx[1] + NY * e.idx[2])), oN = offA[eN];
            for (let it = 0; it < nPassos; it++) {
                const tn = it * dt;
                for (let a = 0; a < 3; a++) {
                    const v = V[a], A1 = da[a], B1 = db[a], o = offA[a], lim = [NX, NY, NZ][a];
                    for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
                        const idx = [i, j, k][a]; if (idx >= lim - 1) continue;
                        const n = i + NX * (j + NY * k); v[n] = A1[n] * v[n] - B1[n] * (p[n + o] - p[n]);
                    }
                }
                for (let e = 0; e < ne; e++) { const n = sg > 0 ? noE[e] - oN : noE[e]; V[eN][n] += (sg > 0 ? 1 : -1) * db[eN][n] * el[e].w * sinal(on, tn - el[e].atraso); }
                for (let k = 1; k < NZ - 1; k++) for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) {
                    const n = i + NX * (j + NY * k);
                    const div = (V[0][n] - V[0][n - 1]) + (V[1][n] - V[1][n - NX]) + (V[2][n] - V[2][n - sz]);
                    p[n] = ca[n] * p[n] - cb[n] * div;
                }
                const th = tn + dt / 2 + h / (2 * tr.v);
                for (let e = 0; e < ne; e++) p[noE[e]] += cb[noE[e]] * el[e].w * sinal(on, th - el[e].atraso) / tr.eta;
                const st = sinal(on, (it + 1) * dt); sIn[it] = st;
                for (let e = 0; e < ne; e++) { const val = p[sg > 0 ? noE[e] - oN : noE[e] + oN]; rec[e * nPassos + it] = val; Eret += val * val / tr.eta * dt * h * h; const si = el[e].w * st; Einj += si * si / tr.eta * dt * h * h; }
                for (const r of rcpt) r.s[it] = p[r.n];
                for (let n = 0; n < NN; n++) { const a = p[n] < 0 ? -p[n] : p[n]; if (a > env[n]) env[n] = a; if (sigR[n] > 0) { const r = reg[n] < 0 ? idxBg : reg[n]; Eabs[r] += sigR[n] * p[n] * p[n] * dt * h * h * h; } }
                if (it % passoSnap === 0) quadros.push({ t: tn, q: quadro(p) });
                if (opc.progresso && it % 50 === 0) opc.progresso(it, nPassos, 'Propagando (3D): ' + Math.round(100 * it / nPassos) + '%');
                if (opc.cancelado && opc.cancelado()) break;
            }
        } else {
            // Maxwell 3D (Yee): E_a em n representa a aresta n+½ no eixo a; H_a na face com meio passo nos dois outros eixos
            const E = [new Float64Array(NN), new Float64Array(NN), new Float64Array(NN)], H = [new Float64Array(NN), new Float64Array(NN), new Float64Array(NN)];
            const CA = [], CB = [], CJ = [], AJ = [], BJ = [], DA = [], DB = [], PEC = [];
            let disp = false;
            const sigR = new Float32Array(NN);
            for (let n = 0; n < NN; n++) { const t = par(n); sigR[n] = sNo[n] > 0 ? 0 : t.sig; }
            for (let a = 0; a < 3; a++) {
                const o = offA[a], A1 = new Float32Array(NN), B1 = new Float32Array(NN), C1 = new Float32Array(NN), a1 = new Float32Array(NN), b1 = new Float32Array(NN), pe = new Uint8Array(NN);
                const D1 = new Float32Array(NN), D2 = new Float32Array(NN);
                for (let n = 0; n < NN - o; n++) {
                    const p1 = par(n), p2 = par(n + o);
                    if (p1.pec || p2.pec) { pe[n] = 1; continue; }
                    const eps = (p1.eps + p2.eps) / 2, dE = (p1.dEps + p2.dEps) / 2, tau = (p1.tau + p2.tau) / 2, s = (sNo[n] + sNo[n + o]) / 2, sig = (p1.sig + p2.sig) / 2 + eps * s;
                    const al = dE ? (2 * tau - dt) / (2 * tau + dt) : 0, be = dE ? 2 * dE / (2 * tau + dt) : 0, cB = eps / dt + sig / 2 + be / 2, cA = eps / dt - sig / 2 + be / 2;
                    A1[n] = cA / cB; B1[n] = 1 / (cB * h); C1[n] = 0.5 * (1 + al) / cB; a1[n] = al; b1[n] = be; if (be) disp = true;
                }
                // H_a: média dos 4 nós da face (aprox.: dois nós ao longo das diagonais)
                const b2 = offA[(a + 1) % 3], c2 = offA[(a + 2) % 3];
                for (let n = 0; n < NN - b2 - c2; n++) {
                    const mu = (par(n).mu + par(n + b2 + c2).mu) / 2, sm = (sNo[n] + sNo[n + b2 + c2]) / 2, q = sm * dt / 2;
                    D1[n] = (1 - q) / (1 + q); D2[n] = dt / mu / (1 + q) / h;
                }
                CA.push(A1); CB.push(B1); CJ.push(C1); AJ.push(a1); BJ.push(b1); PEC.push(pe); DA.push(D1); DB.push(D2);
            }
            const J = disp ? [new Float64Array(NN), new Float64Array(NN), new Float64Array(NN)] : null;
            const noE = el.map(e => e.idx[0] + NX * (e.idx[1] + NY * e.idx[2])), oN = offA[eN];
            const lim = [NX, NY, NZ];
            for (let it = 0; it < nPassos; it++) {
                const tn = it * dt;
                // H_a −= db·(∇×E)_a,  (∇×E)_a = ∂E_{a+2}/∂x_{a+1} − ∂E_{a+1}/∂x_{a+2}
                for (let a = 0; a < 3; a++) {
                    const b = (a + 1) % 3, c = (a + 2) % 3, ob = offA[b], oc = offA[c], Ha = H[a], Eb = E[b], Ec = E[c], D1 = DA[a], D2 = DB[a];
                    for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
                        const id = [i, j, k]; if (id[b] >= lim[b] - 1 || id[c] >= lim[c] - 1) continue;
                        const n = i + NX * (j + NY * k);
                        Ha[n] = D1[n] * Ha[n] - D2[n] * ((Ec[n + ob] - Ec[n]) - (Eb[n + oc] - Eb[n]));
                    }
                }
                for (let e = 0; e < ne; e++) { const n = sg > 0 ? noE[e] - oN : noE[e]; H[qEixo][n] += (sg > 0 ? -c1 : c1) * DB[qEixo][n] * el[e].w * sinal(on, tn - el[e].atraso); }
                // E_a: (∇×H)_a = ∂H_{a+2}/∂x_{a+1} − ∂H_{a+1}/∂x_{a+2}
                for (let a = 0; a < 3; a++) {
                    const b = (a + 1) % 3, c = (a + 2) % 3, ob = offA[b], oc = offA[c], Ea = E[a], Hb = H[b], Hc = H[c], A1 = CA[a], B1 = CB[a], pe = PEC[a];
                    const Ja = J ? J[a] : null, C1 = CJ[a], a1 = AJ[a], b1 = BJ[a];
                    for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
                        const id = [i, j, k];
                        if (id[a] >= lim[a] - 1 || id[b] === 0 || id[c] === 0 || id[b] === lim[b] - 1 || id[c] === lim[c] - 1) continue;
                        const n = i + NX * (j + NY * k);
                        if (pe[n]) { Ea[n] = 0; continue; }
                        const rot = (Hc[n] - Hc[n - ob]) - (Hb[n] - Hb[n - oc]);
                        if (Ja && b1[n]) { const e0 = Ea[n]; Ea[n] = A1[n] * e0 + B1[n] * rot - C1[n] * Ja[n]; Ja[n] = a1[n] * Ja[n] + b1[n] * (Ea[n] - e0); }
                        else Ea[n] = A1[n] * Ea[n] + B1[n] * rot;
                    }
                }
                const th = tn + dt / 2 + h / (2 * tr.v), Ep = E[pEixo];
                for (let e = 0; e < ne; e++) { const n = noE[e]; if (!PEC[pEixo][n]) Ep[n] += CB[pEixo][n] * el[e].w * sinal(on, th - el[e].atraso) / tr.eta; }
                const st = sinal(on, (it + 1) * dt); sIn[it] = st;
                for (let e = 0; e < ne; e++) { const val = Ep[sg > 0 ? noE[e] - oN : noE[e] + oN]; rec[e * nPassos + it] = val; Eret += val * val / tr.eta * dt * h * h; const si = el[e].w * st; Einj += si * si / tr.eta * dt * h * h; }
                for (const r of rcpt) r.s[it] = Ep[r.n];
                for (let n = 0; n < NN; n++) {
                    const a = Ep[n] < 0 ? -Ep[n] : Ep[n]; if (a > env[n]) env[n] = a;
                    if (sigR[n] > 0) { const r = reg[n] < 0 ? idxBg : reg[n]; const e2 = E[0][n] * E[0][n] + E[1][n] * E[1][n] + E[2][n] * E[2][n]; Eabs[r] += sigR[n] * e2 * dt * h * h * h; }
                }
                if (it % passoSnap === 0) quadros.push({ t: tn, q: quadro(Ep) });
                if (opc.progresso && it % 50 === 0) opc.progresso(it, nPassos, 'Propagando (3D): ' + Math.round(100 * it / nPassos) + '%');
                if (opc.cancelado && opc.cancelado()) break;
            }
        }
        function quadro(f) {
            const q = new Float32Array(SX * SY);
            for (let b = 0; b < SY; b++) for (let a = 0; a < SX; a++) q[a + SX * b] = f[noCorte(Math.min(dims[ax2[0]] - 1, a * est), Math.min(dims[ax2[1]] - 1, b * est))];
            return q;
        }
        // envoltória só no corte
        const envC = new Float32Array(dims[ax2[0]] * dims[ax2[1]]);
        for (let b = 0; b < dims[ax2[1]]; b++) for (let a = 0; a < dims[ax2[0]]; a++) envC[a + dims[ax2[0]] * b] = env[noCorte(a, b)];
        const w = new Float64Array(el.map(e => e.w)), atr = new Float64Array(el.map(e => e.atraso));
        return posOndas(P, { dt, nPassos, rec, ne, w, atr, sIn, rcpt, env: envC, quadros, SX, SY, est, Eabs, Einj, Eret, cortado, dim: 3, corte: { eixos: ax2, normal: qEixo, indice: cortePlano.indice, NU: dims[ax2[0]], NV: dims[ax2[1]] } });
    }

    function posOndas(P, r) {
        const { dt, nPassos, rec, ne, w, atr } = r;
        // eco por soma com atraso (recepção focada na mesma direção da emissão)
        const eco = new Float32Array(nPassos);
        let sw = 0; for (let e = 0; e < ne; e++) sw += w[e];
        for (let e = 0; e < ne; e++) {
            const sh = atr[e] / dt, i0 = Math.floor(sh), fr = sh - i0, base = e * nPassos;
            for (let it = 0; it < nPassos; it++) {
                const a = it + i0, b = a + 1;
                const va = a < nPassos ? rec[base + a] : 0, vb = b < nPassos ? rec[base + b] : 0;
                eco[it] += w[e] * ((1 - fr) * va + fr * vb) / sw;
            }
        }
        // balanço de energia (aproximado)
        const abs = [];
        let Eabs = 0;
        for (let i = 0; i < P.tabela.length; i++) if (r.Eabs[i] > 0) { const nome = i === P.idxBg ? 'Meio externo (' + P.fundo + ')' : P.regioes[i].nome + ' — ' + P.regioes[i].material; abs.push({ nome, energia: r.Eabs[i] }); Eabs += r.Eabs[i]; }
        const tr = P.transdutor;
        return {
            resumo: {
                tipo: P.tipo, dim: r.dim, dt, passos: nPassos, cortado: r.cortado, h: P.h, nos: P.NX * P.NY * P.NZ, D: tr.D, lambda: tr.lambda, v: tr.v,
                angulo: tr.angulo, incl: tr.incl, apod: tr.apod, energiaInjetada: r.Einj, energiaRetorno: r.Eret, absorvida: abs, energiaAbsorvida: Eabs,
                transdutor: tr.nome, elementos: ne
            },
            campo: { sIn: r.sIn, eco, receptores: r.rcpt.map(x => ({ nome: x.nome, s: x.s })), env: r.env, quadros: r.quadros, SX: r.SX, SY: r.SY, est: r.est,
                     NX: P.NX, NY: P.NY, NZ: P.NZ, h: P.h, x0: P.x0, eixosIdx: P.eixosIdx, NL: P.NL, reg: r.dim === 2 ? P.reg : null, corte: r.corte || null,
                     centro: centroTransdutor(P), eixoN: tr.eixoN, sinal: tr.sinal }
        };
    }
    function centroTransdutor(P) {
        const el = P.transdutor.elems, n = el.length, c = [0, 0, 0];
        for (const e of el) for (let k = 0; k < e.idx.length; k++) c[k] += e.idx[k] / n;
        return c;
    }

    function resolver(P, opc) {
        opc = opc || {};
        if (P.estudo === 'magnetico') return resolverMagnetico(P, opc);
        if (P.estudo === 'ondas') return resolverOndas(P, opc);
        return resolverEletrico(P, opc);
    }

    return { resolver, resolverEletrico, resolverMagnetico, resolverOndas, sinal, duracaoSinal, mutua, hBiotSavart, elipticas, dimsGrade, montarEstencil, pcg, cocg, matElem };
}

var Nucleo = moduloNucleo();
if (typeof module !== 'undefined') module.exports = Nucleo;
