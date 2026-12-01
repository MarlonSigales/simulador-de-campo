/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * GEOMETRIA — primitivas 3D (em mm no projeto), conjuntos paramétricos (capacitores, sensor interdigitado,
 * solenoide com êmbolo, motor, transdutor...), transformações e funções de distância com sinal (SDF).
 * Fábrica (function moduloGeometria) para rodar também no Web Worker.
 */
'use strict';

function moduloGeometria() {
    const RAD = Math.PI / 180;

    /* ---------- tipos de primitiva ---------- */
    const TIPOS = {
        caixa:      { nome: 'Caixa', dims: [['lx', 'Comprimento x', 20], ['ly', 'Largura y', 20], ['lz', 'Altura z', 10]] },
        cilindro:   { nome: 'Cilindro', dims: [['r', 'Raio', 10], ['h', 'Altura (eixo z local)', 20]] },
        tubo:       { nome: 'Tubo', dims: [['ri', 'Raio interno', 8], ['re', 'Raio externo', 10], ['h', 'Altura (eixo z local)', 20]] },
        esfera:     { nome: 'Esfera', dims: [['r', 'Raio', 10]] },
        setor:      { nome: 'Setor de tubo', dims: [['ri', 'Raio interno', 8], ['re', 'Raio externo', 12], ['h', 'Altura', 20], ['a0', 'Ângulo inicial (°)', 0], ['da', 'Abertura (°)', 45]] },
        toro:       { nome: 'Toro', dims: [['R', 'Raio maior', 15], ['r', 'Raio menor', 4]] },
        bobina:     { nome: 'Bobina (enrolamento)', dims: [['ri', 'Raio interno', 6], ['re', 'Raio externo', 10], ['h', 'Comprimento', 20]] },
        transdutor: { nome: 'Transdutor (antena / sonda)', dims: [['abertura', 'Abertura (diâmetro)', 20], ['esp', 'Espessura', 2]] },
        receptor:   { nome: 'Receptor (ponto de escuta)', dims: [['r', 'Raio', 1.5]] }
    };

    /* papéis possíveis por estudo */
    const PAPEIS = {
        meio:       'Meio / dielétrico / núcleo',
        eletrodo:   'Eletrodo (potencial)',
        terra:      'Eletrodo terra (0 V)',
        bobina:     'Bobina (corrente)',
        condutor:   'Condutor reto (corrente no eixo z local)',
        ima:        'Ímã permanente',
        corpo:      'Corpo móvel (calcular força / torque)',
        transdutor: 'Transdutor emissor/receptor',
        receptor:   'Receptor'
    };

    function novoId() { return 'o' + Math.random().toString(36).slice(2, 9); }

    /* ---------- rotações: Euler XYZ em graus, R = Rz·Ry·Rx ---------- */
    function matRot(r) {
        const [a, b, c] = [(r[0] || 0) * RAD, (r[1] || 0) * RAD, (r[2] || 0) * RAD];
        const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
        return [cb * cc, sa * sb * cc - ca * sc, ca * sb * cc + sa * sc,
                cb * sc, sa * sb * sc + ca * cc, ca * sb * sc - sa * cc,
                -sb, sa * cb, ca * cb];
    }
    function mulM(A, B) { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; }
    function mulV(A, v) { return [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]]; }
    function mulTV(A, v) { return [A[0] * v[0] + A[3] * v[1] + A[6] * v[2], A[1] * v[0] + A[4] * v[1] + A[7] * v[2], A[2] * v[0] + A[5] * v[1] + A[8] * v[2]]; }
    /** Ângulos de Euler XYZ (graus) de uma matriz R = Rz·Ry·Rx. */
    function eulerDe(R) {
        const sb = -R[6], b = Math.asin(Math.max(-1, Math.min(1, sb)));
        let a, c;
        if (Math.abs(sb) < 0.99999) { a = Math.atan2(R[7], R[8]); c = Math.atan2(R[3], R[0]); }
        else { a = Math.atan2(-R[5], R[4]); c = 0; }
        return [a / RAD, b / RAD, c / RAD].map(v => Math.round(v * 1e6) / 1e6);
    }

    /* ---------- funções de distância com sinal (coordenadas locais, mm) ---------- */
    function sdBox2(px, pz) { const qx = px, qz = pz; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0); }
    function sdfLocal(t, d, p) {
        const x = p[0], y = p[1], z = p[2];
        switch (t) {
            case 'caixa': {
                const qx = Math.abs(x) - d.lx / 2, qy = Math.abs(y) - d.ly / 2, qz = Math.abs(z) - d.lz / 2;
                return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
            }
            case 'cilindro': return sdBox2(Math.hypot(x, y) - d.r, Math.abs(z) - d.h / 2);
            case 'transdutor': return sdBox2(Math.hypot(x, y) - d.abertura / 2, Math.abs(z) - d.esp / 2);
            case 'tubo': case 'bobina': {
                const rho = Math.hypot(x, y);
                return sdBox2(Math.abs(rho - (d.ri + d.re) / 2) - (d.re - d.ri) / 2, Math.abs(z) - d.h / 2);
            }
            case 'setor': {
                const rho = Math.hypot(x, y);
                const base = sdBox2(Math.abs(rho - (d.ri + d.re) / 2) - (d.re - d.ri) / 2, Math.abs(z) - d.h / 2);
                if (d.da >= 360) return base;
                let a = Math.atan2(y, x) / RAD - d.a0; a = ((a % 360) + 360) % 360;
                const meio = d.da / 2, dev = Math.abs(a - meio) > 180 ? 360 - Math.abs(a - meio) : Math.abs(a - meio);
                const ang = (dev - meio) * RAD;                        // > 0 fora da cunha
                const dw = rho * Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, ang)));
                return Math.max(base, dw);
            }
            case 'esfera': case 'receptor': return Math.hypot(x, y, z) - d.r;
            case 'toro': return Math.hypot(Math.hypot(x, y) - d.R, z) - d.r;
        }
        return 1e9;
    }
    /** Caixa envolvente local (mm). */
    function caixaLocal(t, d) {
        switch (t) {
            case 'caixa': return [d.lx / 2, d.ly / 2, d.lz / 2];
            case 'cilindro': return [d.r, d.r, d.h / 2];
            case 'transdutor': return [d.abertura / 2, d.abertura / 2, d.esp / 2];
            case 'tubo': case 'bobina': case 'setor': return [d.re, d.re, d.h / 2];
            case 'esfera': case 'receptor': return [d.r, d.r, d.r];
            case 'toro': return [d.R + d.r, d.R + d.r, d.r];
        }
        return [1, 1, 1];
    }

    /* ---------- conjuntos paramétricos ---------- */
    // cada parâmetro: [chave, rótulo, padrão, unidade ou 'material']
    const CONJUNTOS = {
        cap_cilindrico: {
            nome: 'Capacitor cilíndrico (tubos coaxiais)', estudo: 'eletrico',
            params: [['ri_in', 'Raio interno do tubo central (0 = maciço)', 0, 'mm'], ['e_in', 'Espessura do tubo central', 3, 'mm'],
                     ['ri_out', 'Raio interno do tubo externo', 25, 'mm'], ['e_out', 'Espessura do tubo externo', 2, 'mm'],
                     ['h', 'Comprimento dos eletrodos', 100, 'mm'], ['h_meio', 'Altura do meio entre os tubos', 100, 'mm'],
                     ['mat_eletrodo', 'Material dos eletrodos', 'inox', 'material'], ['mat_meio', 'Material entre os tubos', 'soja', 'material'],
                     ['V', 'Tensão no tubo central (amplitude)', 5, 'V']],
            gerar(p) {
                const rc = p.ri_in + p.e_in, o = [];
                o.push({ nome: 'Meio entre os tubos', tipo: 'tubo', papel: 'meio', material: p.mat_meio, pos: [0, 0, (p.h_meio - p.h) / 2], d: { ri: rc, re: p.ri_out, h: p.h_meio } });
                if (p.ri_in > 0) o.push({ nome: 'Tubo central', tipo: 'tubo', papel: 'eletrodo', material: p.mat_eletrodo, pos: [0, 0, 0], d: { ri: p.ri_in, re: rc, h: p.h }, f: { potencial: p.V, fase: 0 } });
                else o.push({ nome: 'Eletrodo central', tipo: 'cilindro', papel: 'eletrodo', material: p.mat_eletrodo, pos: [0, 0, 0], d: { r: rc, h: p.h }, f: { potencial: p.V, fase: 0 } });
                o.push({ nome: 'Tubo externo', tipo: 'tubo', papel: 'terra', material: p.mat_eletrodo, pos: [0, 0, 0], d: { ri: p.ri_out, re: p.ri_out + p.e_out, h: p.h } });
                return o;
            }
        },
        cap_placas: {
            nome: 'Capacitor de placas paralelas', estudo: 'eletrico',
            params: [['lx', 'Comprimento das placas', 40, 'mm'], ['ly', 'Largura das placas', 40, 'mm'], ['gap', 'Distância entre as placas', 5, 'mm'],
                     ['esp', 'Espessura das placas', 1, 'mm'], ['mat_eletrodo', 'Material das placas', 'cobre', 'material'],
                     ['mat_meio', 'Material entre as placas', 'ar', 'material'], ['V', 'Tensão na placa superior', 5, 'V']],
            gerar(p) {
                const zc = p.gap / 2 + p.esp / 2;
                return [
                    { nome: 'Meio entre as placas', tipo: 'caixa', papel: 'meio', material: p.mat_meio, pos: [0, 0, 0], d: { lx: p.lx, ly: p.ly, lz: p.gap } },
                    { nome: 'Placa superior', tipo: 'caixa', papel: 'eletrodo', material: p.mat_eletrodo, pos: [0, 0, zc], d: { lx: p.lx, ly: p.ly, lz: p.esp }, f: { potencial: p.V, fase: 0 } },
                    { nome: 'Placa inferior', tipo: 'caixa', papel: 'terra', material: p.mat_eletrodo, pos: [0, 0, -zc], d: { lx: p.lx, ly: p.ly, lz: p.esp } }
                ];
            }
        },
        ide: {
            nome: 'Sensor interdigitado (eletrodos em pente)', estudo: 'eletrico',
            params: [['n', 'Número de dedos', 8, ''], ['w', 'Largura do dedo (trilha)', 0.5, 'mm'], ['gap', 'Distância entre trilhas', 0.5, 'mm'],
                     ['comp', 'Comprimento do dedo', 10, 'mm'], ['esp', 'Espessura da trilha', 0.035, 'mm'], ['wb', 'Largura do barramento', 1, 'mm'],
                     ['esp_sub', 'Espessura do substrato', 1.6, 'mm'], ['margem', 'Margem do substrato', 2, 'mm'],
                     ['mat_sub', 'Material do substrato (placa)', 'fr4', 'material'], ['mat_trilha', 'Material das trilhas', 'cobre', 'material'],
                     ['mat_meio', 'Material do entorno', 'solo', 'material'], ['h_meio', 'Espessura do entorno', 6, 'mm'],
                     ['enterrado', 'Entorno também por baixo (1 = enterrado)', 0, ''], ['V', 'Tensão no pente A', 5, 'V']],
            gerar(p) {
                const n = Math.max(2, Math.round(p.n)), X = n * p.w + (n - 1) * p.gap, L = p.comp + p.gap;
                const Lx = X + 2 * p.margem, Ly = L + 2 * p.wb + 2 * p.margem, o = [];
                if (p.h_meio > 0) {
                    if (p.enterrado >= 0.5) o.push({ nome: 'Entorno', tipo: 'caixa', papel: 'meio', material: p.mat_meio, pos: [0, 0, (p.esp - p.esp_sub) / 2], d: { lx: Lx + 2 * p.h_meio, ly: Ly + 2 * p.h_meio, lz: p.esp_sub + p.esp + 2 * p.h_meio } });
                    else o.push({ nome: 'Entorno', tipo: 'caixa', papel: 'meio', material: p.mat_meio, pos: [0, 0, p.h_meio / 2], d: { lx: Lx, ly: Ly, lz: p.h_meio } });
                }
                o.push({ nome: 'Substrato', tipo: 'caixa', papel: 'meio', material: p.mat_sub, pos: [0, 0, -p.esp_sub / 2], d: { lx: Lx, ly: Ly, lz: p.esp_sub } });
                const zt = p.esp / 2;
                for (let k = 0; k < n; k++) {
                    const x = -X / 2 + p.w / 2 + k * (p.w + p.gap), A = k % 2 === 0;
                    const y0 = A ? -L / 2 + p.gap : -L / 2, y1 = A ? L / 2 : L / 2 - p.gap;
                    o.push({ nome: (A ? 'Dedo A' : 'Dedo B') + ' ' + (k + 1), tipo: 'caixa', papel: A ? 'eletrodo' : 'terra', material: p.mat_trilha,
                             pos: [x, (y0 + y1) / 2, zt], d: { lx: p.w, ly: y1 - y0, lz: p.esp }, f: { potencial: p.V, fase: 0 } });
                }
                o.push({ nome: 'Barramento A', tipo: 'caixa', papel: 'eletrodo', material: p.mat_trilha, pos: [0, L / 2 + p.wb / 2, zt], d: { lx: X, ly: p.wb, lz: p.esp }, f: { potencial: p.V, fase: 0 } });
                o.push({ nome: 'Barramento B', tipo: 'caixa', papel: 'terra', material: p.mat_trilha, pos: [0, -L / 2 - p.wb / 2, zt], d: { lx: X, ly: p.wb, lz: p.esp } });
                return o;
            }
        },
        solenoide_embolo: {
            nome: 'Solenoide com êmbolo (atuador)', estudo: 'magnetico',
            params: [['ri', 'Raio interno da bobina', 6, 'mm'], ['re', 'Raio externo da bobina', 14, 'mm'], ['h', 'Comprimento da bobina', 30, 'mm'],
                     ['N', 'Espiras', 500, ''], ['I', 'Corrente', 1, 'A'], ['r_emb', 'Raio do êmbolo', 5, 'mm'], ['L_emb', 'Comprimento do êmbolo', 30, 'mm'],
                     ['z_emb', 'Posição do êmbolo (deslocamento)', 10, 'mm'], ['mat_emb', 'Material do êmbolo', 'aco', 'material'],
                     ['carcaca', 'Carcaça de aço (1 = sim)', 1, ''], ['esp_carc', 'Espessura da carcaça', 2, 'mm'], ['mat_carc', 'Material da carcaça', 'aco', 'material']],
            gerar(p) {
                const o = [], f = 0.5;
                if (p.carcaca >= 0.5) {
                    const R1 = p.re + f, R2 = R1 + p.esp_carc, H = p.h + 2 * f;
                    o.push({ nome: 'Carcaça (tubo)', tipo: 'tubo', papel: 'meio', material: p.mat_carc, pos: [0, 0, 0], d: { ri: R1, re: R2, h: H + 2 * p.esp_carc } });
                    o.push({ nome: 'Carcaça (tampa superior)', tipo: 'tubo', papel: 'meio', material: p.mat_carc, pos: [0, 0, H / 2 + p.esp_carc / 2], d: { ri: p.r_emb + 0.3, re: R1, h: p.esp_carc } });
                    o.push({ nome: 'Carcaça (fundo e polo fixo)', tipo: 'cilindro', papel: 'meio', material: p.mat_carc, pos: [0, 0, -H / 2 - p.esp_carc / 2], d: { r: R1, h: p.esp_carc } });
                }
                o.push({ nome: 'Bobina', tipo: 'bobina', papel: 'bobina', material: 'cobre', pos: [0, 0, 0], d: { ri: p.ri, re: p.re, h: p.h }, f: { espiras: p.N, corrente: p.I } });
                o.push({ nome: 'Êmbolo', tipo: 'cilindro', papel: 'corpo', material: p.mat_emb, pos: [0, 0, p.z_emb], d: { r: p.r_emb, h: p.L_emb }, grupo: 'movel' });
                return o;
            }
        },
        indutor_nucleo: {
            nome: 'Indutor com núcleo', estudo: 'magnetico',
            params: [['ri', 'Raio interno da bobina', 5, 'mm'], ['re', 'Raio externo da bobina', 8, 'mm'], ['h', 'Comprimento da bobina', 25, 'mm'],
                     ['N', 'Espiras', 100, ''], ['I', 'Corrente', 1, 'A'], ['r_nuc', 'Raio do núcleo', 4, 'mm'], ['L_nuc', 'Comprimento do núcleo', 35, 'mm'],
                     ['mat_nuc', 'Material do núcleo', 'ferrite', 'material']],
            gerar(p) {
                const o = [];
                if (p.r_nuc > 0 && p.L_nuc > 0) o.push({ nome: 'Núcleo', tipo: 'cilindro', papel: 'meio', material: p.mat_nuc, pos: [0, 0, 0], d: { r: p.r_nuc, h: p.L_nuc } });
                o.push({ nome: 'Bobina', tipo: 'bobina', papel: 'bobina', material: 'cobre', pos: [0, 0, 0], d: { ri: p.ri, re: p.re, h: p.h }, f: { espiras: p.N, corrente: p.I } });
                return o;
            }
        },
        motor_pm: {
            nome: 'Motor de ímãs permanentes (seção extrudada)', estudo: 'magnetico',
            params: [['ranhuras', 'Número de ranhuras', 12, ''], ['polos', 'Número de polos', 4, ''], ['r_ext', 'Raio externo do estator', 50, 'mm'],
                     ['r_int', 'Raio interno do estator', 26, 'mm'], ['prof', 'Profundidade da ranhura', 12, 'mm'], ['abert', 'Fração da ranhura (0 a 1)', 0.5, ''],
                     ['r_rot', 'Raio do rotor (com ímãs)', 24.5, 'mm'], ['esp_ima', 'Espessura do ímã', 4, 'mm'], ['arco', 'Fração do polo coberta pelo ímã', 0.8, ''],
                     ['comp', 'Comprimento do pacote', 40, 'mm'], ['Nr', 'Espiras por ranhura', 30, ''], ['Ipk', 'Corrente de pico', 5, 'A'],
                     ['ang_rot', 'Ângulo do rotor (mecânico)', 0, '°'], ['gama', 'Ângulo de carga da corrente (90° = torque máximo)', 90, '°'],
                     ['sinc', 'Corrente acompanha o rotor (1 = sim)', 1, ''],
                     ['mat_ferro', 'Material do ferro', 'aco_silicio', 'material'], ['mat_ima', 'Material do ímã', 'ndfeb', 'material']],
            gerar(p) {
                const o = [], Q = Math.max(3, Math.round(p.ranhuras)), P = Math.max(2, 2 * Math.round(p.polos / 2));
                o.push({ nome: 'Estator', tipo: 'tubo', papel: 'meio', material: p.mat_ferro, pos: [0, 0, 0], d: { ri: p.r_int, re: p.r_ext, h: p.comp } });
                const passo = 360 / Q, fases = ['A', '-C', 'B', '-A', 'C', '-B'];
                const th = (p.sinc >= 0.5 ? p.ang_rot * P / 2 : 0) + p.gama + 90;
                const Iph = { A: p.Ipk * Math.cos(th * RAD), B: p.Ipk * Math.cos((th - 120) * RAD), C: p.Ipk * Math.cos((th + 120) * RAD) };
                for (let k = 0; k < Q; k++) {
                    const fase = fases[k % 6];
                    const sinal = fase[0] === '-' ? -1 : 1, nome = fase.replace('-', '');
                    o.push({ nome: 'Ranhura ' + (k + 1) + ' (' + fase + ')', tipo: 'setor', papel: 'condutor', material: 'cobre', pos: [0, 0, 0],
                             d: { ri: p.r_int, re: p.r_int + p.prof, h: p.comp, a0: k * passo - passo * p.abert / 2, da: passo * p.abert },
                             f: { corrente: sinal * p.Nr * Iph[nome], fasePhase: fase, espiras: 1 } });
                }
                o.push({ nome: 'Rotor (ferro)', tipo: 'cilindro', papel: 'corpo', material: p.mat_ferro, pos: [0, 0, 0], d: { r: p.r_rot - p.esp_ima, h: p.comp }, grupo: 'rotor' });
                const pp = 360 / P;
                for (let k = 0; k < P; k++) {
                    const c = k * pp + p.ang_rot;
                    o.push({ nome: 'Ímã ' + (k + 1) + (k % 2 ? ' (S)' : ' (N)'), tipo: 'setor', papel: 'corpo', material: p.mat_ima, pos: [0, 0, 0],
                             d: { ri: p.r_rot - p.esp_ima, re: p.r_rot, h: p.comp, a0: c - pp * p.arco / 2, da: pp * p.arco },
                             f: { mag: k % 2 ? '-radial' : 'radial' }, grupo: 'rotor' });
                }
                return o;
            }
        },
        perfil_solo: {
            nome: 'Perfil de solo em camadas (com objeto enterrado)', estudo: 'ondas',
            params: [['larg', 'Largura do perfil', 400, 'mm'], ['esp1', 'Espessura da camada 1', 60, 'mm'], ['mat1', 'Material da camada 1', 'solo', 'material'],
                     ['esp2', 'Espessura da camada 2', 120, 'mm'], ['mat2', 'Material da camada 2', 'solo', 'material'],
                     ['r_obj', 'Raio do objeto enterrado (0 = sem)', 15, 'mm'], ['prof_obj', 'Profundidade do objeto', 110, 'mm'], ['mat_obj', 'Material do objeto', 'pvc', 'material']],
            gerar(p) {
                const o = [];
                o.push({ nome: 'Camada 2', tipo: 'caixa', papel: 'meio', material: p.mat2, pos: [0, 0, -p.esp1 - p.esp2 / 2], d: { lx: p.larg, ly: p.larg, lz: p.esp2 } });
                o.push({ nome: 'Camada 1 (superfície)', tipo: 'caixa', papel: 'meio', material: p.mat1, pos: [0, 0, -p.esp1 / 2], d: { lx: p.larg, ly: p.larg, lz: p.esp1 } });
                if (p.r_obj > 0) o.push({ nome: 'Objeto enterrado', tipo: 'cilindro', papel: 'meio', material: p.mat_obj, pos: [0, 0, -p.prof_obj], rot: [90, 0, 0], d: { r: p.r_obj, h: p.larg } });
                return o;
            }
        },
        silo: {
            nome: 'Tubo ou silo com grãos', estudo: 'ondas',
            params: [['r', 'Raio interno', 80, 'mm'], ['parede', 'Espessura da parede', 3, 'mm'], ['h', 'Altura', 300, 'mm'], ['h_grao', 'Altura dos grãos', 300, 'mm'],
                     ['mat_parede', 'Material da parede', 'pvc', 'material'], ['mat_grao', 'Material dos grãos', 'soja', 'material']],
            gerar(p) {
                return [
                    { nome: 'Grãos', tipo: 'cilindro', papel: 'meio', material: p.mat_grao, pos: [0, 0, (p.h_grao - p.h) / 2], d: { r: p.r, h: p.h_grao } },
                    { nome: 'Parede', tipo: 'tubo', papel: 'meio', material: p.mat_parede, pos: [0, 0, 0], d: { ri: p.r, re: p.r + p.parede, h: p.h } }
                ];
            }
        }
    };
    // a distribuição de fases do motor: enrolamento concentrado/distribuído simples por sequência A,-C,B,-A,C,-B
    CONJUNTOS.motor_pm.gerar = (function (orig) {
        return function (p) {
            const o = orig(p), Q = Math.max(3, Math.round(p.ranhuras)), P = Math.max(2, 2 * Math.round(p.polos / 2));
            const fases = ['A', '-C', 'B', '-A', 'C', '-B'];
            const th = (p.sinc >= 0.5 ? p.ang_rot * P / 2 : 0) + p.gama + 90;
            const Iph = { A: p.Ipk * Math.cos(th * RAD), B: p.Ipk * Math.cos((th - 120) * RAD), C: p.Ipk * Math.cos((th + 120) * RAD) };
            let k = 0;
            for (const s of o) if (s.papel === 'condutor') {
                // fase pela posição elétrica do centro da ranhura (60° elétricos por setor de fase)
                const angE = (k * 360 / Q) * P / 2, idx = Math.floor((((angE + 30) % 360) + 360) % 360 / 60);
                const fase = fases[idx], sinal = fase[0] === '-' ? -1 : 1;
                s.nome = 'Ranhura ' + (k + 1) + ' (' + fase + ')';
                s.f = { corrente: sinal * p.Nr * Iph[fase.replace('-', '')], fasePhase: fase, espiras: 1, Nr: p.Nr };
                k++;
            }
            return o;
        };
    })(CONJUNTOS.motor_pm.gerar);

    function paramsPadrao(sub) { const p = {}; for (const [k, , v] of CONJUNTOS[sub].params) p[k] = v; return p; }

    /** Cria um objeto novo (primitiva ou conjunto). */
    function criar(tipo, extra) {
        if (CONJUNTOS[tipo]) return Object.assign({ id: novoId(), nome: CONJUNTOS[tipo].nome, tipo: 'conjunto', sub: tipo, pos: [0, 0, 0], rot: [0, 0, 0], p: paramsPadrao(tipo), visivel: true }, extra || {});
        const d = {}; for (const [k, , v] of TIPOS[tipo].dims) d[k] = v;
        const papel = tipo === 'bobina' ? 'bobina' : tipo === 'transdutor' ? 'transdutor' : tipo === 'receptor' ? 'receptor' : 'meio';
        const o = { id: novoId(), nome: TIPOS[tipo].nome, tipo, papel, material: tipo === 'bobina' ? 'cobre' : 'pvc', pos: [0, 0, 0], rot: [0, 0, 0], d, f: {}, visivel: true };
        if (tipo === 'bobina') o.f = { espiras: 100, corrente: 1 };
        if (tipo === 'transdutor') o.f = { angulo: 0, inclinacao: 0, apod: 'hann' };
        return Object.assign(o, extra || {});
    }

    /**
     * Expande o projeto em primitivas com transformação mundial (R, t em mm), na ordem de prioridade
     * (o que vem depois na lista prevalece onde há sobreposição).
     */
    function expandir(objetos) {
        const saida = [];
        for (const ob of objetos || []) {
            if (ob.visivel === false) continue;
            const R0 = matRot(ob.rot || [0, 0, 0]), t0 = ob.pos || [0, 0, 0];
            if (ob.tipo === 'conjunto') {
                const def = CONJUNTOS[ob.sub]; if (!def) continue;
                const p = Object.assign(paramsPadrao(ob.sub), ob.p || {});
                def.gerar(p).forEach((c, i) => {
                    const Rc = matRot(c.rot || [0, 0, 0]), R = mulM(R0, Rc), tc = mulV(R0, c.pos || [0, 0, 0]);
                    saida.push(Object.assign({ f: {} }, c, { id: ob.id + '#' + i, origem: ob.id, origemNome: ob.nome, R, t: [t0[0] + tc[0], t0[1] + tc[1], t0[2] + tc[2]] }));
                });
            } else {
                saida.push(Object.assign({}, ob, { f: ob.f || {}, origem: ob.id, origemNome: ob.nome, R: R0, t: t0.slice() }));
            }
        }
        return saida;
    }

    function local(pr, p) { return mulTV(pr.R, [p[0] - pr.t[0], p[1] - pr.t[1], p[2] - pr.t[2]]); }
    function sdf(pr, p) { return sdfLocal(pr.tipo, pr.d, local(pr, p)); }
    function contem(pr, p) { return sdf(pr, p) <= 1e-9; }

    /** Caixa envolvente mundial [min3, max3] (mm). */
    function caixaMundial(pr) {
        const h = caixaLocal(pr.tipo, pr.d), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (let s = 0; s < 8; s++) {
            const v = mulV(pr.R, [(s & 1 ? 1 : -1) * h[0], (s & 2 ? 1 : -1) * h[1], (s & 4 ? 1 : -1) * h[2]]);
            for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], v[a] + pr.t[a]); mx[a] = Math.max(mx[a], v[a] + pr.t[a]); }
        }
        return [mn, mx];
    }
    /** Pontos de quebra exatos para a malha (faces alinhadas aos eixos) por eixo. */
    function quebras(pr) {
        const ax = [[], [], []], [mn, mx] = caixaMundial(pr);
        for (let a = 0; a < 3; a++) ax[a].push(mn[a], mx[a]);
        // eixo local alinhado com eixo mundial: acrescenta raios internos e centro
        const ez = [pr.R[2], pr.R[5], pr.R[8]];
        const alinhado = Math.max(Math.abs(ez[0]), Math.abs(ez[1]), Math.abs(ez[2])) > 0.999999;
        if (alinhado && (pr.tipo === 'tubo' || pr.tipo === 'bobina' || pr.tipo === 'setor')) {
            for (let a = 0; a < 3; a++) if (Math.abs(ez[a]) < 0.5) ax[a].push(pr.t[a] - pr.d.ri, pr.t[a] + pr.d.ri);
        }
        return ax;
    }

    /** Eixo local z em coordenadas mundiais (unitário). */
    function eixoZ(pr) { return [pr.R[2], pr.R[5], pr.R[8]]; }

    /**
     * Densidade de corrente J (A/mm², vetor mundial) no ponto p (mm) para bobinas e condutores.
     * Bobina: corrente azimutal em torno do eixo z local, N·I espalhado na seção (re − ri)·h.
     * Condutor: corrente ao longo do eixo z local, I/área (a área real é corrigida depois, na malha).
     */
    function densidadeCorrente(pr, p) {
        if (pr.papel === 'bobina') {
            const l = local(pr, p), rho = Math.hypot(l[0], l[1]); if (rho < 1e-12) return [0, 0, 0];
            const Jm = (pr.f.espiras || 0) * (pr.f.corrente || 0) / ((pr.d.re - pr.d.ri) * pr.d.h);
            return mulV(pr.R, [-l[1] / rho * Jm, l[0] / rho * Jm, 0]);
        }
        if (pr.papel === 'condutor') { const e = eixoZ(pr); return [e[0], e[1], e[2]]; }   // direção; módulo na malha
        return [0, 0, 0];
    }

    /** Remanência (T, vetor mundial) de um ímã no ponto p. */
    function remanencia(pr, p, Br) {
        const m = (pr.f && pr.f.mag) || 'z';
        if (m === 'radial' || m === '-radial') {
            const l = local(pr, p), rho = Math.hypot(l[0], l[1]); if (rho < 1e-12) return [0, 0, 0];
            const s = m === 'radial' ? 1 : -1;
            return mulV(pr.R, [s * Br * l[0] / rho, s * Br * l[1] / rho, 0]);
        }
        const dir = { z: [0, 0, 1], '-z': [0, 0, -1], x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0] }[m] || [0, 0, 1];
        return mulV(pr.R, [Br * dir[0], Br * dir[1], Br * dir[2]]);
    }

    /**
     * Filamentos de uma bobina (para Biot–Savart): espiras circulares em metros, cada uma com N·I/nf ampères-espira.
     */
    function filamentosBobina(pr, nr, nz) {
        const N = pr.f.espiras || 0, I = pr.f.corrente || 0, out = [];
        nr = nr || 3; nz = nz || Math.max(2, Math.min(16, Math.round(N)));
        const ez = eixoZ(pr);
        for (let a = 0; a < nr; a++) for (let b = 0; b < nz; b++) {
            const r = pr.d.ri + (a + 0.5) * (pr.d.re - pr.d.ri) / nr, z = -pr.d.h / 2 + (b + 0.5) * pr.d.h / nz;
            const c = mulV(pr.R, [0, 0, z]);
            out.push({ c: [(pr.t[0] + c[0]) * 1e-3, (pr.t[1] + c[1]) * 1e-3, (pr.t[2] + c[2]) * 1e-3], n: ez, R: r * 1e-3,
                       I: N * I / (nr * nz), gmd: 0.2235 * ((pr.d.re - pr.d.ri) / nr + pr.d.h / nz) * 1e-3, ux: mulV(pr.R, [1, 0, 0]), uy: mulV(pr.R, [0, 1, 0]) });
        }
        return out;
    }

    return { TIPOS, PAPEIS, CONJUNTOS, RAD, novoId, criar, paramsPadrao, matRot, mulM, mulV, mulTV, eulerDe, expandir, local, sdf, sdfLocal,
             contem, caixaLocal, caixaMundial, quebras, eixoZ, densidadeCorrente, remanencia, filamentosBobina };
}

var Geometria = moduloGeometria();
if (typeof module !== 'undefined') module.exports = Geometria;
