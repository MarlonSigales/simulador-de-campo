/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 * Testes do núcleo contra a teoria: node tests/testes.js
 */
'use strict';
const path = require('path');
const M = require(path.join(__dirname, '../js/materiais.js'));
const G = require(path.join(__dirname, '../js/geometria.js'));
const Mh = require(path.join(__dirname, '../js/malha.js'));
const N = require(path.join(__dirname, '../js/nucleo.js'));

let ok = 0, falhas = 0;
function teste(nome, fn) {
    const t = Date.now();
    try { const msg = fn(); ok++; console.log('✔ ' + nome + (msg ? ' — ' + msg : '') + ' (' + (Date.now() - t) + ' ms)'); }
    catch (e) { falhas++; console.log('✘ ' + nome + ' — ' + e.message); }
}
function perto(v, ref, tol, rot) { const e = Math.abs(v / ref - 1); if (!(e <= tol)) throw new Error((rot || 'valor') + ' ' + v.toExponential(4) + ' vs ' + ref.toExponential(4) + ' (erro ' + (100 * e).toFixed(2) + ' %)'); return (100 * e).toFixed(2) + ' %'; }
function estado(extra) { return Object.assign({ estudo: 'eletrico', dim: '3d', plano: 'xy', corte: 0, eletrico: { modo: 'eletrostatico', f: 0, amplitude: 1 }, magnetico: { escalaCorrente: 1 }, meio: { material: 'ar', margem: 50, fechamento: 'aberto' }, malha: { qualidade: 'normal' }, objetos: [] }, extra); }
function capCil(dim, extra) {
    const o = G.criar('cap_cilindrico'); Object.assign(o.p, { mat_meio: 'ar', ri_in: 0, e_in: 5, ri_out: 20, h: 100, h_meio: 100, V: 1 });
    return estado(Object.assign({ dim, meio: { material: 'ar', margem: 0, dominio: { min: [-21, -21, -50], max: [21, 21, 50] } }, objetos: [o] }, extra || {}));
}
const Cteo = 2 * Math.PI * M.E0 * 1.0006 * 0.1 / Math.log(4);

/* ---------- materiais ---------- */
teste('Água a 25 °C: εs ≈ 78,4 (Malmberg–Maryott)', () => perto(M.agua(25, 1e3).re, 78.4, 0.01, 'εs'));
teste('Solo 25 % de umidade a 100 MHz próximo de Topp (1980)', () => { const s = M.copia(M.porId(null, 'solo')); s.p.theta = 25; const topp = 3.03 + 9.3 * 0.25 + 146 * 0.0625 - 76.7 * 0.015625; return perto(M.propriedades(s, 1e8).epsR, topp, 0.15, 'ε\''); });
teste('Soja: ε\' cresce com a umidade', () => { const s = M.copia(M.porId(null, 'soja')); let a = 0; for (const u of [8, 12, 16, 20]) { s.p.M = u; const e = M.propriedades(s, 1e6).epsR; if (e <= a) throw new Error('não cresce'); a = e; } });
teste('Ajuste de Debye do solo reproduz ε* na faixa', () => { const m = M.porId(null, 'solo'), d = M.ajustarDebye(m, 5e8, 5e9), f = 2e9; return perto(M.debyeEm(d, f).epsR, M.propriedades(m, f).epsR, 0.03, 'ε\''); });

/* ---------- elétrico ---------- */
teste('Capacitor coaxial axissimétrico: C = 2πεL/ln(b/a)', () => perto(N.resolver(Mh.montar(capCil('axi'))).resumo.C, Cteo, 0.005, 'C'));
teste('Capacitor coaxial 2D plano (por metro)', () => perto(N.resolver(Mh.montar(capCil('2d', { profundidade: 1000 }))).resumo.C, Cteo * 10, 0.03, 'C/m'));
teste('Capacitor coaxial 3D', () => perto(N.resolver(Mh.montar(capCil('3d'))).resumo.C, Cteo, 0.06, 'C'));
teste('AC com meio com perdas: C = ε\'·C0 e G = σef·C0/ε0', () => {
    const e = capCil('axi', { eletrico: { modo: 'ac', f: 1e5, amplitude: 1 } }); e.objetos[0].p.mat_meio = 'soja';
    const r = N.resolver(Mh.montar(e)).resumo, p = M.propriedades(M.porId(null, 'soja'), 1e5), C0 = Cteo / 1.0006;
    return perto(r.C, C0 * p.epsR, 0.005, 'C') + ' / ' + perto(r.G, C0 / M.E0 * p.sigmaEf, 0.005, 'G');
});
teste('Capacitância pela carga = pela energia', () => { const r = N.resolver(Mh.montar(capCil('axi'))).resumo; return perto(r.C, r.Cenergia, 0.01); });
teste('Sensor interdigitado monta e resolve', () => { const o = G.criar('ide'); const r = N.resolver(Mh.montar(estado({ dim: '2d', plano: 'xz', eletrico: { modo: 'ac', f: 1e6, amplitude: 1 }, objetos: [o] }))).resumo; if (!(r.C > 0 && r.G > 0)) throw new Error('C ou G inválidos'); });

