/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 * EXEMPLOS prontos (um por tipo de estudo) e o projeto vazio.
 */
'use strict';

const Exemplos = (function () {
    function base(extra) {
        return Object.assign({
            versao: 1, nome: 'Sem título', estudo: 'eletrico', dim: '3d', plano: 'xy', corte: 0, profundidade: 0,
            eletrico: { modo: 'ac', f: 100e3, amplitude: 1 },
            magnetico: { escalaCorrente: 1 },
            ondas: { tipo: 'em', forma: 'pulso', fc: 1e9, bw: 0.6, ciclos: 5, harmonicas: 7, f2: 2e9, duracao: 0, amplitude: 1, polarizacao: 0, tempo: 1 },
            meio: { material: 'ar', margem: 50, formato: 'caixa', fechamento: 'aberto', dominio: null },
            malha: { qualidade: 'normal', hmin: 0 },
            objetos: [], materiais: [],
            varredura: { p1: '', ini: 0, fim: 1, n: 8, log: false, p2: '', v2: '', saidas: [] }
        }, extra || {});
    }
    function obj(tipo, extra) { return Geometria.criar(tipo, extra); }
    function conj(sub, p, extra) { const o = Geometria.criar(sub, extra); Object.assign(o.p, p || {}); return o; }

    const LISTA = [
        { id: 'soja', estudo: 'eletrico', nome: 'Capacitor cilíndrico com soja', desc: 'Tubo central e tubo externo com soja entre eles: capacitância e condutância contra frequência e umidade.',
          criar: () => base({ nome: 'Capacitor cilíndrico com soja', estudo: 'eletrico', dim: 'axi', eletrico: { modo: 'ac', f: 100e3, amplitude: 1 }, meio: { material: 'ar', margem: 40, formato: 'caixa', fechamento: 'aberto' },
              objetos: [conj('cap_cilindrico', { mat_meio: 'soja', mat_eletrodo: 'inox', ri_in: 0, e_in: 6, ri_out: 40, e_out: 2, h: 150, h_meio: 150, V: 5 }, { nome: 'Sensor cilíndrico' })],
              varredura: { p1: 'g:f', ini: 1e3, fim: 10e6, n: 13, log: true, p2: 'm:soja:M', v2: '10; 13; 16; 20', saidas: ['C', 'G', 'tand'] } }) },
        { id: 'ide', estudo: 'eletrico', nome: 'Sensor interdigitado no solo', desc: 'Pente de trilhas em FR-4 coberto de solo: corte transversal aos dedos; varie a distância entre trilhas e a umidade.',
          criar: () => base({ nome: 'Sensor interdigitado no solo', estudo: 'eletrico', dim: '2d', plano: 'xz', corte: 0, eletrico: { modo: 'ac', f: 1e6, amplitude: 1 }, meio: { material: 'ar', margem: 30, formato: 'caixa', fechamento: 'aberto' },
              objetos: [conj('ide', { n: 8, w: 0.5, gap: 0.5, comp: 10, mat_meio: 'solo', h_meio: 8 }, { nome: 'Sensor IDE' })],
              varredura: { p1: 'm:solo:theta', ini: 5, fim: 40, n: 8, log: false, p2: 'o:0:gap', v2: '0.3; 0.5; 1', saidas: ['C', 'G'] } }) },
        { id: 'placas', estudo: 'eletrico', nome: 'Capacitor de placas (efeito de borda)', desc: 'Placas paralelas em 3D: compare a capacitância com ε·A/d e veja o campo de borda.',
          criar: () => base({ nome: 'Capacitor de placas', estudo: 'eletrico', dim: '3d', eletrico: { modo: 'eletrostatico', f: 0, amplitude: 1 },
              objetos: [conj('cap_placas', { lx: 40, ly: 40, gap: 5, esp: 1, mat_meio: 'ar', V: 10 }, { nome: 'Capacitor de placas' })],
              varredura: { p1: 'o:0:gap', ini: 1, fim: 10, n: 6, log: false, p2: '', v2: '', saidas: ['C'] } }) },
        { id: 'solenoide', estudo: 'magnetico', nome: 'Solenoide com êmbolo (força e dinâmica)', desc: 'Atuador com carcaça de aço: força no êmbolo contra a posição, indutância e movimento com mola.',
          criar: () => base({ nome: 'Solenoide com êmbolo', estudo: 'magnetico', dim: 'axi', meio: { material: 'ar', margem: 80, formato: 'caixa', fechamento: 'aberto' },
              objetos: [conj('solenoide_embolo', { z_emb: 10 }, { nome: 'Atuador solenoide' })],
              varredura: { p1: 'o:0:z_emb', ini: 0, fim: 25, n: 11, log: false, p2: 'o:0:I', v2: '0.5; 1', saidas: ['Fz', 'L'] } }) },
        { id: 'indutor', estudo: 'magnetico', nome: 'Indutor com núcleo de ferrite (3D)', desc: 'Bobina com núcleo: indutância com e sem núcleo e campo em volta.',
          criar: () => base({ nome: 'Indutor com núcleo', estudo: 'magnetico', dim: '3d', meio: { material: 'ar', margem: 80, formato: 'caixa', fechamento: 'aberto' },
              objetos: [conj('indutor_nucleo', {}, { nome: 'Indutor' })],
              varredura: { p1: 'o:0:L_nuc', ini: 0, fim: 40, n: 5, log: false, p2: '', v2: '', saidas: ['L'] } }) },
        { id: 'motor', estudo: 'magnetico', nome: 'Motor de ímãs permanentes (torque)', desc: 'Seção do motor: torque contra o ângulo do rotor, com corrente sincronizada (ou só o torque de relutância).',
          criar: () => base({ nome: 'Motor de ímãs permanentes', estudo: 'magnetico', dim: '2d', plano: 'xy', corte: 0, meio: { material: 'ar', margem: 10, formato: 'caixa', fechamento: 'aberto' },
              objetos: [conj('motor_pm', {}, { nome: 'Motor PM 12 ranhuras / 4 polos' })],
              varredura: { p1: 'o:0:ang_rot', ini: 0, fim: 30, n: 11, log: false, p2: 'o:0:Ipk', v2: '0; 5', saidas: ['T'] } }) },
        { id: 'gpr', estudo: 'ondas', nome: 'Micro-ondas no solo (radar)', desc: 'Pulso de 2,5 GHz descendo no solo em duas camadas com um cano enterrado: eco, feixe e espectro.',
          criar: () => { const tr = obj('transdutor', { nome: 'Antena', pos: [0, 0, 100], rot: [180, 0, 0], d: { abertura: 60, esp: 4 }, f: { angulo: 50, inclinacao: 0, apod: 'uniforme' } });
              return base({ nome: 'Micro-ondas no solo', estudo: 'ondas', dim: '2d', plano: 'xz', corte: 0, ondas: { tipo: 'em', forma: 'pulso', fc: 2.5e9, bw: 0.7, ciclos: 4, harmonicas: 7, f2: 3e9, amplitude: 1, polarizacao: 0, tempo: 1 },
                  meio: { material: 'ar', margem: 5, formato: 'caixa', fechamento: 'aberto' }, objetos: [conj('perfil_solo', { larg: 400, esp1: 50, esp2: 110, r_obj: 18, prof_obj: 90 }, { nome: 'Perfil de solo' }), tr],
                  varredura: { p1: 'm:solo:theta', ini: 5, fim: 35, n: 4, log: false, p2: '', v2: '', saidas: ['retorno', 'absorvida'] } }); } },
        { id: 'silo', estudo: 'ondas', nome: 'Micro-ondas atravessando um tubo de soja', desc: 'Antena de um lado e receptor do outro: quanto da onda de 2,45 GHz atravessa e quanto a soja absorve conforme a umidade.',
          criar: () => { const tr = obj('transdutor', { nome: 'Antena emissora', pos: [-130, 0, 0], rot: [0, 90, 0], d: { abertura: 60, esp: 4 }, f: { angulo: 0, inclinacao: 0, apod: 'hann' } });
              const rc = obj('receptor', { nome: 'Receptor do outro lado', pos: [110, 0, 0] });
              return base({ nome: 'Micro-ondas no tubo de soja', estudo: 'ondas', dim: '2d', plano: 'xy', corte: 0, ondas: { tipo: 'em', forma: 'burst', fc: 2.45e9, bw: 0.6, ciclos: 8, harmonicas: 7, f2: 3e9, amplitude: 1, polarizacao: 0, tempo: 1 },
                  meio: { material: 'ar', margem: 8, formato: 'caixa', fechamento: 'aberto' }, objetos: [conj('silo', { r: 80, parede: 3, h: 300, h_grao: 300 }, { nome: 'Tubo com soja' }), tr, rc],
                  varredura: { p1: 'm:soja:M', ini: 10, fim: 22, n: 4, log: false, p2: '', v2: '', saidas: ['receptor', 'absorvida'] } }); } },
        { id: 'ultrassom', estudo: 'ondas', nome: 'Ultrassom de 40 kHz sobre grãos (som)', desc: 'Sensor ultrassônico no ar sobre a massa de grãos: eco da superfície, harmônicas de uma onda quadrada e feixe.',
          criar: () => { const tr = obj('transdutor', { nome: 'Sensor ultrassônico', pos: [0, 0, 120], rot: [180, 0, 0], d: { abertura: 16, esp: 4 }, f: { angulo: 0, inclinacao: 0, apod: 'uniforme' } });
              const g = obj('caixa', { nome: 'Massa de soja', material: 'soja', pos: [0, 0, -15], d: { lx: 160, ly: 160, lz: 30 } });
              return base({ nome: 'Ultrassom sobre grãos', estudo: 'ondas', dim: '2d', plano: 'xz', corte: 0, ondas: { tipo: 'acustica', forma: 'quadrada', fc: 40e3, bw: 0.6, ciclos: 6, harmonicas: 3, f2: 80e3, amplitude: 1, polarizacao: 0, tempo: 1 },
                  meio: { material: 'ar', margem: 5, formato: 'caixa', fechamento: 'aberto' }, malha: { qualidade: 'normal', hmin: 0 }, objetos: [g, tr],
                  varredura: { p1: 'o:1:pos.2', ini: 80, fim: 160, n: 5, log: false, p2: '', v2: '', saidas: ['tempoEco', 'retorno'] } }); } }
    ];
    return { LISTA, base, porId: id => LISTA.find(e => e.id === id) };
})();
