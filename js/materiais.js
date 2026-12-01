/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * MATERIAIS — biblioteca e modelos de propriedades em função da frequência, da umidade e da composição.
 * Escrito como "fábrica" (function moduloMateriais) para poder rodar também dentro do Web Worker.
 *
 * Convenção: ε* = ε' − jε''  (ε'' > 0 = perda dielétrica, sem a condução DC); σ = condutividade DC (S/m).
 * Condutividade efetiva na frequência f: σef = σ + ω·ε0·ε''.
 */
'use strict';

function moduloMateriais() {
    const E0 = 8.8541878128e-12, MU0 = 1.25663706212e-6, C0 = 299792458;
    const DOIS_PI = 2 * Math.PI;

    /* ---------- complexos mínimos ---------- */
    function cpow(re, im, p) {           // (re + j im)^p, ramo principal
        const m = Math.hypot(re, im); if (m === 0) return [0, 0];
        const a = Math.atan2(im, re), mp = Math.pow(m, p);
        return [mp * Math.cos(a * p), mp * Math.sin(a * p)];
    }
    function csqrt(re, im) { return cpow(re, im, 0.5); }
    function cdiv(a, b, c, d) { const q = c * c + d * d; return [(a * c + b * d) / q, (b * c - a * d) / q]; }
    function cmul(a, b, c, d) { return [a * c - b * d, a * d + b * c]; }

    /* ---------- água livre: Debye (Malmberg-Maryott para εs, Stogryn para τ) ---------- */
    function agua(T, f) {
        const epsS = 87.74 - 0.40008 * T + 9.398e-4 * T * T - 1.41e-6 * T * T * T;
        const tau = (1.1109e-10 - 3.824e-12 * T + 6.938e-14 * T * T - 5.096e-16 * T * T * T) / DOIS_PI;
        const epsInf = 4.9, wt = DOIS_PI * f * tau, d = epsS - epsInf;
        return { re: epsInf + d / (1 + wt * wt), im: d * wt / (1 + wt * wt), epsS, epsInf, tau };
    }

    /* condutividade de uma solução: base (dS/m) + sais dissolvidos (mg/L) + H+ e OH- pelo pH; correção de temperatura 2 %/°C */
    function condSolucao(ceBase, tdsMgL, pH, T) {
        let sig = (ceBase + tdsMgL / 640) / 10;                    // dS/m → S/m; TDS ≈ 640·CE (aproximação usual)
        if (isFinite(pH)) {
            sig += Math.pow(10, -pH) * 1000 * 0.03498;              // H+: 349,8 S·cm²/mol
            sig += Math.pow(10, -(14 - pH)) * 1000 * 0.01986;       // OH-: 198,6 S·cm²/mol
        }
        return Math.max(sig, 5.5e-6) * (1 + 0.02 * (T - 25));
    }

    /* ---------- parâmetros editáveis por modelo (servem para a tela e para as varreduras) ---------- */
    const PARAMS = {
        constante: [
            { k: 'epsR', rot: 'Permissividade relativa ε\'', un: '', min: 1 },
            { k: 'tand', rot: 'Tangente de perdas tan δ', un: '', min: 0 },
            { k: 'sigma', rot: 'Condutividade σ', un: 'S/m', min: 0 },
            { k: 'muR', rot: 'Permeabilidade relativa μr', un: '', min: 1 }
        ],
        metal: [
            { k: 'sigma', rot: 'Condutividade σ', un: 'S/m', min: 0 },
            { k: 'muR', rot: 'Permeabilidade relativa μr', un: '', min: 1 }
        ],
        ima: [
            { k: 'Br', rot: 'Remanência Br', un: 'T', min: 0 },
            { k: 'muR', rot: 'Permeabilidade de recuo μr', un: '', min: 1 },
            { k: 'sigma', rot: 'Condutividade σ', un: 'S/m', min: 0 }
        ],
        agua: [
            { k: 'T', rot: 'Temperatura', un: '°C', min: 0, max: 100 },
            { k: 'sal', rot: 'Sais dissolvidos', un: 'g/L', min: 0 }
        ],
        solo: [
            { k: 'theta', rot: 'Umidade volumétrica θ', un: '%', min: 0, max: 60 },
            { k: 'argila', rot: 'Argila', un: '%', min: 0, max: 100 },
            { k: 'areia', rot: 'Areia', un: '%', min: 0, max: 100 },
            { k: 'rhoB', rot: 'Densidade do solo', un: 'g/cm³', min: 0.5, max: 2.2 },
            { k: 'T', rot: 'Temperatura', un: '°C', min: 0, max: 60 },
            { k: 'pH', rot: 'pH', un: '', min: 2, max: 12 },
            { k: 'N', rot: 'N (nitrogênio)', un: 'mg/dm³', min: 0 },
            { k: 'P', rot: 'P (fósforo)', un: 'mg/dm³', min: 0 },
            { k: 'K', rot: 'K (potássio)', un: 'mg/dm³', min: 0 },
            { k: 'ceBase', rot: 'CE da solução sem adubo', un: 'dS/m', min: 0 },
            { k: 'aMW', rot: 'Polarização de baixa freq. (ajuste)', un: '', min: 0 },
            { k: 'fMW', rot: 'Frequência de relaxação MW (ajuste)', un: 'Hz', min: 1 }
        ],
        graos: [
            { k: 'M', rot: 'Umidade (base úmida)', un: '%', min: 0, max: 40 },
            { k: 'rhoBulk', rot: 'Densidade aparente da massa', un: 'kg/m³', min: 100, max: 1100 },
            { k: 'rhoK', rot: 'Densidade do grão', un: 'kg/m³', min: 500, max: 1600 },
            { k: 'T', rot: 'Temperatura', un: '°C', min: 0, max: 60 },
            { k: 'Mb', rot: 'Água ligada (limite)', un: '%', min: 0, max: 20 },
            { k: 'epsDM', rot: 'ε\' da matéria seca', un: '', min: 1 },
            { k: 'epsB', rot: 'ε\' da água ligada', un: '', min: 1 },
            { k: 'sigmaSeiva', rot: 'Condutividade da água livre do grão', un: 'S/m', min: 0 },
            { k: 'aMW', rot: 'Polarização de baixa freq. (ajuste)', un: '', min: 0 },
            { k: 'fMW', rot: 'Frequência de relaxação MW (ajuste)', un: 'Hz', min: 1 }
        ],
        tabela: []
    };
    const PARAMS_ACUSTICA = [
        { k: 'rho', rot: 'Densidade ρ', un: 'kg/m³', min: 0.1 },
        { k: 'c', rot: 'Velocidade do som c', un: 'm/s', min: 1 },
        { k: 'alfa', rot: 'Atenuação a 1 MHz', un: 'dB/cm', min: 0 },
        { k: 'y', rot: 'Expoente da atenuação (α ∝ f^y)', un: '', min: 0, max: 2 }
    ];

    /* ---------- biblioteca ---------- */
    const ac = (rho, c, alfa, y) => ({ rho, c, alfa, y });
    const BIBLIOTECA = [
        { id: 'ar', nome: 'Ar', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 1.0006, tand: 0, sigma: 0, muR: 1 }, cor: '#cfe8ff', ac: ac(1.2, 343, 1.6, 2) },
        { id: 'vacuo', nome: 'Vácuo', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 1, tand: 0, sigma: 0, muR: 1 }, cor: '#e8f0ff', ac: ac(1e-3, 1, 0, 0) },
        { id: 'fr4', nome: 'FR-4 (placa de circuito)', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 4.4, tand: 0.02, sigma: 0, muR: 1 }, cor: '#7da35c', ac: ac(1850, 3000, 3, 1) },
        { id: 'ptfe', nome: 'PTFE (teflon)', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 2.1, tand: 0.0002, sigma: 0, muR: 1 }, cor: '#f2f2f2', ac: ac(2200, 1390, 5, 1) },
        { id: 'pvc', nome: 'PVC', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 3.0, tand: 0.02, sigma: 0, muR: 1 }, cor: '#9aa7b5', ac: ac(1380, 2380, 5, 1) },
        { id: 'acrilico', nome: 'Acrílico (PMMA)', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 2.6, tand: 0.01, sigma: 0, muR: 1 }, cor: '#bfe6ee', ac: ac(1190, 2730, 1.4, 1) },
        { id: 'pead', nome: 'Polietileno (PEAD)', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 2.3, tand: 0.0003, sigma: 0, muR: 1 }, cor: '#e9e4d0', ac: ac(950, 2430, 2.4, 1) },
        { id: 'vidro', nome: 'Vidro', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 6.0, tand: 0.005, sigma: 0, muR: 1 }, cor: '#a8d8d0', ac: ac(2500, 5640, 0.1, 1) },
        { id: 'alumina', nome: 'Alumina (cerâmica)', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 9.8, tand: 0.0001, sigma: 0, muR: 1 }, cor: '#f3efe6', ac: ac(3900, 10500, 0.1, 1) },
        { id: 'madeira', nome: 'Madeira seca', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 2.0, tand: 0.05, sigma: 0, muR: 1 }, cor: '#b98a55', ac: ac(600, 3500, 3, 1) },
        { id: 'concreto', nome: 'Concreto', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 6.0, tand: 0.05, sigma: 0.01, muR: 1 }, cor: '#a3a3a3', ac: ac(2300, 3700, 1, 1) },
        { id: 'borracha', nome: 'Borracha', cat: 'Dielétricos', modelo: 'constante', p: { epsR: 3.0, tand: 0.02, sigma: 0, muR: 1 }, cor: '#3d3d3d', ac: ac(1100, 1550, 10, 1) },

        { id: 'agua', nome: 'Água', cat: 'Água, solo e grãos', modelo: 'agua', p: { T: 25, sal: 0.2 }, cor: '#3a7bd5', ac: ac(997, 1497, 0.0022, 2) },
        { id: 'solo', nome: 'Solo (umidade, pH, NPK)', cat: 'Água, solo e grãos', modelo: 'solo',
          p: { theta: 25, argila: 30, areia: 40, rhoB: 1.3, T: 25, pH: 6, N: 20, P: 15, K: 120, ceBase: 0.3, aMW: 60, fMW: 1e6 }, cor: '#7a5230', ac: ac(1600, 500, 30, 1) },
        { id: 'soja', nome: 'Soja (massa de grãos)', cat: 'Água, solo e grãos', modelo: 'graos',
          p: { M: 13, rhoBulk: 730, rhoK: 1180, T: 25, Mb: 8, epsDM: 3.0, epsB: 3.5, sigmaSeiva: 0.003, aMW: 40, fMW: 1e6 }, cor: '#d8b45a', ac: ac(730, 250, 60, 1) },
        { id: 'milho', nome: 'Milho (massa de grãos)', cat: 'Água, solo e grãos', modelo: 'graos',
          p: { M: 14, rhoBulk: 720, rhoK: 1270, T: 25, Mb: 9, epsDM: 2.7, epsB: 3.5, sigmaSeiva: 0.003, aMW: 35, fMW: 1e6 }, cor: '#e8c53a', ac: ac(720, 260, 60, 1) },
        { id: 'trigo', nome: 'Trigo (massa de grãos)', cat: 'Água, solo e grãos', modelo: 'graos',
          p: { M: 13, rhoBulk: 780, rhoK: 1300, T: 25, Mb: 8, epsDM: 2.7, epsB: 3.5, sigmaSeiva: 0.003, aMW: 35, fMW: 1e6 }, cor: '#d9a65b', ac: ac(780, 270, 60, 1) },
        { id: 'arroz', nome: 'Arroz em casca (massa)', cat: 'Água, solo e grãos', modelo: 'graos',
          p: { M: 13, rhoBulk: 580, rhoK: 1150, T: 25, Mb: 8, epsDM: 2.5, epsB: 3.4, sigmaSeiva: 0.002, aMW: 30, fMW: 1e6 }, cor: '#cfae74', ac: ac(580, 240, 60, 1) },

        { id: 'cobre', nome: 'Cobre', cat: 'Condutores', modelo: 'metal', p: { sigma: 5.8e7, muR: 1 }, cor: '#c8743a', ac: ac(8960, 4760, 0.01, 1) },
        { id: 'aluminio', nome: 'Alumínio', cat: 'Condutores', modelo: 'metal', p: { sigma: 3.5e7, muR: 1 }, cor: '#c9ced4', ac: ac(2700, 6320, 0.01, 1) },
        { id: 'inox', nome: 'Aço inox 304', cat: 'Condutores', modelo: 'metal', p: { sigma: 1.4e6, muR: 1.02 }, cor: '#9ea6ad', ac: ac(7900, 5790, 0.02, 1) },
        { id: 'aco', nome: 'Aço carbono 1020', cat: 'Magnéticos', modelo: 'metal', p: { sigma: 6e6, muR: 1000 }, cor: '#5b6470', ac: ac(7850, 5900, 0.02, 1) },
        { id: 'aco_silicio', nome: 'Aço silício (laminado)', cat: 'Magnéticos', modelo: 'metal', p: { sigma: 2e6, muR: 4000 }, cor: '#46505c', ac: ac(7650, 5800, 0.02, 1) },
        { id: 'ferrite', nome: 'Ferrite (núcleo)', cat: 'Magnéticos', modelo: 'constante', p: { epsR: 12, tand: 0.01, sigma: 0.01, muR: 2000 }, cor: '#2e2e33', ac: ac(4800, 6000, 0.5, 1) },
        { id: 'ndfeb', nome: 'Ímã de NdFeB', cat: 'Ímãs', modelo: 'ima', p: { Br: 1.2, muR: 1.05, sigma: 6.7e5 }, cor: '#b03a48', ac: ac(7500, 4500, 0.1, 1) },
        { id: 'ima_ferrite', nome: 'Ímã de ferrite', cat: 'Ímãs', modelo: 'ima', p: { Br: 0.4, muR: 1.1, sigma: 1e-4 }, cor: '#6a3a48', ac: ac(4900, 5000, 0.5, 1) }
    ];

    function porId(lista, id) { return (lista || BIBLIOTECA).find(m => m.id === id) || BIBLIOTECA[0]; }
    function copia(m) { return JSON.parse(JSON.stringify(m)); }

    /* ---------- modelos ---------- */
    function modeloSolo(p, f) {
        const th = Math.max(0, p.theta) / 100, C = Math.max(0, p.argila) / 100, S = Math.max(0, p.areia) / 100, T = p.T;
        const w = agua(T, f);
        // Dobson et al. (1985): ε_b^α = 1 + (ρb/ρs)(εs^α − 1) + θ^β ε_fw^α − θ ; α = 0,65 ; β pela textura
        const alfa = 0.65, rhoS = 2.66, epsS = 4.7;
        const b1 = 1.2748 - 0.519 * S - 0.152 * C, b2 = 1.33797 - 0.603 * S - 0.166 * C, beta = (b1 + b2) / 2;
        const fw = cpow(w.re, -w.im, alfa);
        const tb = Math.pow(th, beta);
        const re = 1 + (p.rhoB / rhoS) * (Math.pow(epsS, alfa) - 1) + tb * fw[0] - th, im = tb * fw[1];
        const eb = cpow(re, im, 1 / alfa);
        // água dos poros: base + nutrientes dissolvidos (N+P+K por dm³ de solo ÷ θ) + pH
        const tds = th > 1e-4 ? (p.N + p.P + p.K) / th : 0;
        const sigW = condSolucao(p.ceBase, tds, p.pH, T);
        // condutividade do solo (Rhoades): σb = σw(a θ² + b θ) + σs
        const sigB = Math.max(0, sigW * (1.4 * th * th - 0.1 * th)) + 0.005 * C + 1e-5;
        // polarização interfacial de baixa frequência (Maxwell-Wagner), empírica e ajustável
        const dMW = p.aMW * th * (0.1 + C) / 0.4, x = f / p.fMW;
        return { epsR: eb[0] + dMW / (1 + x * x), epsI: Math.max(0, -eb[1]) + dMW * x / (1 + x * x), sigma: sigB, muR: 1, sigW };
    }

    function modeloGraos(p, f) {
        const M = Math.max(0, p.M) / 100, Mb = Math.max(0, p.Mb) / 100, T = p.T;
        const vw = Math.min(0.9, M * p.rhoK / 1000), vb = Math.min(vw, Mb * p.rhoK / 1000), vf = Math.max(0, vw - vb), vdm = 1 - vw;
        const w = agua(T, f);
        // grão: Landau-Lifshitz-Looyenga (raiz cúbica) com matéria seca, água ligada e água livre (Debye)
        const r3dm = Math.cbrt(p.epsDM), r3b = Math.cbrt(p.epsB), r3w = cpow(w.re, -w.im, 1 / 3);
        const kRe = vdm * r3dm + vb * r3b + vf * r3w[0], kIm = vf * r3w[1];
        const vs = Math.min(0.95, p.rhoBulk / p.rhoK);
        const bRe = vs * kRe + (1 - vs), bIm = vs * kIm;
        const e = cpow(bRe, bIm, 3);
        const sig = p.sigmaSeiva * Math.pow(vf * vs, 1.5) + 1e-9;
        const dMW = p.aMW * vf * vs, x = f / p.fMW;
        return { epsR: e[0] + dMW / (1 + x * x), epsI: Math.max(0, -e[1]) + dMW * x / (1 + x * x), sigma: sig, muR: 1 };
    }

    function modeloTabela(lin, f) {
        if (!lin || !lin.length) return { epsR: 1, epsI: 0, sigma: 0, muR: 1 };
        const L = lin.slice().sort((a, b) => a[0] - b[0]);
        if (f <= L[0][0]) return { epsR: L[0][1], epsI: L[0][2], sigma: L[0][3] || 0, muR: 1 };
        if (f >= L[L.length - 1][0]) { const u = L[L.length - 1]; return { epsR: u[1], epsI: u[2], sigma: u[3] || 0, muR: 1 }; }
        for (let i = 1; i < L.length; i++) if (f <= L[i][0]) {
            const a = L[i - 1], b = L[i], t = (Math.log(f) - Math.log(a[0])) / (Math.log(b[0]) - Math.log(a[0]));
            return { epsR: a[1] + t * (b[1] - a[1]), epsI: a[2] + t * (b[2] - a[2]), sigma: (a[3] || 0) + t * ((b[3] || 0) - (a[3] || 0)), muR: 1 };
        }
    }

    /** Propriedades na frequência f (Hz). Para f = 0 usa o limite de baixa frequência. */
    function propriedades(m, f) {
        const fe = Math.max(f || 0, 1e-3), p = m.p || {};
        let r;
        switch (m.modelo) {
            case 'agua': { const w = agua(p.T, fe); r = { epsR: w.re, epsI: w.im, sigma: condSolucao(0, p.sal * 1000, NaN, p.T), muR: 1 }; break; }
            case 'solo': r = modeloSolo(p, fe); break;
            case 'graos': r = modeloGraos(p, fe); break;
            case 'tabela': r = modeloTabela(m.tabela, fe); break;
            case 'metal': r = { epsR: 1, epsI: 0, sigma: p.sigma, muR: p.muR, pec: p.sigma >= 1e5 }; break;
            case 'ima': r = { epsR: 1, epsI: 0, sigma: p.sigma, muR: p.muR, Br: p.Br }; break;
            default: r = { epsR: p.epsR, epsI: (p.tand || 0) * p.epsR, sigma: p.sigma || 0, muR: p.muR || 1 };
        }
        if (!r.muR) r.muR = 1;
        r.Br = r.Br || 0;
        r.sigmaEf = r.sigma + DOIS_PI * fe * E0 * r.epsI;
        r.tand = (r.epsI + r.sigma / (DOIS_PI * fe * E0)) / Math.max(r.epsR, 1e-12);
        r.pec = !!r.pec;
        return r;
    }

    /** Propagação de onda plana eletromagnética no material: α (Np/m), β, λ, profundidade de penetração, impedância. */
    function propagacaoEM(m, f) {
        const pr = propriedades(m, f), w = DOIS_PI * f;
        // ε_c = ε0(ε' − jε'') − jσ/ω
        const eRe = E0 * pr.epsR, eIm = -(E0 * pr.epsI + pr.sigma / w), mu = MU0 * pr.muR;
        const g = csqrt(-w * w * mu * eRe, -w * w * mu * eIm);     // γ = sqrt(−ω²με_c) = α + jβ
        const alfa = Math.abs(g[0]), beta = Math.abs(g[1]);
        const eta = csqrt(...cdiv(mu, 0, eRe, eIm));
        return { alfa, beta, lambda: DOIS_PI / beta, penetracao: alfa > 0 ? 1 / alfa : Infinity, dBm: 8.686 * alfa,
                 v: w / beta, eta: eta, etaMod: Math.hypot(eta[0], eta[1]), props: pr };
    }

    /** Propriedades acústicas: atenuação α(f) = α1MHz·(f/1MHz)^y. */
    function propagacaoAcustica(m, f) {
        const a = m.ac || { rho: 1000, c: 1500, alfa: 0, y: 1 };
        const alfa = a.alfa * Math.pow(Math.max(f, 1) / 1e6, a.y) * 100 / 8.686;   // Np/m
        return { alfa, lambda: a.c / f, v: a.c, penetracao: alfa > 0 ? 1 / alfa : Infinity, dBm: 8.686 * alfa, Z: a.rho * a.c, rho: a.rho, c: a.c };
    }

    /** Coeficiente de reflexão (incidência normal) do meio 1 para o meio 2. */
    function reflexaoEM(m1, m2, f) {
        const a = propagacaoEM(m1, f).eta, b = propagacaoEM(m2, f).eta;
        if (m2.modelo === 'metal' && m2.p.sigma >= 1e5) return { mod: 1, fase: 180 };
        const g = cdiv(b[0] - a[0], b[1] - a[1], b[0] + a[0], b[1] + a[1]);
        return { mod: Math.hypot(g[0], g[1]), fase: Math.atan2(g[1], g[0]) * 180 / Math.PI };
    }
    function reflexaoAcustica(m1, m2, f) {
        const z1 = propagacaoAcustica(m1, f).Z, z2 = propagacaoAcustica(m2, f).Z, g = (z2 - z1) / (z2 + z1);
        return { mod: Math.abs(g), fase: g < 0 ? 180 : 0 };
    }

    /**
     * Ajuste de um polo de Debye + condução ao material na faixa [fmin, fmax] (para a simulação de ondas no tempo):
     * ε*(f) ≈ ε∞ + Δε/(1 + jωτ) − jσ/(ωε0).
     */
    function ajustarDebye(m, fmin, fmax) {
        const pr0 = propriedades(m, Math.sqrt(fmin * fmax));
        if (m.modelo === 'metal' || m.modelo === 'ima' || m.modelo === 'constante') {
            // constante: ε'' fixo vira condutividade equivalente na frequência central
            const fc = Math.sqrt(fmin * fmax);
            return { epsInf: pr0.epsR, dEps: 0, tau: 1e-9, sigma: pr0.sigma + DOIS_PI * fc * E0 * pr0.epsI, muR: pr0.muR, pec: pr0.pec, erro: 0 };
        }
        const N = 24, fs = [], ys = [];
        for (let i = 0; i < N; i++) { const f = fmin * Math.pow(fmax / fmin, i / (N - 1)); fs.push(f); ys.push(propriedades(m, f)); }
        let melhor = null;
        for (let it = 0; it <= 80; it++) {
            const tau = Math.pow(10, -13 + it * 0.1);       // 0,1 ps a 10 ms
            // mínimos quadrados lineares em (ε∞, Δε, σ), parte real e imaginária normalizadas
            const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
            for (let i = 0; i < N; i++) {
                const w = DOIS_PI * fs[i], wt = w * tau, d = 1 + wt * wt, y = ys[i];
                const yi = y.epsI + y.sigma / (w * E0), escR = 1 / Math.max(1, y.epsR), escI = 1 / Math.max(1, yi);
                const lr = [escR, escR / d, 0], li = [0, escI * wt / d, escI / (w * E0)];
                const vr = escR * y.epsR, vi = escI * yi;
                for (let a = 0; a < 3; a++) { b[a] += lr[a] * vr + li[a] * vi; for (let c = 0; c < 3; c++) A[a][c] += lr[a] * lr[c] + li[a] * li[c]; }
            }
            for (let a = 0; a < 3; a++) A[a][a] += 1e-12 * (A[a][a] + 1e-30);
            const x = resolver3(A, b);
            if (!x) continue;
            const sol = { epsInf: Math.max(1, x[0]), dEps: Math.max(0, x[1]), sigma: Math.max(0, x[2]), tau };
            let err = 0;
            for (let i = 0; i < N; i++) {
                const w = DOIS_PI * fs[i], wt = w * tau, d = 1 + wt * wt, y = ys[i];
                const er = sol.epsInf + sol.dEps / d, ei = sol.dEps * wt / d + sol.sigma / (w * E0), yi = y.epsI + y.sigma / (w * E0);
                err += Math.pow((er - y.epsR) / Math.max(1, y.epsR), 2) + Math.pow((ei - yi) / Math.max(1, yi), 2);
            }
            if (!melhor || err < melhor.erro) { sol.erro = err; melhor = sol; }
        }
        melhor.muR = pr0.muR; melhor.pec = false; melhor.erro = Math.sqrt(melhor.erro / (2 * N));
        return melhor;
    }
    /**
     * Ajuste de ε*(f) ≈ ε∞ + Δε/(1 + jωτ) − jσ/(ωε0) a pontos (f, ε', ε''total), onde ε''total já inclui a condução.
     * Mínimos quadrados lineares em (ε∞, Δε, σ) para cada τ de uma grade logarítmica; devolve o melhor.
     */
    function ajustarDebyePontos(fs, er, ei) {
        // Cole–Cole + condução: ε*(ω) ≈ ε∞ + Δε/(1 + (jωτ)^(1−a)) − jσ/(ωε0)  (a = 0 é Debye)
        let melhor = null; const N = fs.length;
        const tmin = 1 / (2 * Math.PI * Math.max(...fs) * 100), tmax = 1 / (2 * Math.PI * Math.min(...fs) / 100);
        for (let ia = 0; ia <= 12; ia++) {
            const a = ia * 0.05, ex = 1 - a, cr = Math.cos(ex * Math.PI / 2), sr = Math.sin(ex * Math.PI / 2);
            for (let it = 0; it <= 100; it++) {
                const tau = tmin * Math.pow(tmax / tmin, it / 100);
                const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0], G = [];
                for (let i = 0; i < N; i++) {
                    const w = DOIS_PI * fs[i], m = Math.pow(w * tau, ex), dr = 1 + m * cr, di = m * sr, q = dr * dr + di * di;
                    const gr = dr / q, gi = di / q;           // 1/(1+(jωτ)^ex) = gr − j·gi
                    G.push([gr, gi]);
                    const eR = 1 / Math.max(1e-9, Math.abs(er[i])), eI = 1 / Math.max(1e-9, Math.abs(ei[i]));
                    const lr = [eR, eR * gr, 0], li = [0, eI * gi, eI / (w * E0)], vr = eR * er[i], vi = eI * ei[i];
                    for (let u = 0; u < 3; u++) { b[u] += lr[u] * vr + li[u] * vi; for (let c = 0; c < 3; c++) A[u][c] += lr[u] * lr[c] + li[u] * li[c]; }
                }
                for (let u = 0; u < 3; u++) A[u][u] += 1e-12 * (A[u][u] + 1e-30);
                const x = resolver3(A, b); if (!x) continue;
                const sol = { epsInf: Math.max(0, x[0]), dEps: Math.max(0, x[1]), sigma: Math.max(0, x[2]), tau, alfa: a };
                let err = 0;
                for (let i = 0; i < N; i++) {
                    const w = DOIS_PI * fs[i];
                    err += Math.pow((sol.epsInf + sol.dEps * G[i][0] - er[i]) / er[i], 2) + Math.pow((sol.dEps * G[i][1] + sol.sigma / (w * E0) - ei[i]) / Math.max(1e-12, ei[i]), 2);
                }
                if (!melhor || err < melhor.erro) { sol.erro = err; melhor = sol; }
            }
        }
        if (melhor) melhor.erro = Math.sqrt(melhor.erro / (2 * N));
        return melhor;
    }
    /** ε* de um ajuste Cole–Cole + condução na frequência f: {epsR, epsI (total)} */
    function coleColeEm(d, f) {
        const w = DOIS_PI * f, ex = 1 - (d.alfa || 0), m = Math.pow(w * d.tau, ex), dr = 1 + m * Math.cos(ex * Math.PI / 2), di = m * Math.sin(ex * Math.PI / 2), q = dr * dr + di * di;
        return { epsR: d.epsInf + d.dEps * dr / q, epsI: d.dEps * di / q + d.sigma / (w * E0) };
    }
    function resolver3(A, b) {
        const M = A.map((l, i) => [...l, b[i]]);
        for (let c = 0; c < 3; c++) {
            let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
            if (Math.abs(M[p][c]) < 1e-300) return null;
            [M[c], M[p]] = [M[p], M[c]];
            for (let r = 0; r < 3; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let q = c; q < 4; q++) M[r][q] -= k * M[c][q]; }
        }
        return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
    }

    /** ε* de um ajuste Debye na frequência f (para conferir o ajuste). */
    function debyeEm(d, f) {
        const w = DOIS_PI * f, wt = w * d.tau, q = 1 + wt * wt;
        return { epsR: d.epsInf + d.dEps / q, epsI: d.dEps * wt / q + d.sigma / (w * E0) };
    }

    return { E0, MU0, C0, BIBLIOTECA, PARAMS, PARAMS_ACUSTICA, porId, copia, agua, condSolucao, propriedades, propagacaoEM,
             propagacaoAcustica, reflexaoEM, reflexaoAcustica, ajustarDebye, ajustarDebyePontos, coleColeEm, debyeEm, cmul, cdiv, cpow };
}

var Materiais = moduloMateriais();
if (typeof module !== 'undefined') module.exports = Materiais;