/* ---------- magnético ---------- */
function sol(dim, margem) { const b = G.criar('bobina'); b.d = { ri: 10, re: 10.5, h: 50 }; b.f = { espiras: 100, corrente: 1 }; return estado({ estudo: 'magnetico', dim, meio: { material: 'ar', margem }, objetos: [b] }); }
const Bteo = M.MU0 * 2000 * 0.05 / Math.sqrt(0.0025 + 4 * 10.25e-3 * 10.25e-3);
function bCentro(P, R, nd) {
    const g = P.grade; let best = 0, bd = Infinity;
    const [nx, ny, nz] = g.n;
    for (let k = 0; k < (nd === 3 ? nz : 1); k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const x = (g.xs[i] + g.xs[i + 1]) / 2, y = (g.ys[j] + g.ys[j + 1]) / 2, z = nd === 3 ? (g.zs[k] + g.zs[k + 1]) / 2 : 0, d = nd === 3 ? Math.hypot(x, y, z) : x + Math.abs(y);
        if (d < bd) { bd = d; best = i + nx * (j + ny * k); }
    }
    return nd === 3 ? R.campo.B[3 * best + 2] : R.campo.B[2 * best + 1];
}
teste('Solenoide axissimétrico: B no centro', () => { const P = Mh.montar(sol('axi', 300)), R = N.resolver(P); return perto(bCentro(P, R, 2), Bteo, 0.01, 'B'); });
teste('Solenoide 3D (Biot–Savart): B no centro', () => { const P = Mh.montar(sol('3d', 60)), R = N.resolver(P); return perto(bCentro(P, R, 3), Bteo, 0.01, 'B'); });
teste('Indutância do solenoide (Wheeler, ±3 %)', () => { const r = 10.25 / 25.4, l = 50 / 25.4, Lw = r * r * 1e4 / (9 * r + 10 * l) * 1e-6; return perto(N.resolver(Mh.montar(sol('3d', 60))).resumo.L, Lw, 0.03, 'L'); });
teste('Fio reto 2D: B = μ0I/(2πr)', () => {
    const c = G.criar('cilindro'); c.papel = 'condutor'; c.material = 'cobre'; c.d = { r: 2, h: 100 }; c.f = { corrente: 10 };
    const P = Mh.montar(estado({ estudo: 'magnetico', dim: '2d', meio: { material: 'ar', margem: 1000 }, objetos: [c] })), R = N.resolver(P), g = P.grade, [nx, ny] = g.n;
    let best = 0, bd = Infinity; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const d = Math.hypot((g.xs[i] + g.xs[i + 1]) / 2 - 0.01, (g.ys[j] + g.ys[j + 1]) / 2); if (d < bd) { bd = d; best = i + nx * j; } }
    const x = (g.xs[best % nx] + g.xs[best % nx + 1]) / 2;
    return perto(R.campo.B[2 * best + 1], M.MU0 * 10 / (2 * Math.PI * x), 0.03, 'B');
});
teste('Força no êmbolo = derivada da energia (trabalho virtual)', () => {
    const run = z => { const o = G.criar('solenoide_embolo'); o.p.z_emb = z; o.p.carcaca = 0; return N.resolver(Mh.montar(estado({ estudo: 'magnetico', dim: 'axi', meio: { material: 'ar', margem: 150 }, objetos: [o] }))).resumo; };
    const a = run(10), b = run(9), c = run(11);
    if (a.forca.F[2] >= 0) throw new Error('o êmbolo deveria ser puxado para dentro (−z)');
    return perto(a.forca.F[2], (c.energia - b.energia) / 0.002, 0.04, 'Fz');
});
teste('Motor PM: torque simétrico (zero no alinhamento sem corrente) e torque com corrente', () => {
    const run = (ang, I) => { const o = G.criar('motor_pm'); o.p.ang_rot = ang; o.p.Ipk = I; return N.resolver(Mh.montar(estado({ estudo: 'magnetico', dim: '2d', meio: { material: 'ar', margem: 10 }, objetos: [o] }))).resumo.forca.torque; };
    const t0 = run(0, 0), t1 = run(0, 5);
    if (Math.abs(t0) > 1e-3) throw new Error('torque de relutância no alinhamento ' + t0);
    if (!(t1 > 0.1)) throw new Error('torque com corrente ' + t1);
    return 'T = ' + t1.toFixed(3) + ' N·m';
});

/* ---------- ondas ---------- */
function cenaOnda(placa, tipo) {
    const tr = G.criar('transdutor'); tr.pos = [0, 0, 100]; tr.rot = [180, 0, 0]; tr.d = { abertura: 150, esp: 2 }; tr.f = { angulo: 0, apod: 'hann' };
    const ref = G.criar('caixa'); ref.pos = [0, 0, -100]; ref.d = { lx: 300, ly: 300, lz: 10 }; ref.material = placa;
    return estado({ estudo: 'ondas', dim: '2d', plano: 'xz', ondas: { tipo: tipo || 'em', forma: 'burst', fc: 3e9, ciclos: 4, amplitude: 1 }, meio: { material: 'ar', margem: 10 }, objetos: [tr, ref] });
}
teste('Transdutor emite só para a frente (sem alvo quase nada volta)', () => { const r = N.resolver(Mh.montar(cenaOnda('ar'))).resumo; const f = r.energiaRetorno / r.energiaInjetada; if (f > 0.03) throw new Error('retorno ' + f); return (100 * f).toFixed(2) + ' %'; });
teste('Placa metálica devolve eco no tempo de ida e volta', () => {
    const R = N.resolver(Mh.montar(cenaOnda('cobre'))), e = R.campo.eco; let m = 0, bi = 0; for (let i = 0; i < e.length; i++) if (Math.abs(e[i]) > m) { m = Math.abs(e[i]); bi = i; }
    const t = bi * R.resumo.dt - N.duracaoSinal({ forma: 'burst', ciclos: 4, fc: 3e9 }) / 2;
    if (R.resumo.energiaRetorno / R.resumo.energiaInjetada < 0.2) throw new Error('eco fraco');
    return perto(t, 2 * 0.194 / 299792458, 0.12, 't');
});
teste('Velocidade da onda no vidro (εr = 6) pela chegada', () => {
    const tr = G.criar('transdutor'); tr.pos = [0, 0, 60]; tr.rot = [180, 0, 0]; tr.d = { abertura: 200, esp: 2 }; tr.f = { angulo: 0, apod: 'uniforme' };
    const s = G.criar('caixa'); s.pos = [0, 0, -40]; s.d = { lx: 260, ly: 260, lz: 160 }; s.material = 'vidro';
    const r1 = G.criar('receptor'); r1.pos = [0, 0, -20]; const r2 = G.criar('receptor'); r2.pos = [0, 0, -60];
    const R = N.resolver(Mh.montar(estado({ estudo: 'ondas', dim: '2d', plano: 'xz', ondas: { tipo: 'em', forma: 'burst', fc: 3e9, ciclos: 3 }, meio: { material: 'ar', margem: 5 }, objetos: [tr, s, r1, r2] })));
    const pr = s2 => { for (let i = 0; i < s2.length; i++) if (Math.abs(s2[i]) > 0.05) return i * R.resumo.dt; };
    return perto(0.04 / (pr(R.campo.receptores[1].s) - pr(R.campo.receptores[0].s)), 299792458 / Math.sqrt(6), 0.06, 'v');
});
teste('Acústica 2D roda e devolve eco de parede de concreto', () => {
    const e = cenaOnda('concreto', 'acustica'); e.ondas.fc = 20e3; e.objetos[0].d.abertura = 60; e.malha = { qualidade: 'rapida' };
    const r = N.resolver(Mh.montar(e)).resumo; if (!(r.energiaRetorno / r.energiaInjetada > 0.05)) throw new Error('sem eco'); return (100 * r.energiaRetorno / r.energiaInjetada).toFixed(1) + ' % voltou';
});
teste('Exemplos montam sem erro', () => {
    global.Geometria = G; global.Materiais = M;
    const src = require('fs').readFileSync(path.join(__dirname, '../js/exemplos.js'), 'utf8');
    const Ex = new Function('Geometria', src + '; return Exemplos;')(G);
    for (const e of Ex.LISTA) Mh.montar(e.criar());
    return Ex.LISTA.length + ' exemplos';
});

console.log('\n' + ok + ' de ' + (ok + falhas) + ' passaram.');
process.exit(falhas ? 1 : 0);
