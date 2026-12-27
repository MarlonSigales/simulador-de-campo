/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * APLICATIVO — fluxo de etapas (Início → Estudo → Desenho 3D → Materiais → Meio e malha → Simular → Variações → Relatório),
 * estado guardado no navegador, exportar/importar .json, mapas de campo, varreduras de parâmetros e relatório.
 */
'use strict';

(function () {
    const CHAVE = 'simuladorCampo.v1';
    const $ = s => document.querySelector(s), esc = Graficos.esc, fmt = Graficos.fmt;
    let estado, sel = null, resultado = null, varRes = null, pilhaDesfazer = [], pilhaRefazer = [], visitou = {};
    let viz = { grandeza: '', normal: 2, pos: -1, log: false, setas: true, contornos: true, regioes: true, quadro: 0, modoOnda: 'quadros', db: false, no3d: false };
    let animacao = null, sonda = null, ultimoMapa = null, matSel = 'soja', vista3dOk = false, rodando = false;

    const ESTUDOS = {
        eletrico: { nome: 'Campo elétrico', icone: '⚡', desc: 'Desenhe os eletrodos e o meio: capacitância, condutância, impedância, campo e perdas (eletrostático, DC ou AC quase-estático).' },
        magnetico: { nome: 'Campo magnético e movimento', icone: '🧲', desc: 'Desenhe bobinas, núcleos, êmbolos, ímãs e motores: indutância, campo B, força, torque e o movimento resultante.' },
        ondas: { nome: 'Ondas: micro-ondas e som', icone: '📡', desc: 'Desenhe o meio e o transdutor: propagação, feixe, eco que volta, absorção e o que acontece com cada frequência (harmônicas).' }
    };
    const PAGINAS = ['inicio', 'estudo', 'desenho', 'materiais', 'meio', 'simular', 'variacoes', 'relatorio'];

    /* ======================= utilidades ======================= */
    function aviso(msg, ms) { const a = $('#aviso'); a.innerHTML = msg; a.classList.add('visivel'); clearTimeout(aviso.t); aviso.t = setTimeout(() => a.classList.remove('visivel'), ms || 3200); }
    const SI = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
    function lerNum(t) {
        if (typeof t === 'number') return t;
        t = String(t || '').trim().replace(/\s/g, '').replace(',', '.');
        const m = t.match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)([pnuµmkKMGT]?)/);
        if (!m) return NaN;
        return parseFloat(m[1]) * (m[2] ? SI[m[2]] : 1);
    }
    function siTxt(v) {
        if (!isFinite(v)) return '';
        if (v === 0) return '0';
        const a = Math.abs(v);
        for (const [s, f] of [['G', 1e9], ['M', 1e6], ['k', 1e3]]) if (a >= f) return +(v / f).toPrecision(6) + s;
        return String(+v.toPrecision(6));
    }
    function numTxt(v) { return v == null || !isFinite(v) ? '' : String(+Number(v).toPrecision(8)).replace('.', ','); }
    function obter(o, cam) { return cam.split('.').reduce((a, k) => a == null ? a : a[k], o); }
    function definir(o, cam, v) { const ks = cam.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }
    function baixar(nome, conteudo, tipo) { const b = new Blob([conteudo], { type: tipo || 'application/octet-stream' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
    function salvar() {
        try { localStorage.setItem(CHAVE, JSON.stringify(estado)); }
        catch (e) { try { const c = Object.assign({}, estado, { relRes: null }); localStorage.setItem(CHAVE, JSON.stringify(c)); } catch (e2) { /* armazenamento indisponível */ } }
        verificarDesatualizado();
    }
    /** O que muda o resultado (fora: nome, variação, dinâmica, controles, relatório). */
    function assinatura(e) { return JSON.stringify([e.estudo, e.dim, e.plano, e.corte, e.profundidade, e.eletrico, e.magnetico, e.ondas, e.meio, e.malha, e.objetos, e.materiais]); }
    let temporizadorAuto = null, pendente = false;
    function verificarDesatualizado() {
        if (!resultado) return;
        const velho = resultado.assinatura !== assinatura(estado);
        const sl = document.getElementById('selo-desatualizado'); if (sl) sl.hidden = !velho;
        if (velho && estado.autoSim !== false && paginaAtual() === 'simular') agendarSimulacao();
    }
    function agendarSimulacao(ms) {
        clearTimeout(temporizadorAuto);
        temporizadorAuto = setTimeout(() => {
            if (rodando) { pendente = true; Trabalhador.cancelar(); return; }
            simular(true);
        }, ms != null ? ms : 350);
    }
    function carregar() { try { const s = localStorage.getItem(CHAVE); if (s) return normalizar(JSON.parse(s)); } catch (e) { } return null; }
    function normalizar(e) {
        const b = Exemplos.base();
        for (const k of Object.keys(b)) if (e[k] == null) e[k] = b[k];
        for (const k of ['eletrico', 'magnetico', 'ondas', 'meio', 'malha', 'varredura']) e[k] = Object.assign({}, b[k], e[k] || {});
        e.objetos = (e.objetos || []).filter(o => o && (Geometria.TIPOS[o.tipo] || (o.tipo === 'conjunto' && Geometria.CONJUNTOS[o.sub])));
        return e;
    }
    function lembrar() { pilhaDesfazer.push(JSON.stringify(estado.objetos)); if (pilhaDesfazer.length > 60) pilhaDesfazer.shift(); pilhaRefazer = []; }
    function mudou(opc) { salvar(); if (!opc || opc.cena !== false) atualizarCena(); atualizarEtapas(); }
    function mats() { return Malha.listaMateriais(estado); }
    function mat(id) { return Malha.material(mats(), id); }
    function opcoesMateriais(atual) {
        const grupos = {};
        for (const m of mats()) (grupos[m.cat || 'Meus materiais'] = grupos[m.cat || 'Meus materiais'] || []).push(m);
        return Object.entries(grupos).map(([g, l]) => '<optgroup label="' + esc(g) + '">' + l.map(m => '<option value="' + esc(m.id) + '"' + (m.id === atual ? ' selected' : '') + '>' + esc(m.nome) + '</option>').join('') + '</optgroup>').join('');
    }
    function materiaisUsados() {
        const s = new Set([estado.meio.material]);
        for (const p of Geometria.expandir(estado.objetos)) if (p.papel !== 'transdutor' && p.papel !== 'receptor') s.add(p.material);
        return [...s];
    }

    /* ======================= navegação ======================= */
    function paginaAtual() { const p = location.hash.replace('#', ''); return PAGINAS.includes(p) ? p : 'inicio'; }
    function render() {
        const p = paginaAtual(); visitou[p] = true;
        document.querySelectorAll('.pagina').forEach(s => s.classList.toggle('ativa', s.id === 'pag-' + p));
        document.querySelectorAll('.sidebar-link').forEach(a => a.classList.toggle('ativo', a.dataset.pag === p));
        document.body.classList.remove('sidebar-aberta');
        $('#topbar-projeto-nome').textContent = estado.nome || 'Sem título';
        $('#topbar-estudo').textContent = ESTUDOS[estado.estudo].nome + ' · ' + ({ '3d': '3D', '2d': '2D plano', axi: '2D axissimétrico' }[estado.dim]);
        if (animacao && p !== 'simular') pararAnimacao();
        ({ inicio: rInicio, estudo: rEstudo, desenho: rDesenho, materiais: rMateriais, meio: rMeio, simular: rSimular, variacoes: rVariacoes, relatorio: rRelatorio }[p])();
        atualizarEtapas();
    }
    function atualizarEtapas() {
        const feito = { inicio: true, estudo: !!visitou.estudo, desenho: estado.objetos.length > 0, materiais: !!visitou.materiais, meio: !!visitou.meio, simular: !!resultado, variacoes: !!varRes, relatorio: !!visitou.relatorio };
        let proxima = null;
        for (const p of PAGINAS) {
            const a = document.querySelector('.sidebar-link[data-pag="' + p + '"]');
            a.classList.toggle('etapa-feito', !!feito[p]); a.classList.remove('etapa-proxima');
            if (!feito[p] && !proxima) proxima = a;
        }
        if (proxima && !proxima.classList.contains('ativo')) proxima.classList.add('etapa-proxima');
    }
    function titulo(n, t, d) { return '<div class="page-titulo"><h1><span class="titulo-num">' + n + '</span>' + esc(t) + '</h1>' + (d ? '<p>' + d + '</p>' : '') + '</div>'; }

    /* ======================= 1. início ======================= */
    function rInicio() {
        const ex = Exemplos.LISTA.map(e => '<button type="button" class="escolha" data-acao="exemplo" data-id="' + e.id + '"><span class="selo-estudo">' + esc(ESTUDOS[e.estudo].icone + ' ' + ESTUDOS[e.estudo].nome) + '</span><b>' + esc(e.nome) + '</b><span>' + esc(e.desc) + '</span></button>').join('');
        $('#pag-inicio').innerHTML = titulo(1, 'Simulador de Campos', 'Elementos finitos no navegador para campos elétricos, magnéticos e ondas (micro-ondas e som). Desenhe em 3D, escolha os materiais — inclusive solo com umidade, pH e NPK e massas de grãos com umidade — e veja como cada parâmetro muda o sistema.') +
            '<div class="card"><div class="grade-campos"><label class="largo campo-destaque">Nome do projeto<input type="text" data-campo="nome" value="' + esc(estado.nome) + '"></label></div></div>' +
            '<div class="card"><h2>Começar do zero</h2><p class="nota">Escolha o tipo de estudo; dá para trocar depois na etapa 2.</p><div class="escolhas">' +
            Object.entries(ESTUDOS).map(([k, e]) => '<button type="button" class="escolha' + (estado.estudo === k ? ' ativa' : '') + '" data-acao="estudo-zero" data-e="' + k + '"><span class="icone">' + e.icone + '</span><b>' + esc(e.nome) + '</b><span>' + esc(e.desc) + '</span></button>').join('') + '</div></div>' +
            '<div class="card"><h2>Exemplos prontos</h2><p class="nota">Carregam o desenho, os materiais e uma varredura já montada. O projeto atual é substituído (exporte antes se quiser guardar).</p><div class="exemplos">' + ex + '</div></div>' +
            '<div class="card"><h2>Passo a passo</h2><ol class="fluxo-metodo">' +
            '<li><b>Estudo e fonte</b>Elétrico, magnético ou ondas; 3D, 2D plano ou axissimétrico; frequência, amplitude e a forma da onda de entrada.</li>' +
            '<li><b>Desenho 3D</b>Peças e conjuntos prontos (capacitores, sensor interdigitado, solenoide, motor, transdutor). Cada peça tem papel e material.</li>' +
            '<li><b>Materiais</b>Biblioteca com modelos dependentes da frequência; edite umidade, densidade, pH, N, P, K ou crie o seu (até por tabela medida).</li>' +
            '<li><b>Meio e malha</b>Meio externo (aberto) ou caixa fechada, tamanho do domínio e qualidade da malha.</li>' +
            '<li><b>Simular</b>Mapas de campo com escala plasma, setas, linhas de campo, sonda em linha e os números do sistema.</li>' +
            '<li><b>Variações</b>Varie um parâmetro (e uma família de curvas com outro) e veja os gráficos; força contra posição gera o movimento.</li>' +
            '<li><b>Relatório</b>Dados, método, resultados e gráficos para imprimir ou salvar em PDF/HTML.</li></ol>' +
            '<details class="dicas"><summary>O que o simulador resolve</summary><div><ul>' +
            '<li><b>Elétrico:</b> ∇·(κ∇φ) = 0 com κ = σ + jωε (AC quase-estático), κ = ε (eletrostático) ou κ = σ (DC), por elementos finitos Q1 em malha retilínea refinada nas faces das peças.</li>' +
            '<li><b>Magnético:</b> 3D por potencial escalar reduzido (campo das bobinas por Biot–Savart + correção do ferro e dos ímãs); 2D plano por Az e axissimétrico por Aφ. Força e torque pelo tensor de Maxwell numa camada em volta do corpo.</li>' +
            '<li><b>Ondas:</b> elementos de aresta no tempo (esquema de Yee) com meios dispersivos (Debye + condução), camada absorvente, transdutor em abertura com apodização, ângulo de feixe e inclinação por atraso; eco, espectro e balanço de energia. Também acústica (fluido).</li>' +
            '<li><b>Limites:</b> materiais lineares (sem saturação do ferro, sem histerese), sem correntes induzidas no magnético, ondas sem não linearidade (o meio não cria harmônicas novas; muda a amplitude e a fase de cada uma).</li></ul></div></details></div>';
    }

    /* ======================= 2. estudo ======================= */
    function campoNum(rot, cam, un, extra) {
        const v = obter(estado, cam);
        return '<label>' + esc(rot) + (un ? ' <small>(' + esc(un) + ')</small>' : '') + '<input type="text" inputmode="decimal" data-campo="' + cam + '" data-tipo="num" value="' + esc(siTxt(v)) + '"' + (extra || '') + '></label>';
    }
    function campoSel(rot, cam, ops) {
        const v = obter(estado, cam);
        return '<label>' + esc(rot) + '<select data-campo="' + cam + '"' + (typeof v === 'number' ? ' data-tipo="num"' : '') + '>' + ops.map(([k, t]) => '<option value="' + esc(k) + '"' + (String(v) === String(k) ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>';
    }
    function rEstudo() {
        const e = estado, on = e.ondas;
        let fonte = '';
        if (e.estudo === 'eletrico') {
            fonte = '<div class="grade-campos">' + campoSel('Tipo de análise', 'eletrico.modo', [['ac', 'AC quase-estático (σ + jωε)'], ['eletrostatico', 'Eletrostático (só ε)'], ['dc', 'Condução DC (só σ)']]) +
                (e.eletrico.modo === 'ac' ? campoNum('Frequência', 'eletrico.f', 'Hz') : '') + campoNum('Multiplicador das tensões dos eletrodos', 'eletrico.amplitude', '×') + '</div>' +
                '<p class="nota">A tensão de cada eletrodo (amplitude de pico e fase) é definida no desenho; o multiplicador escala todas. Aceita sufixos: 100k, 2.45G, 10m.</p>';
            const fmax = maiorDimensao();
            if (e.eletrico.modo === 'ac' && fmax) {
                const lam = 3e8 / Math.max(e.eletrico.f, 1) / Math.sqrt(80);
                if (fmax * 1e-3 > lam / 10) fonte += '<p class="aviso-inline">Na frequência escolhida o desenho (' + fmt(fmax * 1e-3, 'm') + ') passa de 1/10 do comprimento de onda num meio úmido (' + fmt(lam, 'm') + '): o modelo quase-estático deixa de valer; use o estudo de Ondas.</p>';
            }
        } else if (e.estudo === 'magnetico') {
            fonte = '<div class="grade-campos">' + campoNum('Multiplicador das correntes', 'magnetico.escalaCorrente', '×') + '</div><p class="nota">A corrente e as espiras de cada bobina ou condutor estão no desenho. Regime magnetostático (corrente contínua ou de baixa frequência, sem correntes induzidas); ferro linear (sem saturação).</p>';
        } else {
            fonte = '<div class="grade-campos">' + campoSel('Tipo de onda', 'ondas.tipo', [['em', 'Eletromagnética (micro-ondas, rádio)'], ['acustica', 'Acústica (som, ultrassom)']]) +
                campoSel('Onda de entrada', 'ondas.forma', [['pulso', 'Pulso gaussiano modulado'], ['burst', 'Rajada senoidal (n ciclos)'], ['quadrada', 'Rajada quadrada (com harmônicas)'], ['chirp', 'Varredura de frequência (chirp)'], ['cw', 'Senoide contínua']]) +
                campoNum(on.forma === 'chirp' ? 'Frequência inicial' : 'Frequência central / fundamental', 'ondas.fc', 'Hz') +
                (on.forma === 'pulso' ? campoNum('Banda relativa (−6 dB)', 'ondas.bw', 'fração de f') : '') +
                (on.forma === 'burst' || on.forma === 'quadrada' ? campoNum('Ciclos', 'ondas.ciclos', '') : '') +
                (on.forma === 'quadrada' ? campoNum('Harmônica mais alta incluída', 'ondas.harmonicas', 'ímpar') : '') +
                (on.forma === 'chirp' ? campoNum('Frequência final', 'ondas.f2', 'Hz') + campoNum('Duração (0 = 20 ciclos)', 'ondas.duracao', 's') : '') +
                campoNum('Amplitude', 'ondas.amplitude', on.tipo === 'acustica' ? 'Pa' : 'V/m') +
                (e.dim === '3d' && on.tipo !== 'acustica' ? campoSel('Polarização do campo E', 'ondas.polarizacao', [[0, 'Primeiro eixo da face'], [1, 'Segundo eixo da face']]) : '') +
                campoNum('Tempo simulado (×, 1 = automático)', 'ondas.tempo', '×') + '</div>' +
                '<p class="nota">O transdutor (posição, abertura, ângulo de feixe −3 dB, inclinação por atraso e apodização) fica no desenho. O mesmo transdutor emite e recebe o eco; receptores extras escutam em outros pontos. ' +
                (on.tipo === 'acustica' ? 'Acústica: modelo de fluido (sem ondas de cisalhamento nos sólidos).' : 'No 2D plano o campo E é perpendicular ao plano.') + '</p>';
        }
        const dims = [['3d', '3D (completo)'], ['2d', '2D plano (corte, extrudado)'], ['axi', '2D axissimétrico (eixo z)']];
        $('#pag-estudo').innerHTML = titulo(2, 'Estudo e fonte', 'O que simular, em quantas dimensões e com que fonte. A mesma geometria 3D serve para os três estudos.') +
            '<div class="escolhas">' + Object.entries(ESTUDOS).map(([k, s]) => '<button type="button" class="escolha' + (e.estudo === k ? ' ativa' : '') + '" data-acao="estudo" data-e="' + k + '"><span class="icone">' + s.icone + '</span><b>' + esc(s.nome) + '</b><span>' + esc(s.desc) + '</span></button>').join('') + '</div>' +
            '<div class="card"><h2>Dimensão</h2><div class="grade-campos">' + campoSel('Modelo', 'dim', e.estudo === 'ondas' ? dims.filter(d => d[0] !== 'axi') : dims) +
            (e.dim === '2d' ? campoSel('Plano do corte', 'plano', [['xy', 'XY (normal z)'], ['xz', 'XZ (normal y)'], ['yz', 'YZ (normal x)']]) + campoNum('Posição do corte no eixo normal', 'corte', 'mm') + (e.estudo !== 'ondas' ? campoNum('Profundidade (0 = automática)', 'profundidade', 'mm') : '') : '') +
            '</div><p class="nota">' + (e.dim === 'axi' ? 'Axissimétrico: as peças devem ter o eixo em z passando pela origem (tubos, cilindros, bobinas, esferas no eixo). É o modo mais preciso e rápido para capacitores cilíndricos e solenoides.' :
                e.dim === '2d' ? 'O corte é mostrado como plano verde no desenho. Bom para sensores interdigitados (corte transversal aos dedos), motores e perfis de solo.' : 'Malha 3D completa: mais lenta; use para geometrias sem simetria.') + '</p></div>' +
            '<div class="card"><h2>Fonte</h2>' + fonte + '</div>';
    }
    function maiorDimensao() {
        try { const pr = Geometria.expandir(estado.objetos); if (!pr.length) return 0; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of pr) { const [a, b] = Geometria.caixaMundial(p); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[k]); mx[k] = Math.max(mx[k], b[k]); } } return Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]); } catch (e) { return 0; }
    }

    /* ======================= 3. desenho ======================= */
    const PALETA = {
        eletrico: { pecas: ['caixa', 'cilindro', 'tubo', 'esfera', 'setor', 'toro'], dica: 'Desenhe os eletrodos (papel Eletrodo ou Terra) e o meio entre eles.' },
        magnetico: { pecas: ['bobina', 'cilindro', 'tubo', 'caixa', 'setor', 'esfera', 'toro'], dica: 'Desenhe as bobinas, os núcleos e as peças móveis (papel Corpo móvel para calcular força e torque).' },
        ondas: { pecas: ['transdutor', 'receptor', 'caixa', 'cilindro', 'tubo', 'esfera', 'setor'], dica: 'Desenhe o meio por onde a onda passa e posicione o transdutor (a face emite no sentido do eixo z local).' }
    };
    function rDesenho() {
        const pal = PALETA[estado.estudo];
        const conjs = Object.entries(Geometria.CONJUNTOS);
        $('#paleta').innerHTML = '<div class="grupo"><span class="rot">Peças</span>' + pal.pecas.map(t => '<button type="button" class="btn btn-secondary btn-sm" data-acao="add" data-t="' + t + '">+ ' + esc(Geometria.TIPOS[t].nome) + '</button>').join('') + '</div>' +
            '<div class="grupo"><span class="rot">Conjuntos prontos</span><select id="sel-conjunto" aria-label="Conjunto pronto"><option value="">Escolha…</option>' +
            ['eletrico', 'magnetico', 'ondas'].map(s => '<optgroup label="' + esc(ESTUDOS[s].nome) + '">' + conjs.filter(([, c]) => c.estudo === s).map(([k, c]) => '<option value="' + k + '">' + esc(c.nome) + '</option>').join('') + '</optgroup>').join('') +
            '</select><button type="button" class="btn btn-primary btn-sm" data-acao="add-conjunto">+ Pôr</button></div>';
        $('#desenho-dica').textContent = pal.dica + ' Arraste com o botão esquerdo para girar a vista, com o direito para deslocar; a roda aproxima. Clique numa peça para selecionar e use as alças para mover ou girar.';
        if (!vista3dOk) {
            vista3dOk = Vista3D.iniciar($('#vista3d'), {
                selecionar: id => { sel = id; listaPecas(); props(); atualizarCena(); },
                mover: (id, pos, rot, fim) => {
                    const o = estado.objetos.find(x => x.id === id); if (!o) return;
                    if (!mover.lembrou) { lembrar(); mover.lembrou = true; }
                    o.pos = pos; o.rot = rot; props(true);
                    if (fim) { mover.lembrou = false; salvar(); atualizarCena(); }
                }
            });
            if (vista3dOk) { atualizarCena(); Vista3D.vista('iso'); }
        } else { Vista3D.redimensionar(); atualizarCena(); }
        listaPecas(); props();
    }
    function mover() { }
    function corMat(id) { return mat(id).cor || '#999999'; }
    function atualizarCena() {
        atualizarVistaRes();
        if (!vista3dOk) return;
        const corte = estado.dim === '3d' ? null : { dim: estado.dim, plano: estado.plano, corte: estado.corte || 0 };
        let lambda = null;
        if (estado.estudo === 'ondas') { const m = mat(estado.meio.material); lambda = estado.ondas.tipo === 'acustica' ? Materiais.propagacaoAcustica(m, estado.ondas.fc).lambda * 1e3 : Materiais.propagacaoEM(m, estado.ondas.fc).lambda * 1e3; }
        Vista3D.atualizar(estado.objetos, corMat, { selecionado: sel, corte, lambda, transparente: id => { const m = mat(id); return m.id === 'ar' || m.id === 'vacuo'; } });
        $('#nota-corte').textContent = estado.dim === '3d' ? '' : (estado.dim === 'axi' ? 'Modo axissimétrico: o plano verde é o semiplano r–z (x ≥ 0, y = 0) que é simulado.' : 'Modo 2D plano: o plano verde é o corte simulado (' + estado.plano.toUpperCase() + ' em ' + numTxt(estado.corte) + ' mm).');
    }
    function nomePapel(p) { return { meio: 'meio', eletrodo: 'eletrodo', terra: 'terra', bobina: 'bobina', condutor: 'condutor', ima: 'ímã', corpo: 'móvel', transdutor: 'transdutor', receptor: 'receptor' }[p] || p; }
    function listaPecas() {
        $('#contagem-pecas').textContent = estado.objetos.length ? '(' + estado.objetos.length + ')' : '';
        $('#lista-pecas').innerHTML = estado.objetos.length ? estado.objetos.map(o => {
            const cor = o.tipo === 'conjunto' ? '#085357' : corMat(o.material);
            return '<li class="' + (o.id === sel ? 'sel' : '') + '"><span class="cor" style="background:' + esc(cor) + '"></span><button type="button" class="nome" data-acao="selecionar" data-id="' + o.id + '" title="' + esc(o.nome) + '">' + esc(o.nome) + '</button>' +
                '<span class="papel">' + esc(o.tipo === 'conjunto' ? 'conjunto' : nomePapel(o.papel)) + '</span>' +
                '<button type="button" class="btn-icone" data-acao="visivel" data-id="' + o.id + '" title="' + (o.visivel === false ? 'Mostrar (e incluir na simulação)' : 'Esconder (e tirar da simulação)') + '">' + (o.visivel === false ? '🙈' : '👁') + '</button></li>';
        }).join('') : '<li class="muted">Nenhuma peça ainda: use os botões acima ou carregue um exemplo no Início.</li>';
    }
    function trio(rot, cam, vals, passo) {
        return '<label>' + esc(rot) + '<div class="trio">' + ['x', 'y', 'z'].map((ax, i) => '<span>' + ax + '<input type="text" inputmode="decimal" data-obj="' + cam + '.' + i + '" data-tipo="num" value="' + esc(numTxt(vals[i] || 0)) + '"></span>').join('') + '</div></label>';
    }
    function props(soPosicao) {
        const o = estado.objetos.find(x => x.id === sel), el = $('#props');
        if (!o) { el.innerHTML = '<p class="muted">Selecione uma peça na lista ou no desenho para editar. <kbd>Delete</kbd> apaga, <kbd>Ctrl</kbd>+<kbd>D</kbd> duplica.</p>'; return; }
        if (soPosicao) { el.querySelectorAll('[data-obj^="pos."],[data-obj^="rot."]').forEach(i => { i.value = numTxt(obter(o, i.dataset.obj)); }); return; }
        let h = '<div class="props"><h4>' + esc(o.tipo === 'conjunto' ? Geometria.CONJUNTOS[o.sub].nome : Geometria.TIPOS[o.tipo].nome) + '</h4><div class="grade-campos">' +
            '<label class="largo">Nome<input type="text" data-obj="nome" value="' + esc(o.nome) + '"></label>';
        if (o.tipo !== 'conjunto') {
            const papeis = papeisPara(o);
            h += '<label>Papel<select data-obj="papel">' + papeis.map(p => '<option value="' + p + '"' + (o.papel === p ? ' selected' : '') + '>' + esc(Geometria.PAPEIS[p]) + '</option>').join('') + '</select></label>';
            if (o.tipo !== 'transdutor' && o.tipo !== 'receptor') h += '<label>Material<select data-obj="material">' + opcoesMateriais(o.material) + '</select></label>';
        }
        h += '</div>' + trio('Posição (mm)', 'pos', o.pos) + trio('Rotação (graus, em x, y e z)', 'rot', o.rot);
        if (o.tipo === 'conjunto') {
            h += '<h4>Parâmetros</h4><div class="grade-campos">';
            for (const [k, rot, , un] of Geometria.CONJUNTOS[o.sub].params) {
                if (un === 'material') h += '<label>' + esc(rot) + '<select data-obj="p.' + k + '">' + opcoesMateriais(o.p[k]) + '</select></label>';
                else h += '<label>' + esc(rot) + (un ? ' <small>(' + esc(un) + ')</small>' : '') + '<input type="text" inputmode="decimal" data-obj="p.' + k + '" data-tipo="num" value="' + esc(numTxt(o.p[k])) + '"></label>';
            }
            h += '</div>';
        } else {
            h += '<h4>Dimensões (mm)</h4><div class="grade-campos">' + Geometria.TIPOS[o.tipo].dims.map(([k, rot]) => '<label>' + esc(rot) + '<input type="text" inputmode="decimal" data-obj="d.' + k + '" data-tipo="num" value="' + esc(numTxt(o.d[k])) + '"></label>').join('') + '</div>';
            h += camposPapel(o);
        }
        h += '<div class="dg-acoes"><button type="button" class="btn btn-secondary btn-sm" data-acao="duplicar">⧉ Duplicar</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="ordem" data-d="-1" title="Vai para trás (menor prioridade onde há sobreposição)">↑</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="ordem" data-d="1" title="Vai para a frente (prevalece onde há sobreposição)">↓</button>' +
            (o.tipo === 'conjunto' ? '<button type="button" class="btn btn-secondary btn-sm" data-acao="explodir" title="Transforma o conjunto em peças soltas, editáveis uma a uma">✂ Separar peças</button>' : '') +
            '<button type="button" class="btn btn-danger btn-sm" data-acao="apagar">🗑 Apagar</button></div>' +
            '<p class="dg-dica">Onde as peças se sobrepõem, vale a que está mais abaixo na lista.</p></div>';
        el.innerHTML = h;
    }
    function papeisPara(o) {
        if (o.tipo === 'bobina') return ['bobina'];
        if (o.tipo === 'transdutor') return ['transdutor'];
        if (o.tipo === 'receptor') return ['receptor'];
        const p = ['meio', 'eletrodo', 'terra', 'condutor', 'ima', 'corpo'];
        return p;
    }
    function camposPapel(o) {
        const f = o.f || {}, n = (rot, k, un, v) => '<label>' + esc(rot) + (un ? ' <small>(' + esc(un) + ')</small>' : '') + '<input type="text" inputmode="decimal" data-obj="f.' + k + '" data-tipo="num" value="' + esc(numTxt(v != null ? v : f[k])) + '"></label>';
        switch (o.papel) {
            case 'eletrodo': return '<h4>Eletrodo</h4><div class="grade-campos">' + n('Tensão (amplitude)', 'potencial', 'V', f.potencial != null ? f.potencial : 1) + n('Fase', 'fase', '°', f.fase || 0) + '</div>';
            case 'bobina': return '<h4>Bobina</h4><div class="grade-campos">' + n('Espiras', 'espiras', '') + n('Corrente', 'corrente', 'A') + '</div><p class="dg-dica">A corrente gira em torno do eixo z local (regra da mão direita).</p>';
            case 'condutor': return '<h4>Condutor</h4><div class="grade-campos">' + n('Corrente total (ampères-espira)', 'corrente', 'A') + '</div><p class="dg-dica">Corrente ao longo do eixo z local. Use no 2D plano (no 3D só bobinas fecham o circuito).</p>';
            case 'ima': return '<h4>Ímã</h4><label>Magnetização<select data-obj="f.mag">' + [['z', '+z local'], ['-z', '−z local'], ['x', '+x local'], ['-x', '−x local'], ['y', '+y local'], ['-y', '−y local'], ['radial', 'radial para fora'], ['-radial', 'radial para dentro']].map(([k, t]) => '<option value="' + k + '"' + ((f.mag || 'z') === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label><p class="dg-dica">Escolha um material de ímã (NdFeB ou ferrite) para ter remanência.</p>';
            case 'corpo': return '<p class="dg-dica">Corpo móvel: a força (e o torque no 2D plano) sobre todas as peças com este papel é calculada.</p>';
            case 'transdutor': return '<h4>Transdutor</h4><div class="grade-campos">' + n('Ângulo de feixe −3 dB (0 = usar a abertura)', 'angulo', '°', f.angulo || 0) + n('Inclinação do feixe (atraso de fase)', 'inclinacao', '°', f.inclinacao || 0) +
                '<label>Apodização<select data-obj="f.apod"><option value="hann"' + (f.apod !== 'uniforme' ? ' selected' : '') + '>Hann (lóbulos laterais baixos)</option><option value="uniforme"' + (f.apod === 'uniforme' ? ' selected' : '') + '>Uniforme (feixe mais estreito)</option></select></label></div><p class="dg-dica">A face emite no sentido +z local (o cone laranja mostra o feixe). Com ângulo > 0, a abertura é calculada pela difração: D ≈ k·λ/θ.</p>';
            case 'receptor': return '<p class="dg-dica">Grava o sinal que passa por este ponto (transmissão, atenuação).</p>';
        }
        return '';
    }
    function adicionar(tipo) {
        lembrar();
        const o = Geometria.criar(tipo);
        if (tipo === 'transdutor') { o.pos = [0, 0, 60]; o.rot = [180, 0, 0]; }
        if (tipo !== 'transdutor' && tipo !== 'receptor' && !Geometria.CONJUNTOS[tipo]) o.material = estado.estudo === 'magnetico' ? (tipo === 'bobina' ? 'cobre' : 'aco') : 'pvc';
        const n = estado.objetos.filter(x => x.tipo === o.tipo && x.sub === o.sub).length; if (n) o.nome += ' ' + (n + 1);
        estado.objetos.push(o); sel = o.id; mudou(); listaPecas(); props(); Vista3D.vista('iso');
    }

    /* ======================= 4. materiais ======================= */
    function rMateriais() {
        const lista = mats(), usados = materiaisUsados(), m = Malha.material(lista, matSel);
        matSel = m.id;
        const grupos = {}; for (const x of lista) (grupos[x.cat || 'Meus materiais'] = grupos[x.cat || 'Meus materiais'] || []).push(x);
        const f = estado.estudo === 'ondas' ? estado.ondas.fc : estado.estudo === 'eletrico' ? (estado.eletrico.modo === 'ac' ? estado.eletrico.f : 0) : 0;
        const pr = Materiais.propriedades(m, f || 1e3), params = Materiais.PARAMS[m.modelo] || [];
        let h = titulo(4, 'Materiais', 'Biblioteca com modelos que dependem da frequência e da composição. Os valores de solo e grãos vêm de modelos de mistura da literatura e têm parâmetros de ajuste: calibre com as suas medidas.') +
            '<div class="mat-corpo"><div class="mat-lista">' + Object.entries(grupos).map(([g, l]) => '<h4>' + esc(g) + '</h4>' + l.map(x => '<button type="button" data-acao="mat-sel" data-id="' + esc(x.id) + '" class="' + (x.id === m.id ? 'sel' : '') + '"><span class="cor" style="background:' + esc(x.cor || '#999') + '"></span>' + esc(x.nome) + (usados.includes(x.id) ? '<span class="uso">em uso</span>' : '') + '</button>').join('')).join('') +
            '<div class="botoes"><button type="button" class="btn btn-secondary btn-sm" data-acao="mat-novo">+ Material por tabela</button></div></div><div>';
        h += '<div class="card"><div class="card-topo"><h2>' + esc(m.nome) + '</h2><div class="botoes"><button type="button" class="btn btn-secondary btn-sm" data-acao="mat-duplicar">⧉ Duplicar como novo</button>' +
            ((estado.materiais || []).some(x => x.id === m.id) ? '<button type="button" class="btn btn-secondary btn-sm" data-acao="mat-restaurar">⟲ ' + (Materiais.BIBLIOTECA.some(x => x.id === m.id) ? 'Restaurar o padrão' : 'Apagar este material') + '</button>' : '') + '</div></div>' +
            '<div class="grade-campos"><label>Nome<input type="text" data-mat="nome" value="' + esc(m.nome) + '"></label><label>Cor no desenho<input type="color" data-mat="cor" value="' + esc(m.cor || '#999999') + '"></label>' +
            params.map(q => '<label>' + esc(q.rot) + (q.un ? ' <small>(' + esc(q.un) + ')</small>' : '') + '<input type="text" inputmode="decimal" data-mat="p.' + q.k + '" data-tipo="num" value="' + esc(siTxt(m.p[q.k])) + '"></label>').join('') + '</div>';
        if (m.modelo === 'tabela') h += '<label class="largo">Tabela medida (uma linha por frequência: f; ε\'; ε\'\'; σ)<textarea rows="6" data-mat="tabela">' + esc((m.tabela || []).map(l => l.join('; ')).join('\n')) + '</textarea></label>';
        h += '<details class="dicas"><summary>Propriedades acústicas (estudo de som)</summary><div class="grade-campos">' + Materiais.PARAMS_ACUSTICA.map(q => '<label>' + esc(q.rot) + ' <small>(' + esc(q.un) + ')</small><input type="text" inputmode="decimal" data-mat="ac.' + q.k + '" data-tipo="num" value="' + esc(siTxt((m.ac || {})[q.k])) + '"></label>').join('') + '</div></details>';
        h += '<p class="nota">' + notaModelo(m) + '</p></div>';
        // números na frequência do estudo
        const prop = Materiais.propagacaoEM(m, f || 1e6), ac = Materiais.propagacaoAcustica(m, f || 40e3);
        h += '<div class="card"><h2>Na frequência do estudo (' + esc(fmt(f || (estado.estudo === 'ondas' ? 1e9 : 1e3), 'Hz')) + ')</h2><div class="cartoes-num">' +
            num('ε\' (permissividade)', fmt(pr.epsR)) + num('ε\'\' (perda dielétrica)', fmt(pr.epsI)) + num('σ (condução DC)', fmt(pr.sigma, 'S/m')) + num('σ efetiva', fmt(pr.sigmaEf, 'S/m')) + num('tan δ', fmt(pr.tand)) + num('μr', fmt(pr.muR)) +
            (pr.Br ? num('Remanência', fmt(pr.Br, 'T')) : '') +
            (estado.estudo === 'ondas' ? (estado.ondas.tipo === 'acustica' ? num('λ (som)', fmt(ac.lambda, 'm')) + num('Atenuação', fmt(ac.dBm) + ' dB/m') + num('Impedância Z = ρc', fmt(ac.Z, 'Rayl')) :
                num('λ no material', fmt(prop.lambda, 'm')) + num('Atenuação', fmt(prop.dBm) + ' dB/m') + num('Penetração (1/e)', fmt(prop.penetracao, 'm')) + num('|η|', fmt(prop.etaMod, 'Ω'))) : '') + '</div></div>';
        // gráficos
        if (['solo', 'graos', 'agua', 'tabela', 'constante'].includes(m.modelo)) {
            const fs = []; for (let i = 0; i <= 60; i++) fs.push(Math.pow(10, 3 + i * 7 / 60));
            const ps = fs.map(q => Materiais.propriedades(m, q));
            h += '<div class="grafs-2"><div class="card">' + Graficos.linhas({ titulo: 'Permissividade contra a frequência', xlog: true, ylog: true, xun: 'Hz', xlabel: 'Frequência (Hz)', ylabel: 'ε', series: [{ nome: 'ε\' (armazena)', x: fs, y: ps.map(p => p.epsR) }, { nome: 'ε\'\' total (perdas, com condução)', x: fs, y: ps.map(p => p.epsI + p.sigma / (2 * Math.PI * Materiais.E0 * fs[ps.indexOf(p)])) }] }) + '</div>' +
                '<div class="card">' + Graficos.linhas({ titulo: 'Condutividade efetiva contra a frequência', xlog: true, ylog: true, xun: 'Hz', yun: 'S/m', xlabel: 'Frequência (Hz)', ylabel: 'σ efetiva (S/m)', series: [{ nome: 'σ efetiva', x: fs, y: ps.map(p => Math.max(p.sigmaEf, 1e-12)) }] }) + '</div></div>';
            const chU = m.modelo === 'solo' ? ['theta', 'Umidade volumétrica θ (%)', 0, 45] : m.modelo === 'graos' ? ['M', 'Umidade (% base úmida)', 6, 30] : null;
            if (chU) {
                const xs = []; for (let u = chU[2]; u <= chU[3]; u += (chU[3] - chU[2]) / 30) xs.push(u);
                const freqs = [1e5, 1e6, 1e8, 2.45e9];
                const ser = freqs.map(fq => ({ nome: fmt(fq, 'Hz'), x: xs, y: xs.map(u => { const c = Materiais.copia(m); c.p[chU[0]] = u; return Materiais.propriedades(c, fq).epsR; }) }));
                const serS = freqs.map(fq => ({ nome: fmt(fq, 'Hz'), x: xs, y: xs.map(u => { const c = Materiais.copia(m); c.p[chU[0]] = u; return Materiais.propriedades(c, fq).sigmaEf; }) }));
                h += '<div class="grafs-2"><div class="card">' + Graficos.linhas({ titulo: 'ε\' contra a umidade', xlabel: chU[1], ylabel: 'ε\'', series: ser }) + '</div><div class="card">' + Graficos.linhas({ titulo: 'σ efetiva contra a umidade', xlabel: chU[1], ylabel: 'σ efetiva (S/m)', yun: 'S/m', ylog: true, series: serS }) + '</div></div>';
            }
        }
        // reflexão entre os materiais do projeto
        if (estado.estudo === 'ondas' && usados.length > 1) {
            const L = usados.map(id => Malha.material(lista, id)), fq = estado.ondas.fc, ac2 = estado.ondas.tipo === 'acustica';
            h += '<div class="card"><h2>Reflexão entre os materiais do projeto (incidência normal, ' + esc(fmt(fq, 'Hz')) + ')</h2><div class="tabela-rolagem"><table class="tabela"><thead><tr><th>De ↓ para →</th>' + L.map(x => '<th>' + esc(x.nome) + '</th>').join('') + '</tr></thead><tbody>' +
                L.map(a => '<tr><th>' + esc(a.nome) + '</th>' + L.map(b => { const r = ac2 ? Materiais.reflexaoAcustica(a, b, fq) : Materiais.reflexaoEM(a, b, fq); return '<td class="col-num">' + (a === b ? '—' : fmt(100 * r.mod * r.mod, '', 3) + ' %') + '</td>'; }).join('') + '</tr>').join('') +
                '</tbody></table></div><p class="nota">Fração da potência refletida |Γ|² na interface entre dois meios espessos.</p></div>';
        }
        h += '</div></div>';
        $('#pag-materiais').innerHTML = h;
        Graficos.ativar($('#pag-materiais'));
    }
    function num(r, v, s) { return '<div class="num"><small>' + esc(r) + '</small><b>' + esc(v) + '</b>' + (s ? '<span>' + esc(s) + '</span>' : '') + '</div>'; }
    function notaModelo(m) {
        return {
            solo: 'Modelo: mistura de Dobson et al. (1985) com água livre de Debye (εs de Malmberg–Maryott, τ de Stogryn); condutividade da água dos poros pela CE base + N+P+K dissolvidos (÷θ, CE ≈ TDS/640) + H⁺/OH⁻ do pH; condutividade do solo por Rhoades (σb = σw(aθ² + bθ) + σs); polarização interfacial de baixa frequência (Maxwell–Wagner) empírica e ajustável.',
            graos: 'Modelo: grão como mistura (Landau–Lifshitz–Looyenga) de matéria seca, água ligada e água livre (Debye); massa de grãos como mistura grão + ar pela fração de volume ρ_aparente/ρ_grão; condução da água livre (Archie); polarização de baixa frequência ajustável. Compare com dados medidos (por exemplo, Nelson & Trabelsi) e ajuste.',
            agua: 'Água: relaxação de Debye com εs(T) de Malmberg–Maryott e τ(T) de Stogryn; condutividade pelos sais dissolvidos.',
            tabela: 'Tabela medida: interpolação em log da frequência; fora da faixa usa o primeiro/último ponto.',
            metal: 'Metal: condutor perfeito nos estudos elétrico (flutuante) e de ondas; no magnético vale μr (linear, sem saturação).',
            ima: 'Ímã: B = μ0μrH + Br, com a direção da magnetização escolhida na peça.',
            constante: 'Constante: ε\' e tan δ fixos na frequência.'
        }[m.modelo] || '';
    }

    /* ======================= 5. meio e malha ======================= */
    function rMeio() {
        const e = estado;
        let est = '';
        try {
            if (e.estudo !== 'ondas' && e.objetos.length) {
                const prims = Geometria.expandir(e.objetos).filter(p => p.papel !== 'transdutor' && p.papel !== 'receptor');
                const g = Malha.construirGrade(e, prims, {});
                const nc = g.n.reduce((a, b) => a * b, 1);
                est = '<p class="nota">Malha prevista: ' + g.n.join(' × ') + ' células (' + nc.toLocaleString('pt-BR') + '), refinada nas faces das peças; maior célula ≈ ' + fmt(g.hmax * 1e-3, 'm') + '.</p>';
            } else if (e.estudo === 'ondas') est = '<p class="nota">Ondas: malha uniforme com ' + Malha.QUALIDADE[e.malha.qualidade].ppw + ' pontos por comprimento de onda na frequência mais alta do sinal, no material mais lento, com camada absorvente de 12 células quando aberto.</p>';
        } catch (er) { est = '<p class="aviso-inline">' + esc(er.message) + '</p>'; }
        const d = e.meio.dominio;
        $('#pag-meio').innerHTML = titulo(5, 'Meio e malha', 'O meio externo preenche tudo o que não é peça. Sistema aberto: o domínio vai além das peças (margem) e a borda deixa o campo sair; sistema fechado: a borda é uma parede condutora ou refletora.') +
            '<div class="card"><h2>Meio externo e fechamento</h2><div class="grade-campos">' +
            '<label>Material do meio externo<select data-campo="meio.material">' + opcoesMateriais(e.meio.material) + '</select></label>' +
            campoSel('Sistema', 'meio.fechamento', [['aberto', 'Aberto (campo sai pela borda)'], ['terra', e.estudo === 'ondas' ? (e.ondas.tipo === 'acustica' ? 'Fechado por parede rígida' : 'Fechado por parede metálica') : 'Fechado por caixa metálica aterrada']]) +
            (e.dim === '3d' && e.estudo !== 'ondas' ? campoSel('Formato do domínio', 'meio.formato', [['caixa', 'Caixa'], ['cilindro', 'Cilindro (eixo z)']]) : '') +
            campoNum('Margem em volta das peças', 'meio.margem', '% do maior tamanho') + '</div>' +
            '<label class="chk" style="margin-top:.6rem;font-weight:400"><input type="checkbox" data-acao="dominio-fixo"' + (d ? ' checked' : '') + '> Usar um domínio com tamanho fixo (em vez da margem)</label>' +
            (d ? trioCampo('Canto mínimo (mm)', 'meio.dominio.min', d.min) + trioCampo('Canto máximo (mm)', 'meio.dominio.max', d.max) : '') +
            '<p class="nota">' + (e.estudo === 'magnetico' ? 'No magnético a borda sempre fixa o potencial em zero (campo tangente): deixe margem grande (≥ 80 %) para não apertar o campo.' : e.estudo === 'eletrico' ? 'Aberto: a borda é isolante (o campo fica tangente a ela). Fechado: a borda é uma blindagem aterrada (0 V).' : 'Aberto: camada absorvente em volta (a onda sai e não volta). Fechado: paredes refletem tudo (cavidade).') + '</p></div>' +
            '<div class="card"><h2>Malha</h2><div class="grade-campos">' + campoSel('Qualidade', 'malha.qualidade', [['rapida', 'Rápida (para explorar)'], ['normal', 'Normal'], ['fina', 'Fina (mais precisa, mais lenta)']]) +
            (e.estudo !== 'ondas' ? campoNum('Menor célula (0 = automática)', 'malha.hmin', 'mm') : '') + '</div>' + est + '</div>';
    }
    function trioCampo(rot, cam, v) { return '<label>' + esc(rot) + '<div class="trio">' + ['x', 'y', 'z'].map((a, i) => '<span>' + a + '<input type="text" inputmode="decimal" data-campo="' + cam + '.' + i + '" data-tipo="num" value="' + esc(numTxt(v[i])) + '"></span>').join('') + '</div></label>'; }

    /* ======================= 6. simular ======================= */
    function rSimular() {
        const p = $('#pag-simular');
        if (!p.querySelector('#barra-sim')) {
            p.innerHTML = titulo(6, 'Simular e ver campos', 'Roda o estudo atual. Mexa nos controles deslizantes, mova ou gire as peças na vista 3D do resultado, ou mude o projeto em outra etapa: com "Atualizar sozinho" ligado, a simulação roda de novo e o campo muda na hora.') +
                '<div class="card" id="barra-sim"><div class="barra-sim"><button type="button" class="btn btn-primary" data-acao="simular">▶ Simular</button><button type="button" class="btn btn-secondary" data-acao="cancelar" hidden>■ Parar</button>' +
                '<div class="progresso-sim"><div class="trilho" id="trilho"><i></i></div><div class="msg-sim" id="msg-sim"></div></div>' +
                '<label class="chk-auto"><input type="checkbox" id="auto-sim"> 🔁 Atualizar sozinho quando algo mudar</label>' +
                '<span class="selo-desat" id="selo-desatualizado" hidden>o projeto mudou depois desta simulação</span></div></div>' +
                '<div class="card" id="ao-vivo"></div>' +
                '<div class="card" id="card-res3d" hidden><div class="card-topo"><h2>Vista 3D do resultado</h2><div class="botoes">' +
                '<button type="button" class="btn btn-secondary btn-sm" data-acao="vres" data-v="iso">Isométrica</button><button type="button" class="btn btn-secondary btn-sm" data-acao="vres" data-v="frente">Frente</button>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-acao="vres" data-v="topo">Topo</button><button type="button" class="btn btn-secondary btn-sm" data-acao="vres" data-v="lado">Lado</button>' +
                '<button type="button" class="btn btn-secondary btn-sm ativo" data-acao="vres-alcas" data-m="translate" title="Mover a peça selecionada">✥ Mover peça</button><button type="button" class="btn btn-secondary btn-sm" data-acao="vres-alcas" data-m="rotate" title="Girar a peça selecionada">⟳ Girar peça</button></div></div>' +
                '<div class="res3d-corpo"><div id="vista-res" class="vista3d vista-res" aria-label="Vista 3D do resultado"></div></div>' +
                '<p class="nota">Arraste para girar a vista (botão direito desloca, roda aproxima). Clique numa peça e use as alças para movê-la ou girá-la: o campo é recalculado. O corte colorido é o mesmo do mapa abaixo; mude a grandeza, o corte ou o instante no mapa.</p></div>' +
                '<div id="res"></div>';
        }
        $('#auto-sim').checked = estado.autoSim !== false;
        rAoVivo();
        if (resultado) {
            mostrarResultado();
            if (resultado.assinatura !== assinatura(estado)) { $('#selo-desatualizado').hidden = false; if (estado.autoSim !== false && !rodando) agendarSimulacao(50); }
            else $('#selo-desatualizado').hidden = true;
        } else $('#res').innerHTML = '<div class="vazio">Ainda não há resultado. Clique em <b>▶ Simular</b>.' + (estado.objetos.length ? '' : ' Antes, desenhe as peças ou carregue um exemplo no Início.') + '</div>';
    }

    /* ---------- vista 3D do resultado ---------- */
    let vistaRes = null, vistaResOk = false;
    function iniciarVistaRes() {
        const card = $('#card-res3d'); if (!card) return false;
        card.hidden = false;
        if (vistaResOk && document.getElementById('vista-res').querySelector('canvas')) { vistaRes.redimensionar(); return true; }
        vistaRes = criarVista3D();
        vistaResOk = vistaRes.iniciar($('#vista-res'), {
            selecionar: id => { sel = id; atualizarVistaRes(); },
            mover: (id, pos, rot, fim) => {
                const o = estado.objetos.find(x => x.id === id); if (!o) return;
                if (!mover.lembrou) { lembrar(); mover.lembrou = true; }
                o.pos = pos; o.rot = rot;
                if (fim) { mover.lembrou = false; salvar(); atualizarVistaRes(); }
            }
        });
        if (vistaResOk) { atualizarVistaRes(); vistaRes.vista('iso'); }
        return vistaResOk;
    }
    function atualizarVistaRes() {
        if (!vistaResOk) return;
        vistaRes.atualizar(estado.objetos, corMat, { selecionado: sel, todasTransparentes: true, manterMapa: true });
    }

    /* ---------- ajuste ao vivo (controles deslizantes) ---------- */
    function rAoVivo() {
        const el = $('#ao-vivo'); if (!el) return;
        estado.controles = (estado.controles || []).filter(c => valorParamOk(c.k));
        if (!estado.controles.length) {
            const v = estado.varredura || {}, P = parametros();
            for (const k of [v.p1, v.p2]) if (k && P.find(p => p.k === k)) estado.controles.push(novoControle(k));
            if (!estado.controles.length && P[0]) estado.controles.push(novoControle(P[0].k));
        }
        const P = parametros(), grupos = {}; for (const p of P) (grupos[p.grupo] = grupos[p.grupo] || []).push(p);
        const opts = Object.entries(grupos).map(([g, l]) => '<optgroup label="' + esc(g) + '">' + l.map(p => '<option value="' + esc(p.k) + '">' + esc(p.rot) + (p.un ? ' (' + esc(p.un) + ')' : '') + '</option>').join('') + '</optgroup>').join('');
        el.innerHTML = '<div class="card-topo"><h2>Ajuste ao vivo</h2><div class="botoes"><select id="ctrl-novo" aria-label="Parâmetro para um novo controle">' + opts + '</select><button type="button" class="btn btn-secondary btn-sm" data-acao="ctrl-add">+ Controle</button></div></div>' +
            '<p class="nota">Arraste: o valor vai para o projeto (desenho, materiais ou fonte) e o campo é recalculado. Dica: malha "Rápida" (etapa 5) deixa a resposta mais rápida.</p>' +
            '<div class="controles">' + estado.controles.map((c, i) => {
                const p = P.find(x => x.k === c.k), v = valorParam(estado, c.k);
                return '<div class="controle"><div class="controle-topo"><b>' + esc(p.rot) + '</b><button type="button" class="btn-icone" data-acao="ctrl-del" data-i="' + i + '" title="Tirar este controle">✕</button></div>' +
                    '<input type="range" min="0" max="1000" step="1" data-ctrl="' + i + '" value="' + Math.round(1000 * fracControle(c, v)) + '" aria-label="' + esc(p.rot) + '">' +
                    '<div class="controle-lim"><input type="text" inputmode="decimal" data-ctrl-lim="' + i + '" data-l="min" value="' + esc(siTxt(c.min)) + '" title="Mínimo"><span class="controle-val" id="ctrl-val-' + i + '">' + esc(siTxt(v)) + (p.un ? ' ' + esc(p.un) : '') + '</span><input type="text" inputmode="decimal" data-ctrl-lim="' + i + '" data-l="max" value="' + esc(siTxt(c.max)) + '" title="Máximo"></div></div>';
            }).join('') + '</div>';
    }
    function valorParamOk(k) { try { return isFinite(valorParam(estado, k)); } catch (e) { return false; } }
    function novoControle(k) {
        const v = valorParam(estado, k), log = /^g:(f|fc)$/.test(k) || /:fMW$/.test(k);
        if (k.includes(':pos.')) return { k, min: v - 30, max: v + 30, log: false };
        if (k.includes(':rot.')) return { k, min: -180, max: 180, log: false };
        if (v > 0) return { k, min: +(v / (log ? 10 : 2)).toPrecision(3), max: +(v * (log ? 10 : 2)).toPrecision(3), log };
        if (v < 0) return { k, min: 2 * v, max: -2 * v, log: false };
        return { k, min: 0, max: 10, log: false };
    }
    function fracControle(c, v) {
        if (c.log && c.min > 0 && c.max > 0) return Math.min(1, Math.max(0, Math.log(v / c.min) / Math.log(c.max / c.min)));
        return Math.min(1, Math.max(0, (v - c.min) / ((c.max - c.min) || 1)));
    }
    function valorControle(c, t) { return c.log && c.min > 0 && c.max > 0 ? c.min * Math.pow(c.max / c.min, t) : c.min + t * (c.max - c.min); }
    function arred(v) { return Math.abs(v) >= 100 ? Math.round(v * 10) / 10 : +v.toPrecision(4); }
    async function simular(auto) {
        if (rodando) { if (auto) pendente = true; return; }
        if (!estado.objetos.length) { if (!auto) aviso('Desenhe as peças antes de simular (ou carregue um exemplo no Início).'); return; }
        if (paginaAtual() !== 'simular') { if (auto) return; location.hash = '#simular'; await new Promise(r => setTimeout(r, 30)); }
        pendente = false;
        const assin = assinatura(estado);
        rodando = true;
        const tr = $('#trilho'), msg = $('#msg-sim');
        tr.classList.add('indet'); msg.textContent = 'Começando…';
        document.querySelector('[data-acao="cancelar"]').hidden = false;
        pararAnimacao();
        const t0 = performance.now();
        try {
            const r = await Trabalhador.rodar(estado, {}, {}, m => { msg.textContent = m.msg; if (m.frac != null) { tr.classList.remove('indet'); tr.querySelector('i').style.width = Math.round(100 * m.frac) + '%'; } else tr.classList.add('indet'); });
            const mesmo = resultado && resultado.estudo === estado.estudo && resultado.dim === estado.dim && resultado.plano === estado.plano && resultado.estudoOnda === estado.ondas.tipo;
            resultado = r; resultado.estudo = estado.estudo; resultado.dim = estado.dim; resultado.plano = estado.plano; resultado.estudoOnda = estado.ondas.tipo; resultado.quando = new Date().toLocaleString('pt-BR'); resultado.assinatura = assin;
            if (!mesmo) { viz.grandeza = ''; viz.pos = -1; viz.quadro = r.campo && r.campo.quadros ? Math.floor(r.campo.quadros.length * 0.35) : 0; sonda = null; viz.janela = null; }
            else if (r.campo && r.campo.quadros) viz.quadro = Math.min(viz.quadro, r.campo.quadros.length - 1);
            msg.textContent = 'Pronto em ' + ((performance.now() - t0) / 1000).toFixed(1).replace('.', ',') + ' s' + (r.tempos && r.tempos.malha != null ? ' (malha ' + (r.tempos.malha / 1000).toFixed(1).replace('.', ',') + ' s, solução ' + (r.tempos.solucao / 1000).toFixed(1).replace('.', ',') + ' s)' : '') + '.';
            tr.classList.remove('indet'); tr.querySelector('i').style.width = '100%';
            await mostrarResultado(true);
            $('#selo-desatualizado').hidden = assin === assinatura(estado);
            setTimeout(guardarParaRelatorio, 60);
        } catch (e) {
            tr.classList.remove('indet'); tr.querySelector('i').style.width = '0';
            msg.textContent = e.message === 'cancelado' ? 'Parado.' : 'Erro: ' + e.message;
            if (e.message !== 'cancelado') aviso(esc(e.message), 5000);
        } finally {
            rodando = false; const b = document.querySelector('[data-acao="cancelar"]'); if (b) b.hidden = true; atualizarEtapas();
            if (pendente || (resultado && resultado.assinatura !== assinatura(estado) && estado.autoSim !== false)) { pendente = false; if (paginaAtual() === 'simular') agendarSimulacao(30); }
        }
    }

    /** Guarda no projeto o que vai para o relatório: números, tabelas, mapa, vista 3D e gráficos desta simulação. */
    function guardarParaRelatorio() {
        const r = resultado; if (!r) return;
        let mapa = null, v3d = null;
        try { const cv = $('#mapa'); if (cv) mapa = cv.toDataURL('image/jpeg', 0.85); } catch (e) { }
        try { if (vistaResOk) v3d = vistaRes.imagem('image/jpeg'); } catch (e) { }
        const cq = document.getElementById('card-eq');
        let eqHtml = '';
        if (cq) { const cl = cq.cloneNode(true); cl.querySelectorAll('h2, #eq-sistema > .botoes').forEach(x => x.remove()); eqHtml = cl.innerHTML; }
        const rr = { quando: r.quando, estudo: r.estudo, dim: r.dim, assinatura: r.assinatura, texto: resultadoTexto(r), tabela: tabelaResultadoRel(r), eq: eqHtml, mapa, mapaLegenda: legendaMapa(), vista3d: v3d, graficos: [] };
        if (r.estudo === 'ondas') {
            const s = r.resumo, c = r.campo, ana = r.analise, un = s.tipo === 'acustica' ? 'Pa' : 'V/m';
            const passo = Math.max(1, Math.floor(c.sIn.length / 800)), t = [], a = [], b = [];
            for (let i = 0; i < c.sIn.length; i += passo) { t.push(i * s.dt); a.push(c.sIn[i]); b.push(c.eco[i]); }
            rr.graficos.push(Graficos.linhas({ titulo: 'Onda de entrada e sinal que volta', xun: 's', yun: un, xlabel: 'Tempo (s)', ylabel: 'Amplitude (' + un + ')', series: [{ nome: 'Entrada', x: t, y: a }, { nome: 'Eco no transdutor', x: t, y: b }], h: 240 }));
            const dz = l => { const p = Math.max(1, Math.floor(l.x.length / 400)); return { nome: l.nome, x: l.x.filter((_, i) => i % p === 0), y: l.y.filter((_, i) => i % p === 0) }; };
            rr.graficos.push(Graficos.linhas({ titulo: 'Espectro (dB em relação ao pico da entrada)', xun: 'Hz', xlabel: 'Frequência (Hz)', ylabel: 'Amplitude (dB)', ymin: -80, ymax: 5, series: ana.espectros.map(dz), h: 240 }));
            rr.graficos.push(Graficos.linhas({ titulo: 'Ganho do caminho por frequência (saída ÷ entrada)', xun: 'Hz', xlabel: 'Frequência (Hz)', ylabel: 'Ganho (dB)', series: ana.transf.map(dz), h: 240 }));
            if (ana.polar) rr.graficos.push('<div><b>Padrão do feixe medido</b>' + Graficos.polar(ana.polar.ang, ana.polar.db, { alvo: s.angulo || null }) + '</div>');
        }
        estado.relRes = rr; salvar();
    }
    function legendaMapa() {
        if (!ultimoMapa || !ultimoMapa.dados) return '';
        const d = ultimoMapa.dados, g = resultado.problema.grade;
        let corte = '';
        if (resultado.estudo === 'ondas') corte = viz.modoOnda === 'env' ? 'pico em cada ponto' : 'instante ' + fmt(resultado.campo.quadros[Math.min(viz.quadro, resultado.campo.quadros.length - 1)].t, 's');
        else if (d.nd === 3) { const ax = [g.xs, g.ys, g.zs][viz.normal]; corte = 'corte ' + ['x', 'y', 'z'][viz.normal] + ' = ' + fmt((ax[viz.pos] + ax[viz.pos + 1]) / 2, 'm'); }
        else corte = resultado.dim === 'axi' ? 'semiplano r–z espelhado' : 'plano ' + estado.plano.toUpperCase();
        return (d.q && d.q.nome ? d.q.nome : 'Campo') + (d.unidade ? ' (' + d.unidade + ')' : '') + ' — ' + corte + ', escala plasma';
    }
    function tabelaResultadoRel(r) {
        const s = r.resumo;
        if (r.estudo === 'eletrico') return tabelaRegioes(s.regioes, [['Energia', 'J', g => g.energia], ['Potência', 'W', g => g.potencia], ['|E| médio', 'V/m', g => g.Emedio], ['|E| máx.', 'V/m', g => g.Emax]]);
        if (r.estudo === 'magnetico') return tabelaRegioes(s.regioes, [['|B| médio', 'T', g => g.Bmedio], ['|B| máx.', 'T', g => g.Bmax]]);
        if (!s.absorvida.length) return '';
        return '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Região — material</th><th class="col-num">% da energia emitida absorvida</th></tr></thead><tbody>' + s.absorvida.map(a => '<tr><td>' + esc(a.nome) + '</td><td class="col-num">' + esc(fmt(100 * a.energia / s.energiaInjetada, '', 3)) + ' %</td></tr>').join('') + '</tbody></table></div>';
    }

    /** aosPoucos: números primeiro, depois a vista 3D e o mapa, cada um num quadro da tela (a página não congela). */
    async function mostrarResultado(aosPoucos) {
        const r = resultado, el = $('#res'); if (!r || !el) return;
        const folga = async () => { if (aosPoucos) await new Promise(ok => { const t = setTimeout(ok, 120); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); ok(); }, 0)); }); return resultado === r && el.isConnected; };
        let h = '';
        const av = (r.problema.avisos || []).concat(r.resumo.forca && r.resumo.forca.alerta ? [r.resumo.forca.alerta] : []).concat(r.resumo.cortado ? ['O tempo simulado foi limitado pelo número máximo de passos; aumente a malha ("Rápida") ou diminua o domínio para ver ecos distantes.'] : []);
        if (av.length) h += av.map(a => '<p class="aviso-inline">' + esc(a) + '</p>').join('');
        if (r.estudo !== estado.estudo) h += '<p class="aviso-inline">Este resultado é de outro estudo (' + esc(ESTUDOS[r.estudo].nome) + '); simule de novo.</p>';
        if (r.estudo === 'eletrico') h += resEletrico(r);
        else if (r.estudo === 'magnetico') h += resMagnetico(r);
        else h += resOndas(r);
        el.innerHTML = h;
        Graficos.ativar(el);
        if (aosPoucos && !await folga()) return;
        iniciarVistaRes(); atualizarVistaRes();
        if (aosPoucos && !await folga()) return;
        if (r.estudo !== 'ondas') prepararMapa(); else prepararOndas();
    }

    function tabelaRegioes(regs, cols) {
        return '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Região — material</th>' + cols.map(c => '<th class="col-num">' + esc(c[0]) + '</th>').join('') + '</tr></thead><tbody>' +
            regs.map(g => '<tr><td>' + esc(g.nome) + '</td>' + cols.map(c => '<td class="col-num">' + esc(fmt(c[2](g), c[1])) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
    }
    function resEletrico(r) {
        const s = r.resumo, ac = s.modo === 'ac';
        let c = '';
        if (s.modo === 'eletrostatico') c += num('Capacitância', fmt(s.C, 'F'), 'pela carga; pela energia: ' + fmt(s.Cenergia, 'F'));
        if (s.modo === 'dc') c += num('Condutância', fmt(s.G, 'S')) + num('Resistência', fmt(s.R, 'Ω')) + num('Corrente', fmt(s.I, 'A'));
        if (ac) c += num('Capacitância', fmt(s.C, 'F')) + num('Condutância', fmt(s.G, 'S')) + num('|Z|', fmt(s.Zmod, 'Ω')) + num('Fase de Z', fmt(s.Zfase) + '°') + num('tan δ = G/ωC', fmt(s.tand)) + num('Corrente (pico)', fmt(s.I, 'A'));
        c += num('Energia ' + (ac ? 'média' : ''), fmt(s.energia, 'J')) + (s.modo !== 'eletrostatico' ? num('Potência dissipada', fmt(s.potencia, 'W')) : '') + num('|E| máximo', fmt(s.Emax, 'V/m'));
        if (s.forca) c += num('Força no corpo', fmt(Math.hypot(...s.forca.F), 'N'), 'Fx ' + fmt(s.forca.F[0], 'N') + ' · Fy ' + fmt(s.forca.F[1], 'N') + ' · Fz ' + fmt(s.forca.F[2], 'N'));
        const fat = r.dim === '2d' ? ' (profundidade de ' + fmt(r.problema.profundidade, 'm') + ')' : '';
        return '<div class="card"><h2>Números do sistema' + esc(fat) + '</h2><div class="cartoes-num">' + c + '</div>' +
            '<details class="dicas"><summary>Eletrodos</summary><div><div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Grupo</th><th>Peças</th><th class="col-num">Tensão</th><th class="col-num">' + (s.modo === 'eletrostatico' ? 'Carga' : 'Corrente (pico)') + '</th></tr></thead><tbody>' +
            s.eletrodos.map(e => '<tr><td>' + esc(e.nome) + '</td><td class="pequeno">' + esc(e.pecas.join(', ')) + '</td><td class="col-num">' + esc(fmt(e.V, 'V')) + '</td><td class="col-num">' + esc(fmt(Math.hypot(e.I[0], e.I[1]), s.modo === 'eletrostatico' ? 'C' : 'A')) + '</td></tr>').join('') +
            '</tbody></table></div></div></details><details class="dicas"><summary>Regiões (energia, perdas e campo)</summary><div>' +
            tabelaRegioes(s.regioes, [['Energia', 'J', g => g.energia], ['Potência', 'W', g => g.potencia], ['|E| médio', 'V/m', g => g.Emedio], ['|E| máx.', 'V/m', g => g.Emax]]) + '</div></details>' +
            '<p class="nota">Malha: ' + s.celulas.toLocaleString('pt-BR') + ' células, ' + s.nos.toLocaleString('pt-BR') + ' nós; ' + s.iter + ' iterações (resíduo ' + s.residuo.toExponential(1) + ').</p></div>' + blocoEquacao(r) + blocoMapa();
    }
    function resMagnetico(r) {
        const s = r.resumo;
        let c = num('|B| máximo', fmt(s.Bmax, 'T'));
        if (s.L != null) c += num('Indutância', fmt(s.L, 'H'), s.Lar != null ? 'só ar: ' + fmt(s.Lar, 'H') : '');
        if (s.energia != null) c += num('Energia magnética', fmt(s.energia, 'J'));
        if (s.forca) {
            if (r.dim === 'axi') c += num('Força axial no corpo (Fz)', fmt(s.forca.F[2], 'N'), s.forca.F[2] < 0 ? 'puxa para −z' : 'empurra para +z');
            else c += num('Força no corpo', fmt(Math.hypot(...s.forca.F), 'N'), 'Fx ' + fmt(s.forca.F[0], 'N') + ' · Fy ' + fmt(s.forca.F[1], 'N') + (r.dim === '3d' ? ' · Fz ' + fmt(s.forca.F[2], 'N') : ''));
            if (r.dim === '2d') c += num('Torque no corpo', fmt(s.forca.torque, 'N·m'), 'em torno do eixo normal ao plano');
        }
        if (s.fluxoFase) for (const [f, v] of Object.entries(s.fluxoFase)) c += num('Fluxo concatenado fase ' + f, fmt(v, 'Wb'));
        const fat = r.dim === '2d' ? ' (profundidade de ' + fmt(r.problema.profundidade, 'm') + ')' : '';
        return '<div class="card"><h2>Números do sistema' + esc(fat) + '</h2><div class="cartoes-num">' + c + '</div>' +
            '<details class="dicas"><summary>Regiões (campo B)</summary><div>' + tabelaRegioes(s.regioes, [['|B| médio', 'T', g => g.Bmedio], ['|B| máx.', 'T', g => g.Bmax]]) + '</div></details>' +
            (s.Bmax > 1.6 ? '<p class="aviso-inline">|B| passa de 1,6 T em algum ponto: num ferro real haveria saturação, que este modelo linear não considera (a força e a indutância ficam superestimadas).</p>' : '') +
            '<p class="nota">Malha: ' + s.celulas.toLocaleString('pt-BR') + ' células, ' + s.nos.toLocaleString('pt-BR') + ' nós; ' + s.iter + ' iterações.</p></div>' + blocoEquacao(r) + blocoMapa();
    }
    /* ======================= equação aproximada do meio e do sistema ======================= */
    function freqEstudo(r) { return r.estudo === 'ondas' ? r.problema.onda.fc : (r.estudo === 'eletrico' && r.resumo.modo === 'ac' ? r.resumo.f : 0); }
    function materiaisDoResultado(r) {
        const ids = [r.problema.fundoId || estado.meio.material];
        for (const g of r.problema.regioes || []) if (g.materialId && !ids.includes(g.materialId)) ids.push(g.materialId);
        return ids.map(mat);
    }
    function ajusteMaterial(m, f) {
        if (!['solo', 'graos', 'agua', 'tabela'].includes(m.modelo)) return null;
        const fs = [], er = [], ei = [], f1 = Math.max(10, f / 100), f2 = f * 100;
        for (let i = 0; i < 13; i++) { const q = f1 * Math.pow(f2 / f1, i / 12), p = Materiais.propriedades(m, q); fs.push(q); er.push(p.epsR); ei.push(p.epsI + p.sigma / (2 * Math.PI * q * Materiais.E0)); }
        return Materiais.ajustarDebyePontos(fs, er, ei);
    }
    function eqColeCole(d, C0txt) {
        const a = d.alfa || 0;
        return 'ε*(ω) ≈ ' + fmt(d.epsInf, '', 4) + ' + ' + fmt(d.dEps, '', 4) + ' / [1 + (jω·' + fmt(d.tau, 's', 3) + ')' + (a ? '^' + fmt(1 - a, '', 2) : '') + '] − j·' + fmt(d.sigma, 'S/m', 3) + ' / (ωε₀)';
    }
    function blocoEquacao(r) {
        const f = freqEstudo(r), w = 2 * Math.PI * Math.max(f, 1e-9), ms = materiaisDoResultado(r);
        let h = '<div class="card" id="card-eq"><h2>Equação aproximada do meio e do sistema</h2>';
        if (r.estudo === 'eletrico') {
            const md = r.resumo.modo;
            h += '<div class="eq">ε*(ω) = ε\' − jε\'\' − jσ/(ωε₀) &nbsp;⇒&nbsp; J = (σ + jωε₀ε*)·E = κ·E, &nbsp; ∇·(κ∇φ) = 0</div>' +
                '<p class="nota">A permissividade complexa junta o que o meio armazena (ε\') e o que ele dissipa: perda dielétrica (ε\'\') e condução (σ). ' + (md === 'ac' ? 'Na frequência simulada (' + esc(fmt(f, 'Hz')) + '):' : md === 'eletrostatico' ? 'No eletrostático só entra ε\'.' : 'Na condução DC só entra σ.') + '</p>';
            h += '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Material</th><th class="col-num">ε\'</th><th class="col-num">ε\'\' dielétrico</th><th class="col-num">σ (S/m)</th><th class="col-num">ε\'\' total</th><th class="col-num">κ = σef + jωε₀ε\' (S/m)</th><th>Regime</th></tr></thead><tbody>' +
                ms.map(m => { const p = Materiais.propriedades(m, f || 1e-3), eiT = p.epsI + p.sigma / (w * Materiais.E0), kr = p.sigmaEf, ki = w * Materiais.E0 * p.epsR;
                    return '<tr><td>' + esc(m.nome) + '</td><td class="col-num">' + esc(fmt(p.epsR)) + '</td><td class="col-num">' + esc(fmt(p.epsI)) + '</td><td class="col-num">' + esc(fmt(p.sigma)) + '</td><td class="col-num">' + (f ? esc(fmt(eiT)) : '—') + '</td><td class="col-num">' + (f ? esc(fmt(kr)) + ' + j' + esc(fmt(ki)) : '—') + '</td><td>' + (m.modelo === 'metal' ? 'condutor' : !f ? '—' : kr > ki ? 'condutivo (σef > ωε₀ε\')' : 'capacitivo (ωε₀ε\' > σef)') + '</td></tr>'; }).join('') + '</tbody></table></div>';
            const aj = ms.map(m => [m, ajusteMaterial(m, f || 1e5)]).filter(x => x[1]);
            if (aj.length) h += '<p class="nota">Modelo de relaxação (Cole–Cole + condução) ajustado a cada material entre ' + esc(fmt(Math.max(10, (f || 1e5) / 100), 'Hz')) + ' e ' + esc(fmt((f || 1e5) * 100, 'Hz')) + ':</p>' + aj.map(([m, d]) => '<div class="eq"><b>' + esc(m.nome) + ':</b> ' + esc(eqColeCole(d)) + ' <small>(erro médio ' + esc(fmt(100 * d.erro, '', 2)) + ' %)</small></div>').join('');
        } else if (r.estudo === 'magnetico') {
            h += '<div class="eq">B = μ₀μr·H + Br &nbsp;⇒&nbsp; ' + (r.dim === '3d' ? '∇·[μ(Hs − ∇ψ) + Br] = 0' : '∇·(ν∇A) = −J − ∇×(νBr)') + '</div>' +
                '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Material</th><th class="col-num">μr</th><th class="col-num">Br (T)</th><th class="col-num">σ (S/m)</th></tr></thead><tbody>' +
                ms.map(m => { const p = Materiais.propriedades(m, 0); return '<tr><td>' + esc(m.nome) + '</td><td class="col-num">' + esc(fmt(p.muR)) + '</td><td class="col-num">' + esc(fmt(p.Br)) + '</td><td class="col-num">' + esc(fmt(p.sigma)) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
                '<p class="nota">Ferro linear: μr constante (sem saturação). Correntes induzidas (σ) não entram no magnetostático.</p>';
        } else {
            h += eqOndas(r, ms);
        }
        if (r.estudo !== 'ondas') h += '<div id="eq-sistema">' + (r.eq ? eqSistemaHtml(r) : '<div class="botoes"><button type="button" class="btn btn-primary btn-sm" data-acao="eq-ajustar">🧮 Ajustar a equação do sistema</button><span class="muted">' + (r.estudo === 'eletrico' ? 'roda o sensor no vácuo e uma varredura de frequência para obter C(ω), G(ω) e a permissividade efetiva' : 'roda o sistema sem ferro para obter a permeabilidade efetiva, a relutância e a força pela derivada da indutância') + '</span></div>') + '</div>';
        return h + '</div>';
    }
    function eqOndas(r, ms) {
        const fc = r.problema.onda.fc, ac = r.resumo.tipo === 'acustica';
        let h = ac ? '<div class="eq">p(z, t) = p₀·e^(−αz)·cos(ωt − kz), &nbsp; Z = ρc, &nbsp; R = (Z₂ − Z₁)/(Z₂ + Z₁), &nbsp; α(f) = α₁ᴍʜᴢ·(f/1 MHz)^y</div>'
            : '<div class="eq">E(z, t) = E₀·e^(−αz)·cos(ωt − βz), &nbsp; γ = α + jβ = jω√(μ₀μr·ε₀ε*), &nbsp; η = √(μ/ε₀ε*), &nbsp; Γ = (η₂ − η₁)/(η₂ + η₁)</div>';
        h += '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Material (' + esc(fmt(fc, 'Hz')) + ')</th>' + (ac ? '<th class="col-num">ρ (kg/m³)</th><th class="col-num">c (m/s)</th><th class="col-num">Z (Rayl)</th>' : '<th class="col-num">ε\'</th><th class="col-num">ε\'\' total</th><th class="col-num">|η| (Ω)</th>') + '<th class="col-num">λ</th><th class="col-num">α (dB/m)</th><th class="col-num">Penetração 1/e</th></tr></thead><tbody>' +
            ms.map(m => {
                if (ac) { const a = Materiais.propagacaoAcustica(m, fc); return '<tr><td>' + esc(m.nome) + '</td><td class="col-num">' + esc(fmt(a.rho)) + '</td><td class="col-num">' + esc(fmt(a.c)) + '</td><td class="col-num">' + esc(fmt(a.Z)) + '</td><td class="col-num">' + esc(fmt(a.lambda, 'm')) + '</td><td class="col-num">' + esc(fmt(a.dBm)) + '</td><td class="col-num">' + (a.penetracao > 1e4 ? '∞ (sem perdas)' : esc(fmt(a.penetracao, 'm'))) + '</td></tr>'; }
                const e = Materiais.propagacaoEM(m, fc), p = e.props, met = m.modelo === 'metal' && m.p.sigma >= 1e5;
                return '<tr><td>' + esc(m.nome) + '</td><td class="col-num">' + esc(fmt(p.epsR)) + '</td><td class="col-num">' + esc(fmt(p.epsI + p.sigma / (2 * Math.PI * fc * Materiais.E0))) + '</td><td class="col-num">' + (met ? '≈ 0' : esc(fmt(e.etaMod))) + '</td><td class="col-num">' + (met ? '—' : esc(fmt(e.lambda, 'm'))) + '</td><td class="col-num">' + (met ? 'reflete' : esc(fmt(e.dBm))) + '</td><td class="col-num">' + (e.penetracao > 1e4 ? '∞ (sem perdas)' : esc(fmt(e.penetracao, 'm'))) + '</td></tr>';
            }).join('') + '</tbody></table></div>';
        if (!ac) {
            const aj = ms.filter(m => ['solo', 'graos', 'agua', 'tabela'].includes(m.modelo)).map(m => [m, Materiais.ajustarDebye(m, Math.max(1, fc / 20), r.problema.onda.fmax)]);
            if (aj.length) h += '<p class="nota">Polo de Debye + condução usado no tempo para cada meio dispersivo (ajustado na faixa do sinal):</p>' + aj.map(([m, d]) => '<div class="eq"><b>' + esc(m.nome) + ':</b> ε*(ω) ≈ ' + esc(fmt(d.epsInf, '', 4)) + ' + ' + esc(fmt(d.dEps, '', 4)) + '/(1 + jω·' + esc(fmt(d.tau, 's', 3)) + ') − j·' + esc(fmt(d.sigma, 'S/m', 3)) + '/(ωε₀)</div>').join('');
        }
        h += ecoPrevisto(r);
        return h;
    }
    /** Eco previsto por ondas planas (incidência normal, sem espalhamento lateral) ao longo do eixo do feixe. */
    function ecoPrevisto(r) {
        const c = r.campo; if (!c.reg) return '';
        const P = r.problema, ac = r.resumo.tipo === 'acustica', fc = P.onda.fc, eN = c.eixoN, sg = c.sinal, NX = c.NX, NY = c.NY;
        const idMat = k => k < 0 || k >= P.regioes.length ? (P.fundoId || estado.meio.material) : P.regioes[k].materialId;
        const segs = []; let i = Math.round(c.centro[0]), j = Math.round(c.centro[1]);
        const passo = () => { if (eN === 0) i += sg; else j += sg; };
        passo();
        while (i > c.NL && j > c.NL && i < NX - 1 - c.NL && j < NY - 1 - c.NL) {
            const id = idMat(c.reg[i + NX * j]);
            if (segs.length && segs[segs.length - 1].id === id) segs[segs.length - 1].d += c.h; else segs.push({ id, d: c.h });
            passo();
        }
        if (segs.length < 2) return '';
        const prop = id => { const m = mat(id); if (ac) { const a = Materiais.propagacaoAcustica(m, fc); return { m, alfa: a.alfa, v: a.c, Z: [a.Z, 0], met: false }; } const e = Materiais.propagacaoEM(m, fc); return { m, alfa: e.alfa, v: e.v, Z: e.eta, met: m.modelo === 'metal' && m.p.sigma >= 1e5 }; };
        const gam = (a, b) => { if (b.met) return [-1, 0]; const [ar, ai] = a.Z, [br, bi] = b.Z, q = (br + ar) ** 2 + (bi + ai) ** 2; return [((br - ar) * (br + ar) + (bi - ai) * (bi + ai)) / q, ((bi - ai) * (br + ar) - (br - ar) * (bi + ai)) / q]; };
        let amp = 1, t = 0, prof = 0; const linhas = [];
        for (let k = 0; k < segs.length - 1; k++) {
            const a = prop(segs[k].id), b = prop(segs[k + 1].id);
            amp *= Math.exp(-a.alfa * segs[k].d); t += segs[k].d / a.v; prof += segs[k].d;
            const G = gam(a, b), gm = Math.hypot(G[0], G[1]);
            linhas.push({ de: a.m.nome, para: b.m.nome, prof, t: 2 * t, eco: amp * amp * gm, gm });
            if (b.met) break;
            const T2 = 1 - gm * gm; amp *= Math.sqrt(Math.max(T2, 0));
        }
        const tEco = r.analise && r.analise.tEco;
        return '<h3>Eco previsto por ondas planas no eixo do feixe</h3><div class="eq">A_eco,i / A₀ ≈ Γᵢ · Π<sub>k&lt;i</sub>(1 − |Γ<sub>k</sub>|²) · e^(−2Σ α<sub>k</sub>d<sub>k</sub>), &nbsp; t<sub>i</sub> = 2Σ d<sub>k</sub>/v<sub>k</sub></div>' +
            '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Interface</th><th class="col-num">Distância da face</th><th class="col-num">|Γ|</th><th class="col-num">Atraso previsto</th><th class="col-num">Eco previsto (dB)</th></tr></thead><tbody>' +
            linhas.map(l => '<tr><td>' + esc(l.de) + ' → ' + esc(l.para) + '</td><td class="col-num">' + esc(fmt(l.prof, 'm')) + '</td><td class="col-num">' + esc(fmt(l.gm, '', 3)) + '</td><td class="col-num">' + esc(fmt(l.t, 's')) + '</td><td class="col-num">' + esc(fmt(20 * Math.log10(Math.max(l.eco, 1e-12)), '', 3)) + '</td></tr>').join('') +
            '</tbody></table></div><p class="nota">Aproximação de ondas planas (sem abertura do feixe nem difração), útil para conferir a simulação: ' + (tEco ? 'o atraso do eco simulado (correlação) foi ' + esc(fmt(tEco, 's')) + '.' : 'compare com os ecos do gráfico "Sinal que volta".') + '</p>';
    }
    function eqSistemaHtml(r) {
        const q = r.eq; if (!q) return '';
        if (q.erro) return '<p class="aviso-inline">' + esc(q.erro) + '</p>';
        if (r.estudo === 'eletrico') {
            let h = '<h3>Sistema inteiro: permissividade efetiva do sensor</h3><div class="eq">Y(ω) = G + jωC = jωC₀·ε*ef(ω), &nbsp; C₀ = ' + esc(fmt(q.C0, 'F')) + ' (mesma geometria no vácuo)</div>';
            if (q.aj) {
                const d = q.aj, ft = 1 / (2 * Math.PI * d.tau);
                h += '<div class="eq">' + esc(eqColeCole(d)).replace('ε*(ω)', 'ε*ef(ω)') + '</div>' +
                    '<div class="eq">C(ω) ≈ C₀·Re[ε*ef] , &nbsp; G(ω) ≈ ωC₀·Im[−ε*ef] &nbsp;⇒&nbsp; em baixa frequência C → ' + esc(fmt(q.C0 * (d.epsInf + d.dEps), 'F')) + ', em alta C → ' + esc(fmt(q.C0 * d.epsInf, 'F')) + '; G_DC ≈ C₀σ/ε₀ = ' + esc(fmt(q.C0 * d.sigma / Materiais.E0, 'S')) + '</div>' +
                    '<p class="nota">Frequência de relaxação 1/(2πτ) = ' + esc(fmt(ft, 'Hz')) + '; ajuste aos ' + q.pts.length + ' pontos simulados com erro médio de ' + esc(fmt(100 * d.erro, '', 2)) + ' %.</p>';
                const fs = [], Cq = [], Gq = []; const f1 = q.pts[0].f, f2 = q.pts[q.pts.length - 1].f;
                for (let i = 0; i <= 60; i++) { const fq = f1 * Math.pow(f2 / f1, i / 60), e = Materiais.coleColeEm(d, fq); fs.push(fq); Cq.push(q.C0 * e.epsR); Gq.push(2 * Math.PI * fq * q.C0 * e.epsI); }
                h += '<div class="grafs-2"><div>' + Graficos.linhas({ titulo: 'Capacitância: simulação × equação', xlog: true, xun: 'Hz', yun: 'F', xlabel: 'Frequência (Hz)', ylabel: 'C (F)', h: 240, series: [{ nome: 'Simulação (elementos finitos)', x: q.pts.map(p => p.f), y: q.pts.map(p => p.C), pontos: true }, { nome: 'Equação aproximada', x: fs, y: Cq, tracejado: true }] }) + '</div><div>' +
                    Graficos.linhas({ titulo: 'Condutância: simulação × equação', xlog: true, ylog: true, xun: 'Hz', yun: 'S', xlabel: 'Frequência (Hz)', ylabel: 'G (S)', h: 240, series: [{ nome: 'Simulação (elementos finitos)', x: q.pts.map(p => p.f), y: q.pts.map(p => p.G), pontos: true }, { nome: 'Equação aproximada', x: fs, y: Gq, tracejado: true }] }) + '</div></div>';
            } else h += '<div class="eq">ε\'ef = C/C₀ = ' + esc(fmt(q.epsEf, '', 4)) + (q.sigEf != null ? ', &nbsp; σef = G·ε₀/C₀ = ' + esc(fmt(q.sigEf, 'S/m')) : '') + '</div>';
            if (q.fator != null) h += '<p class="nota">Fração do campo que passa pelo meio principal (' + esc(q.meio) + '): k ≈ (ε\'ef − 1)/(ε\'meio − 1) = ' + esc(fmt(q.fator, '', 3)) + '. Quanto mais perto de 1, mais o sensor "enxerga" só o meio; o resto do campo fica no substrato, no ar ou na parede.</p>';
            return h;
        }
        let h = '<h3>Sistema inteiro: circuito magnético equivalente</h3>';
        if (q.L != null) h += '<div class="eq">L = N²/ℛ, &nbsp; ℛ = ' + esc(fmt(q.R, 'H⁻¹')) + ' (só ar: ' + esc(fmt(q.Rar, 'H⁻¹')) + '), &nbsp; μef = L/L_ar = ' + esc(fmt(q.muEf, '', 4)) + '</div><div class="eq">Φ = N·I/ℛ = ' + esc(fmt(q.fluxo, 'Wb')) + ', &nbsp; W = ½·L·I² = ' + esc(fmt(0.5 * q.L * q.I * q.I, 'J')) + '</div>';
        if (q.dLdx != null) h += '<div class="eq">F ≈ ½·I²·dL/dx = ½ · ' + esc(fmt(q.I, 'A')) + '² · ' + esc(fmt(q.dLdx, 'H/m')) + ' = ' + esc(fmt(q.Fvw, 'N')) + ' &nbsp; (tensor de Maxwell: ' + esc(fmt(q.Fmst, 'N')) + ')</div>';
        if (q.nota) h += '<p class="nota">' + esc(q.nota) + '</p>';
        return h;
    }
    async function ajustarEquacao() {
        const r = resultado; if (!r || rodando) return;
        const el = $('#eq-sistema'); el.innerHTML = '<p class="muted">Calculando… (simulações extras)</p>';
        rodando = true;
        const vacuo = (e, tudo) => { e.materiais = (e.materiais || []).slice(); for (const m of Malha.listaMateriais(e)) if (tudo || m.modelo !== 'metal') { const c = { id: m.id, nome: m.nome, cat: m.cat, cor: m.cor, modelo: 'constante', p: { epsR: 1, tand: 0, sigma: 0, muR: 1 }, ac: m.ac }; const i = e.materiais.findIndex(x => x.id === m.id); if (i >= 0) e.materiais[i] = c; else e.materiais.push(c); } return e; };
        try {
            if (r.estudo === 'eletrico') {
                const e0 = vacuo(JSON.parse(JSON.stringify(estado))); e0.eletrico = Object.assign({}, e0.eletrico, { modo: 'eletrostatico' });
                el.innerHTML = '<p class="muted">Calculando a capacitância geométrica (vácuo)…</p>';
                const C0 = (await Trabalhador.rodar(e0, {}, {})).resumo.C;
                const q = { C0, pts: [] };
                if (r.resumo.modo === 'ac') {
                    const f = r.resumo.f, f1 = Math.max(10, f / 100), f2 = Math.min(1e9, f * 100);
                    for (let i = 0; i < 9; i++) {
                        const fq = f1 * Math.pow(f2 / f1, i / 8), e = JSON.parse(JSON.stringify(estado)); e.eletrico.f = fq;
                        el.innerHTML = '<p class="muted">Varredura de frequência: ' + (i + 1) + ' de 9 (' + esc(fmt(fq, 'Hz')) + ')…</p>';
                        const rr = (await Trabalhador.rodar(e, {}, {})).resumo; q.pts.push({ f: fq, C: rr.C, G: rr.G });
                    }
                    q.aj = Materiais.ajustarDebyePontos(q.pts.map(p => p.f), q.pts.map(p => p.C / C0), q.pts.map(p => p.G / (2 * Math.PI * p.f * C0)));
                    q.epsEf = r.resumo.C / C0;
                } else if (r.resumo.modo === 'eletrostatico') q.epsEf = r.resumo.C / C0;
                else { q.epsEf = NaN; q.sigEf = r.resumo.G * Materiais.E0 / C0; }
                // meio principal: região (não eletrodo) com mais energia
                const regs = (r.resumo.regioes || []).filter(g => !/^Meio externo/.test(g.nome)).sort((a, b) => b.energia - a.energia);
                const reg = regs.find(g => { const k = (r.problema.regioes || []).find(x => g.nome.startsWith(x.nome)); return k && k.papel === 'meio'; });
                if (reg && isFinite(q.epsEf)) { const rg = r.problema.regioes.find(x => reg.nome.startsWith(x.nome)), m = mat(rg.materialId), em = Materiais.propriedades(m, r.resumo.f || 1e-3).epsR; if (em > 1.05) { q.fator = (q.epsEf - 1) / (em - 1); q.meio = m.nome; } }
                r.eq = q;
            } else {
                const s = r.resumo, q = {};
                if (s.L == null) q.erro = 'A indutância só é calculada com uma bobina e sem ímãs (no 2D plano, use o modo axissimétrico ou o 3D). Para motores, use a variação do ângulo do rotor (etapa 7).';
                else {
                    const bob = r.problema.bobinas[0]; q.L = s.L; q.I = bob.I; q.N = bob.N;
                    let Lar = s.Lar;
                    if (Lar == null) { el.innerHTML = '<p class="muted">Calculando sem ferro…</p>'; Lar = (await Trabalhador.rodar(vacuo(JSON.parse(JSON.stringify(estado)), true), {}, {})).resumo.L; }
                    q.Lar = Lar; q.R = bob.N * bob.N / s.L; q.Rar = bob.N * bob.N / Lar; q.muEf = s.L / Lar; q.fluxo = bob.N * bob.I / q.R;
                    const ob = estado.objetos.find(o => o.tipo === 'conjunto' && o.sub === 'solenoide_embolo');
                    if (ob && s.forca) {
                        const run = async dz => { const e = JSON.parse(JSON.stringify(estado)); const o = e.objetos.find(x => x.id === ob.id); o.p.z_emb += dz; return (await Trabalhador.rodar(e, {}, {})).resumo.L; };
                        el.innerHTML = '<p class="muted">Derivada da indutância com a posição do êmbolo…</p>';
                        const Lm = await run(-0.5), Lp = await run(0.5);
                        q.dLdx = (Lp - Lm) / 1e-3; q.Fvw = 0.5 * q.I * q.I * q.dLdx; q.Fmst = s.forca.F[2];
                        q.nota = 'As duas formas de calcular a força (trabalho virtual pela indutância e tensor de Maxwell) devem concordar; diferenças grandes indicam malha grossa perto do entreferro.';
                    } else if (s.forca) q.nota = 'Para a força pela derivada da indutância, varie a posição da peça móvel na etapa 7 (L × posição) e use F ≈ ½·I²·dL/dx.';
                }
                r.eq = q;
            }
        } catch (e) { r.eq = { erro: 'Não foi possível ajustar: ' + e.message }; }
        finally { rodando = false; }
        el.innerHTML = eqSistemaHtml(r); Graficos.ativar(el);
        guardarParaRelatorio();
    }
    function blocoMapa() {
        return '<div class="card"><h2>Mapa do campo</h2><div class="mapa-corpo"><div class="mapa-tela"><canvas id="mapa" aria-label="Mapa do campo"></canvas><div class="mapa-leitura" id="leitura" hidden></div></div>' +
            '<div class="mapa-ctrl" id="mapa-ctrl"></div></div><p class="nota">Roda do mouse aproxima, arrastar desloca, duplo clique volta ao enquadramento das peças.</p><div id="sonda-graf"></div></div>';
    }

    /* ---------- grandezas para o mapa ---------- */
    function grandezas(r) {
        const p = r.problema, g = p.grade, c = r.campo, axi = g.dim === 'axi', nd = g.zs ? 3 : 2, L = [];
        const ac = !!c.Ei, eixoNome = i => axi ? ['r', 'z'][i] : (['x', 'y', 'z'][g.eixosIdx[i]]);
        if (r.estudo === 'eletrico') {
            const E = (k, i) => c.Er[3 * k + i], Ei = (k, i) => ac ? c.Ei[3 * k + i] : 0;
            const Emod = k => { let s = 0; for (let i = 0; i < 3; i++) s += E(k, i) ** 2 + Ei(k, i) ** 2; return Math.sqrt(s); };
            L.push({ id: 'E', nome: '|E| campo elétrico', un: 'V/m', f: Emod, vet: k => [E(k, 0), E(k, 1), E(k, 2)] });
            L.push({ id: 'phi', nome: 'Potencial (parte real)', un: 'V', no: c.phiRe, divergente: false, linhas: true });
            if (ac) L.push({ id: 'phiabs', nome: 'Potencial |φ|', un: 'V', no: null, f: null, noMod: true });
            for (let i = 0; i < nd; i++) L.push({ id: 'E' + i, nome: 'E' + eixoNome(i) + ' (real)', un: 'V/m', f: k => E(k, i), divergente: true });
            if (r.resumo.modo !== 'eletrostatico') L.push({ id: 'J', nome: '|J| densidade de corrente', un: 'A/m²', f: k => p.sigEf[k] * Emod(k) + (ac ? 2 * Math.PI * p.f * Materiais.E0 * p.epsR[k] * Emod(k) : 0) });
            if (r.resumo.modo !== 'eletrostatico') L.push({ id: 'perda', nome: 'Densidade de perdas', un: 'W/m³', f: k => (ac ? 0.5 : 1) * p.sigEf[k] * Emod(k) ** 2 });
            L.push({ id: 'w', nome: 'Densidade de energia', un: 'J/m³', f: k => (ac ? 0.25 : 0.5) * Materiais.E0 * p.epsR[k] * Emod(k) ** 2 });
            L.push({ id: 'eps', nome: 'Permissividade ε\' (materiais)', un: '', f: k => p.epsR[k] });
        } else {
            const B = c.B, nb = nd === 3 ? 3 : 2;
            const Bmod = k => { let s = 0; for (let i = 0; i < nb; i++) s += B[nb * k + i] ** 2; return Math.sqrt(s); };
            L.push({ id: 'B', nome: '|B| densidade de fluxo', un: 'T', f: Bmod, vet: k => nb === 3 ? [B[3 * k], B[3 * k + 1], B[3 * k + 2]] : [B[2 * k], B[2 * k + 1]], linhas2d: !!c.A });
            for (let i = 0; i < nb; i++) L.push({ id: 'B' + i, nome: 'B' + eixoNome(i), un: 'T', f: k => B[nb * k + i], divergente: true });
            L.push({ id: 'H', nome: '|H| intensidade de campo', un: 'A/m', f: k => { let s = 0; for (let i = 0; i < nb; i++) { const br = p.Br ? p.Br[nb * k + i] : 0; s += ((B[nb * k + i] - br) / p.mu[k]) ** 2; } return Math.sqrt(s); } });
            L.push({ id: 'wm', nome: 'Densidade de energia', un: 'J/m³', f: k => 0.5 * Bmod(k) ** 2 / p.mu[k] });
            L.push({ id: 'mu', nome: 'Permeabilidade μr (materiais)', un: '', f: k => p.mu[k] / Materiais.MU0, log: true });
            if (c.A) L.push({ id: 'A', nome: axi ? 'Função de fluxo r·Aφ' : 'Potencial vetor Az', un: axi ? 'Wb/rad' : 'Wb/m', no: c.A, axiR: axi, linhas: true, divergente: !axi });
        }
        return L;
    }

    function prepararMapa() {
        const r = resultado, g = r.problema.grade, nd = g.zs ? 3 : 2;
        const L = grandezas(r);
        if (!L.find(q => q.id === viz.grandeza)) viz.grandeza = L[0].id;
        const n = g.n;
        if (nd === 3 && (viz.pos < 0 || viz.pos >= n[viz.normal])) viz.pos = posPadrao(g, viz.normal);
        const ctl = $('#mapa-ctrl');
        ctl.innerHTML = '<label>Grandeza<select id="viz-g">' + L.map(q => '<option value="' + q.id + '"' + (q.id === viz.grandeza ? ' selected' : '') + '>' + esc(q.nome) + (q.un ? ' (' + esc(q.un) + ')' : '') + '</option>').join('') + '</select></label>' +
            (nd === 3 ? '<label>Corte normal a<select id="viz-n">' + ['x', 'y', 'z'].map((a, i) => '<option value="' + i + '"' + (viz.normal === i ? ' selected' : '') + '>' + a + '</option>').join('') + '</select></label>' +
                '<label>Posição do corte: <b id="viz-pos-txt"></b><input type="range" id="viz-pos" min="0" max="' + (n[viz.normal] - 1) + '" value="' + viz.pos + '"></label>' : '') +
            '<label class="chk"><input type="checkbox" id="viz-log"' + (viz.log ? ' checked' : '') + '> Escala logarítmica</label>' +
            '<label class="chk"><input type="checkbox" id="viz-setas"' + (viz.setas ? ' checked' : '') + '> Setas do campo</label>' +
            '<label class="chk"><input type="checkbox" id="viz-cont"' + (viz.contornos ? ' checked' : '') + '> Linhas (equipotenciais / fluxo)</label>' +
            '<label class="chk"><input type="checkbox" id="viz-reg"' + (viz.regioes ? ' checked' : '') + '> Contorno das peças</label>' +
            '<div class="linha"><label>Mín.<input type="text" id="viz-min" placeholder="auto" value="' + (viz.min != null ? esc(siTxt(viz.min)) : '') + '"></label><label>Máx.<input type="text" id="viz-max" placeholder="auto" value="' + (viz.max != null ? esc(siTxt(viz.max)) : '') + '"></label></div>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="sonda">📏 Linha de sonda (2 cliques)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="mapa-3d">🧊 Ver este corte no desenho 3D</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="mapa-png">⬇ Baixar a figura (PNG)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="mapa-csv">⬇ Valores do corte (CSV)</button>';
        desenharMapa();
    }
    function posPadrao(g, a) {
        const ax = [g.xs, g.ys, g.zs][a]; let best = 0, bd = Infinity;
        for (let i = 0; i < ax.length - 1; i++) { const c = (ax[i] + ax[i + 1]) / 2; if (Math.abs(c) < bd) { bd = Math.abs(c); best = i; } }
        return best;
    }
    /** monta os dados do mapa (us, vs, val, reg, vet, linhas) para a grandeza/corte atuais */
    function dadosMapa() {
        const r = resultado, p = r.problema, g = p.grade, nd = g.zs ? 3 : 2, n = g.n, q = grandezas(r).find(x => x.id === viz.grandeza);
        const axi = g.dim === 'axi';
        let us, vs, nu, nv, idx, eixosUV;
        if (nd === 3) {
            const a = viz.normal, oth = [0, 1, 2].filter(x => x !== a), ax = [g.xs, g.ys, g.zs];
            us = ax[oth[0]]; vs = ax[oth[1]]; nu = n[oth[0]]; nv = n[oth[1]]; eixosUV = oth;
            idx = (i, j) => { const id = [0, 0, 0]; id[oth[0]] = i; id[oth[1]] = j; id[a] = viz.pos; return id[0] + n[0] * (id[1] + n[1] * id[2]); };
        } else { us = g.xs; vs = g.ys; nu = n[0]; nv = n[1]; eixosUV = [0, 1]; idx = (i, j) => i + nu * j; }
        const val = new Float64Array(nu * nv), reg = new Int16Array(nu * nv), vu = new Float64Array(nu * nv), vv = new Float64Array(nu * nv);
        const NX = g.xs.length, NY = g.ys.length;
        const noCel = (arr, k, absC) => {    // média nodal da célula k
            const i = k % n[0], j = Math.floor(k / n[0]) % n[1], kk = nd === 3 ? Math.floor(k / (n[0] * n[1])) : 0; let s = 0, m = 0;
            for (let a2 = 0; a2 < (nd === 3 ? 8 : 4); a2++) { const id = (i + (a2 & 1)) + NX * ((j + ((a2 >> 1) & 1)) + NY * (kk + (nd === 3 ? (a2 >> 2) : 0))); let v = arr[id]; if (absC) v = Math.hypot(arr[id], absC[id]); s += v; m++; }
            return s / m;
        };
        let linhas = null;
        const temLinhas = q.linhas || (q.linhas2d && r.campo.A) || (r.estudo === 'eletrico');
        if (temLinhas) linhas = new Float64Array(nu * nv);
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
            const k = idx(i, j), o = i + nu * j;
            reg[o] = p.regiao[k];
            let v;
            if (q.noMod) v = noCel(r.campo.phiRe, k, r.campo.phiIm);
            else if (q.no) { v = noCel(q.no, k); if (q.axiR) v *= (us[i] + us[i + 1]) / 2; }
            else v = q.f(k);
            val[o] = v;
            const vecQ = grandezas.cacheVet || q.vet;
            if (q.vet) { const vv3 = q.vet(k); vu[o] = vv3[eixosUV[0]] || 0; vv[o] = vv3[eixosUV[1]] || 0; }
            if (linhas) {
                if (r.estudo === 'eletrico') linhas[o] = noCel(r.campo.phiRe, k);
                else if (r.campo.A) linhas[o] = noCel(r.campo.A, k) * (axi ? (us[i] + us[i + 1]) / 2 : 1);
            }
        }
        const vet = q.vet ? { u: vu, v: vv } : null;
        if (!viz.janela) viz.janela = janelaPadrao(us, vs, reg, axi);
        return { janela: viz.janela, us, vs, val, reg, vet, linhas: (r.estudo === 'magnetico' && nd === 3) ? null : linhas, espelhar: axi, log: viz.log || !!q.log, divergente: !!q.divergente && !viz.log, unidade: q.un, min: viz.min, max: viz.max, q, eixosUV, nd };
    }
    function janelaPadrao(us, vs, reg, axi) {
        const nu = us.length - 1, nv = vs.length - 1; let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) if (reg[i + nu * j] >= 0) { a = Math.min(a, us[i]); b = Math.max(b, us[i + 1]); c = Math.min(c, vs[j]); d = Math.max(d, vs[j + 1]); }
        if (!isFinite(a)) return null;
        const m = 0.35 * Math.max(b - a, d - c);
        if (axi) { const R = Math.min(us[nu], b + m); return [-R, R, Math.max(vs[0], c - m), Math.min(vs[nv], d + m)]; }
        return [Math.max(us[0], a - m), Math.min(us[nu], b + m), Math.max(vs[0], c - m), Math.min(vs[nv], d + m)];
    }
    function zoomMapa(fator, px, py) {
        const t = ultimoMapa; if (!t) return;
        const u = t.u0 + (px - t.ox) / t.esc, v = t.v1 - (py - t.oy) / t.esc;
        viz.janela = [u + (t.u0 - u) * fator, u + (t.u1 - u) * fator, v + (t.v0 - v) * fator, v + (t.v1 - v) * fator];
        redesenhar();
    }
    function redesenhar() { if (!resultado) return; resultado.estudo === 'ondas' ? desenharOnda() : desenharMapa(); }
    function desenharMapa() {
        const cv = $('#mapa'); if (!cv || !resultado) return;
        const d = dadosMapa(), g = resultado.problema.grade;
        if (d.nd === 3) { const ax = [g.xs, g.ys, g.zs][viz.normal]; const t = $('#viz-pos-txt'); if (t) t.textContent = ['x', 'y', 'z'][viz.normal] + ' = ' + fmt((ax[viz.pos] + ax[viz.pos + 1]) / 2, 'm'); }
        ultimoMapa = Graficos.mapa(cv, d, { setas: viz.setas && !!d.vet, contornos: viz.contornos, regioes: viz.regioes, desenhar: (ctx, U, V) => {
            if (sonda && sonda.length) { ctx.strokeStyle = '#a8e156'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(U(sonda[0].u), V(sonda[0].v)); if (sonda[1]) ctx.lineTo(U(sonda[1].u), V(sonda[1].v)); ctx.stroke(); for (const s of sonda) { ctx.fillStyle = '#a8e156'; ctx.beginPath(); ctx.arc(U(s.u), V(s.v), 4, 0, 7); ctx.fill(); } }
        } });
        ultimoMapa.dados = d;
        mostrarNo3d();
        if (sonda && sonda.length === 2) graficoSonda();
    }
    function graficoSonda() {
        const d = ultimoMapa.dados, [a, b] = sonda, xs = [], ys = [], L = Math.hypot(b.u - a.u, b.v - a.v);
        const busca = (arr, x) => { let lo = 0, hi = arr.length - 1; if (x <= arr[0]) return 0; if (x >= arr[hi]) return hi - 1; while (hi - lo > 1) { const c = (lo + hi) >> 1; if (arr[c] <= x) lo = c; else hi = c; } return lo; };
        for (let i = 0; i <= 200; i++) { const t = i / 200, u = a.u + t * (b.u - a.u), v = a.v + t * (b.v - a.v); const c = busca(d.us, Math.abs(d.espelhar ? Math.abs(u) : u)) + (d.us.length - 1) * busca(d.vs, v); xs.push(t * L); ys.push(d.val[c]); }
        $('#sonda-graf').innerHTML = Graficos.linhas({ titulo: d.q.nome + ' ao longo da linha de sonda', xun: 'm', yun: d.q.un, xlabel: 'Distância ao longo da linha (m)', ylabel: d.q.nome + (d.q.un ? ' (' + d.q.un + ')' : ''), series: [{ nome: d.q.nome, x: xs, y: ys }], h: 260 });
        Graficos.ativar($('#sonda-graf'));
    }
    function mostrarNo3d() {
        if (!ultimoMapa) return;
        const d = ultimoMapa.dados, r = resultado, g = r.problema.grade, cv = $('#mapa');
        // recorta só a área do mapa do canvas para a textura
        const t = ultimoMapa, dpr = window.devicePixelRatio || 1, c2 = document.createElement('canvas');
        c2.width = Math.max(2, Math.round(t.W * dpr)); c2.height = Math.max(2, Math.round(t.H * dpr));
        c2.getContext('2d').drawImage(cv, t.ox * dpr, t.oy * dpr, t.W * dpr, t.H * dpr, 0, 0, c2.width, c2.height);
        let q;
        const mm = v => v * 1e3;
        const U = [mm(t.u0), mm(t.u1)], Vv = [mm(t.v0), mm(t.v1)];
        if (g.dim === 'axi') q = { canvas: c2, normal: 1, pos: 0, eixos: [0, 2], u: U, v: Vv };
        else if (d.nd === 3) { const ax = [g.xs, g.ys, g.zs][viz.normal]; q = { canvas: c2, normal: viz.normal, pos: mm((ax[viz.pos] + ax[viz.pos + 1]) / 2), eixos: d.eixosUV, u: U, v: Vv }; }
        else { const e = Malha.EIXOS[resultado.plano || estado.plano]; q = { canvas: c2, normal: e[2], pos: estado.corte || 0, eixos: [e[0], e[1]], u: U, v: Vv }; }
        if (vistaResOk) vistaRes.mostrarMapa(q);
        if (viz.no3d && vista3dOk) Vista3D.mostrarMapa(q);
    }

    /* ---------- ondas ---------- */
    function resOndas(r) {
        const s = r.resumo, c = r.campo, ac = s.tipo === 'acustica';
        const ana = analisarOndas(r);
        r.analise = ana;
        let h = '<div class="card"><h2>Números do sistema</h2><div class="cartoes-num">' +
            num('Abertura efetiva do transdutor', fmt(s.D * 1e-3, 'm'), s.angulo > 0 ? 'calculada para ' + fmt(s.angulo) + '° a −3 dB' : 'informada no desenho') +
            num('λ no meio do transdutor', fmt(s.lambda, 'm'), 'v = ' + fmt(s.v, 'm/s')) +
            num('Feixe −3 dB medido', ana.largura != null ? fmt(ana.largura) + '°' : '—', 'direção do máximo ' + fmt(ana.dirMax) + '°' + (s.incl ? ' (inclinação pedida ' + fmt(s.incl) + '°)' : '')) +
            num('Atraso do eco (correlação)', ana.tEco != null ? fmt(ana.tEco, 's') : 'sem eco', ana.tEco != null ? '≈ ' + fmt(ana.dEco, 'm') + ' até o refletor principal (v do meio do transdutor)' : '') +
            num('Energia que volta ao transdutor', fmt(100 * s.energiaRetorno / s.energiaInjetada, '', 3) + ' %') +
            num('Energia absorvida nos materiais', fmt(100 * s.energiaAbsorvida / s.energiaInjetada, '', 3) + ' %') +
            num('Escapou pelas bordas (≈)', fmt(Math.max(0, 100 * (1 - (s.energiaRetorno + s.energiaAbsorvida) / s.energiaInjetada)), '', 3) + ' %') +
            '</div>' + (s.absorvida.length ? '<details class="dicas"><summary>Absorção por região</summary><div><div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Região — material</th><th class="col-num">% da energia emitida</th></tr></thead><tbody>' +
                s.absorvida.map(a => '<tr><td>' + esc(a.nome) + '</td><td class="col-num">' + esc(fmt(100 * a.energia / s.energiaInjetada, '', 3)) + ' %</td></tr>').join('') + '</tbody></table></div></div></details>' : '') +
            '<p class="nota">' + (s.dim === 3 ? '3D' : '2D') + ' · malha uniforme de ' + fmt(s.h, 'm') + ' (' + s.nos.toLocaleString('pt-BR') + ' nós) · ' + s.passos.toLocaleString('pt-BR') + ' passos de ' + fmt(s.dt, 's') + '. Balanço de energia aproximado' + (s.dim === 2 ? ' (por metro de profundidade no 2D)' : '') + '.</p></div>';
        h += blocoEquacao(r);
        h += '<div class="card"><h2>Propagação</h2><div class="mapa-corpo"><div class="mapa-tela"><canvas id="mapa" aria-label="Campo da onda"></canvas><div class="mapa-leitura" id="leitura" hidden></div></div><div class="mapa-ctrl" id="mapa-ctrl">' +
            '<label>Mostrar<select id="onda-modo"><option value="quadros"' + (viz.modoOnda === 'quadros' ? ' selected' : '') + '>Onda no tempo (animação)</option><option value="env"' + (viz.modoOnda === 'env' ? ' selected' : '') + '>Pico em cada ponto (feixe e sombra)</option></select></label>' +
            '<div class="animacao"><button type="button" class="btn btn-primary btn-sm" data-acao="animar">▶ Animar</button><span id="t-quadro" class="muted"></span></div>' +
            '<input type="range" id="onda-quadro" min="0" max="' + (c.quadros.length - 1) + '" value="' + Math.min(viz.quadro, c.quadros.length - 1) + '" aria-label="Instante">' +
            '<label class="chk"><input type="checkbox" id="onda-db"' + (viz.db ? ' checked' : '') + '> Pico em dB</label>' +
            '<label class="chk"><input type="checkbox" id="viz-reg"' + (viz.regioes ? ' checked' : '') + '> Contorno dos materiais</label>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="mapa-3d">🧊 Ver no desenho 3D</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-acao="mapa-png">⬇ Baixar a figura (PNG)</button>' +
            '<p class="muted">' + (ac ? 'Pressão acústica' : 'Campo elétrico na direção da polarização') + '; o eco é gravado logo atrás da face do transdutor (só o que volta).</p></div></div><p class="nota">Roda do mouse aproxima, arrastar desloca, duplo clique volta ao domínio inteiro.</p></div>';
        // sinais
        const t = Array.from({ length: c.sIn.length }, (_, i) => i * s.dt), un = ac ? 'Pa' : 'V/m';
        const serRx = [{ nome: 'Eco no transdutor', x: t, y: Array.from(c.eco) }].concat(c.receptores.map(x => ({ nome: x.nome, x: t, y: Array.from(x.s) })));
        h += '<div class="grafs-2"><div class="card">' + Graficos.linhas({ titulo: 'Onda de entrada', xun: 's', yun: un, xlabel: 'Tempo (s)', ylabel: 'Amplitude (' + un + ')', series: [{ nome: 'Entrada', x: t, y: Array.from(c.sIn) }], h: 240 }) + '</div>' +
            '<div class="card">' + Graficos.linhas({ titulo: 'Sinal que volta' + (c.receptores.length ? ' e receptores' : ''), xun: 's', yun: un, xlabel: 'Tempo (s)', ylabel: 'Amplitude (' + un + ')', series: serRx, h: 240 }) + '</div></div>';
        // espectros
        h += '<div class="grafs-2"><div class="card">' + Graficos.linhas({ titulo: 'Espectro (dB em relação ao pico da entrada)', xun: 'Hz', xlabel: 'Frequência (Hz)', ylabel: 'Amplitude (dB)', ymin: -80, ymax: 5, series: ana.espectros, h: 260 }) + '</div>' +
            '<div class="card">' + Graficos.linhas({ titulo: 'O que o caminho faz com cada frequência (saída ÷ entrada)', xun: 'Hz', xlabel: 'Frequência (Hz)', ylabel: 'Ganho (dB)', series: ana.transf, h: 260 }) + '</div></div>';
        h += '<div class="grafs-2"><div class="card"><h3>Padrão do feixe medido</h3>' + (ana.polar ? Graficos.polar(ana.polar.ang, ana.polar.db, { alvo: s.angulo || null }) + '<p class="nota">Pico do campo num arco de raio ' + fmt(ana.polar.raio, 'm') + ' à frente do transdutor (inclui o efeito do meio e de reflexões).' + (s.angulo ? ' Tracejado: abertura pedida.' : '') + '</p>' : '<p class="muted">Sem espaço à frente do transdutor para medir o feixe.</p>') + '</div>' +
            '<div class="card"><h3>Harmônicas e bandas</h3>' + ana.tabelaHarm + '<p class="nota">Os meios são lineares: não criam frequências novas; cada componente é refletida, atenuada (absorvida) e atrasada de forma diferente. A coluna "relativa" mostra quanto cada componente perdeu a mais que a fundamental.</p></div></div>';
        return h;
    }
    function analisarOndas(r) {
        const s = r.resumo, c = r.campo, dt = s.dt, fc = r.problema.onda.fc, fmax = r.problema.onda.fmax * 1.2;
        const Ein = Graficos.espectro(c.sIn, dt, fmax), Ee = Graficos.espectro(c.eco, dt, fmax);
        const ref = Math.max(...Ein.a) || 1, dB = v => 20 * Math.log10(Math.max(v, 1e-12) / ref);
        const esp = [{ nome: 'Entrada', x: Ein.f, y: Ein.a.map(dB) }, { nome: 'Eco no transdutor', x: Ee.f, y: Ee.a.map(dB) }];
        const transf = [{ nome: 'Eco ÷ entrada', x: [], y: [] }];
        const ER = c.receptores.map(x => ({ nome: x.nome, e: Graficos.espectro(x.s, dt, fmax) }));
        ER.forEach(x => { esp.push({ nome: x.nome, x: x.e.f, y: x.e.a.map(dB) }); transf.push({ nome: x.nome + ' ÷ entrada', x: [], y: [] }); });
        for (let i = 0; i < Ein.f.length; i++) if (Ein.a[i] > ref * 0.01) {
            transf[0].x.push(Ein.f[i]); transf[0].y.push(20 * Math.log10(Math.max(Ee.a[i], 1e-15) / Ein.a[i]));
            ER.forEach((x, k) => { transf[k + 1].x.push(Ein.f[i]); transf[k + 1].y.push(20 * Math.log10(Math.max(x.e.a[i], 1e-15) / Ein.a[i])); });
        }
        // harmônicas
        const amp = (E, f) => { let m = 0; for (let i = 0; i < E.f.length; i++) if (Math.abs(E.f[i] - f) <= Math.max(fc * 0.08, E.f[1] - E.f[0])) m = Math.max(m, E.a[i]); return m; };
        let lista;
        if (r.problema.onda.forma === 'quadrada') { lista = []; for (let k = 1; k <= (r.problema.onda.harmonicas || 7); k += 2) lista.push([k + 'ª harmônica', k * fc]); }
        else lista = [['0,5·f', 0.5 * fc], ['0,75·f', 0.75 * fc], ['f', fc], ['1,25·f', 1.25 * fc], ['1,5·f', 1.5 * fc]];
        const alvo = ER.length ? ER[0] : null;
        let base = null;
        const linhasT = lista.map(([n, f]) => {
            const ai = amp(Ein, f), ae = amp(Ee, f), ar = alvo ? amp(alvo.e, f) : 0;
            if (ai < ref * 1e-4) return null;
            const ge = 20 * Math.log10(Math.max(ae, 1e-15) / ai), gr = alvo ? 20 * Math.log10(Math.max(ar, 1e-15) / ai) : null;
            if (base == null) base = { ge, gr };
            return '<tr><td>' + esc(n) + '</td><td class="col-num">' + esc(fmt(f, 'Hz')) + '</td><td class="col-num">' + esc(fmt(dB(ai), '', 3)) + ' dB</td><td class="col-num">' + esc(fmt(ge, '', 3)) + ' dB</td><td class="col-num">' + esc(fmt(ge - base.ge, '', 3)) + ' dB</td>' +
                (alvo ? '<td class="col-num">' + esc(fmt(gr, '', 3)) + ' dB</td><td class="col-num">' + esc(fmt(gr - base.gr, '', 3)) + ' dB</td>' : '') + '</tr>';
        }).filter(Boolean);
        const tabelaHarm = linhasT.length ? '<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Componente</th><th class="col-num">f</th><th class="col-num">Entrada</th><th class="col-num">Eco ÷ entrada</th><th class="col-num">Relativa</th>' + (alvo ? '<th class="col-num">' + esc(alvo.nome) + ' ÷ entrada</th><th class="col-num">Relativa</th>' : '') + '</tr></thead><tbody>' + linhasT.join('') + '</tbody></table></div>' : '<p class="muted">Sem componentes significativos.</p>';
        // eco: atraso pela correlação cruzada com a entrada
        const tEco = atrasoEco(c.sIn, c.eco, dt);
        const dEco = tEco != null ? Math.max(0, tEco) * s.v / 2 : null;
        // padrão do feixe pela envoltória
        const polar = padraoFeixe(r);
        let largura = null, dirMax = 0;
        if (polar) {
            let im = 0; polar.db.forEach((v, i) => { if (v > polar.db[im]) im = i; }); dirMax = polar.ang[im];
            let a = im, b = im; while (a > 0 && polar.db[a] > -3) a--; while (b < polar.db.length - 1 && polar.db[b] > -3) b++;
            if (a > 0 && b < polar.db.length - 1) largura = polar.ang[b] - polar.ang[a];
        }
        return { espectros: esp, transf, tabelaHarm, tEco: tEco != null && tEco > 0 ? tEco : null, dEco, polar, largura, dirMax };
    }
    /** Atraso do eco pela correlação cruzada com a onda de entrada (s), ou null. */
    function atrasoEco(sIn, eco, dt) {
        let n = 1; while (n < 2 * sIn.length) n <<= 1;
        const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
        let ee = 0, ss = 0;
        for (let i = 0; i < sIn.length; i++) { ar[i] = sIn[i]; br[i] = eco[i]; ee += eco[i] * eco[i]; ss += sIn[i] * sIn[i]; }
        if (ee < 1e-12 * ss) return null;
        Graficos.fft(ar, ai); Graficos.fft(br, bi);
        // R = conj(A)·B ; inversa por conjugação
        for (let k = 0; k < n; k++) { const r = ar[k] * br[k] + ai[k] * bi[k], im = ar[k] * bi[k] - ai[k] * br[k]; ar[k] = r; ai[k] = -im; }
        Graficos.fft(ar, ai);
        let best = -Infinity, bk = 0;
        for (let k = 0; k < sIn.length; k++) { const v = Math.abs(ar[k]); if (v > best) { best = v; bk = k; } }
        return bk * dt;
    }
    function padraoFeixe(r) {
        const c = r.campo, s = r.resumo;
        let NU, NV, env = c.env, cen, eN;
        if (s.dim === 2) { NU = c.NX; NV = c.NY; cen = [c.centro[0], c.centro[1]]; eN = c.eixoN; }
        else { NU = c.corte.NU; NV = c.corte.NV; const ax = c.corte.eixos; cen = [c.centro[ax[0]], c.centro[ax[1]]]; eN = ax.indexOf(c.eixoN); if (eN < 0) return null; }
        const sg = c.sinal, NL = c.NL, tam = [NU, NV];
        const frente = sg > 0 ? tam[eN] - 1 - NL - cen[eN] : cen[eN] - NL;
        const lateral = Math.min(cen[1 - eN] - NL, tam[1 - eN] - 1 - NL - cen[1 - eN]);
        const R = Math.min(frente, lateral) * 0.8;
        if (R < 6) return null;
        const amostra = (u, v) => { const i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= NU - 1 || j >= NV - 1) return 0; const fu = u - i, fv = v - j; return (1 - fu) * (1 - fv) * env[i + NU * j] + fu * (1 - fv) * env[i + 1 + NU * j] + (1 - fu) * fv * env[i + NU * (j + 1)] + fu * fv * env[i + 1 + NU * (j + 1)]; };
        const ang = [], val = [];
        for (let a = -90; a <= 90; a += 1) {
            const t = a * Math.PI / 180, d = [0, 0]; d[eN] = sg * Math.cos(t); d[1 - eN] = Math.sin(t);
            ang.push(a); val.push(amostra(cen[0] + R * d[0], cen[1] + R * d[1]));
        }
        const mx = Math.max(...val) || 1;
        return { ang, db: val.map(v => 20 * Math.log10(Math.max(v, 1e-12) / mx)), raio: R * c.h };
    }
    function prepararOndas() {
        const sl = $('#onda-quadro');
        desenharOnda();
    }
    function dadosOnda() {
        const r = resultado, c = r.campo, s = r.resumo, env = viz.modoOnda === 'env';
        let nu, nv, passo, val, reg = null;
        if (env) {
            if (s.dim === 2) { nu = c.NX; nv = c.NY; } else { nu = c.corte.NU; nv = c.corte.NV; }
            passo = 1; val = new Float64Array(nu * nv);
            let mx = 0; for (let i = 0; i < val.length; i++) { val[i] = c.env[i]; if (val[i] > mx) mx = val[i]; }
            if (viz.db) for (let i = 0; i < val.length; i++) val[i] = Math.max(-60, 20 * Math.log10(Math.max(val[i], 1e-30) / mx));
            if (c.reg) reg = c.reg;
        } else {
            nu = c.SX; nv = c.SY; passo = c.est;
            const q = c.quadros[Math.min(viz.quadro, c.quadros.length - 1)].q; val = Float64Array.from(q);
            if (c.reg) { reg = new Int16Array(nu * nv); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) reg[i + nu * j] = c.reg[Math.min(c.NX - 1, i * passo) + c.NX * Math.min(c.NY - 1, j * passo)]; }
        }
        const h = c.h * passo, x0 = s.dim === 2 ? c.x0 : [c.x0[c.corte.eixos[0]], c.x0[c.corte.eixos[1]]];
        const us = Float64Array.from({ length: nu + 1 }, (_, i) => x0[0] + (i - 0.5) * h), vs = Float64Array.from({ length: nv + 1 }, (_, j) => x0[1] + (j - 0.5) * h);
        // escala por quadro (o campo perto do transdutor domina o máximo global)
        let mxq = 0; if (!env) { for (let i = 0; i < val.length; i++) mxq = Math.max(mxq, Math.abs(val[i])); mxq = Math.max(mxq, 1e-30) / 0.6 * 0.8; }
        return { janela: viz.janela, us, vs, val, reg, espelhar: false, divergente: !env, min: env ? (viz.db ? -60 : 0) : -mxq * 0.6, max: env ? (viz.db ? 0 : null) : mxq * 0.6, unidade: env && viz.db ? 'dB' : (s.tipo === 'acustica' ? 'Pa' : 'V/m'), q: { nome: env ? 'Pico' : 'Campo', un: '' } };
    }
    function desenharOnda() {
        const cv = $('#mapa'); if (!cv || !resultado) return;
        const d = dadosOnda(), c = resultado.campo;
        ultimoMapa = Graficos.mapa(cv, d, { regioes: viz.regioes, setas: false, contornos: false });
        ultimoMapa.dados = d;
        const t = $('#t-quadro'); if (t) t.textContent = viz.modoOnda === 'quadros' ? 't = ' + fmt(c.quadros[Math.min(viz.quadro, c.quadros.length - 1)].t, 's') : '';
        const sl = $('#onda-quadro'); if (sl) { sl.value = viz.quadro; sl.disabled = viz.modoOnda !== 'quadros'; }
        mostrarNo3dOnda();
    }
    function mostrarNo3dOnda() {
        if (!ultimoMapa) return;
        const d = ultimoMapa.dados, r = resultado, c = r.campo, t = ultimoMapa, dpr = window.devicePixelRatio || 1, c2 = document.createElement('canvas'), cv = $('#mapa');
        c2.width = Math.max(2, Math.round(t.W * dpr)); c2.height = Math.max(2, Math.round(t.H * dpr));
        c2.getContext('2d').drawImage(cv, t.ox * dpr, t.oy * dpr, t.W * dpr, t.H * dpr, 0, 0, c2.width, c2.height);
        const mm = v => v * 1e3;
        let q;
        const U = [mm(t.u0), mm(t.u1)], Vv = [mm(t.v0), mm(t.v1)];
        if (r.resumo.dim === 2) { const e = Malha.EIXOS[resultado.plano || estado.plano]; q = { canvas: c2, normal: e[2], pos: estado.corte || 0, eixos: [c.eixosIdx[0], c.eixosIdx[1]], u: U, v: Vv }; }
        else { const ax = c.corte.eixos; q = { canvas: c2, normal: c.corte.normal, pos: mm(c.x0[c.corte.normal] + c.corte.indice * c.h), eixos: ax, u: U, v: Vv }; }
        if (vistaResOk) vistaRes.mostrarMapa(q);
        if (viz.no3d && vista3dOk) Vista3D.mostrarMapa(q);
    }
    function animar() {
        if (animacao) { pararAnimacao(); return; }
        viz.modoOnda = 'quadros'; const sel2 = $('#onda-modo'); if (sel2) sel2.value = 'quadros';
        const b = document.querySelector('[data-acao="animar"]'); if (b) b.textContent = '⏸ Pausar';
        let ult = 0;
        const passo = (ts) => {
            if (!animacao) return;
            if (ts - ult > 70) { ult = ts; viz.quadro = (viz.quadro + 1) % resultado.campo.quadros.length; desenharOnda(); }
            animacao = requestAnimationFrame(passo);
        };
        animacao = requestAnimationFrame(passo);
    }
    function pararAnimacao() { if (animacao) cancelAnimationFrame(animacao); animacao = null; const b = document.querySelector('[data-acao="animar"]'); if (b) b.textContent = '▶ Animar'; }

    /* ======================= 7. variações ======================= */
    function parametros() {
        const e = estado, L = [];
        if (e.estudo === 'eletrico') { if (e.eletrico.modo === 'ac') L.push({ k: 'g:f', rot: 'Frequência', un: 'Hz', grupo: 'Fonte' }); L.push({ k: 'g:amp', rot: 'Multiplicador das tensões', un: '×', grupo: 'Fonte' }); }
        if (e.estudo === 'magnetico') L.push({ k: 'g:escI', rot: 'Multiplicador das correntes', un: '×', grupo: 'Fonte' });
        if (e.estudo === 'ondas') { L.push({ k: 'g:fc', rot: 'Frequência central da onda', un: 'Hz', grupo: 'Fonte' }); if (e.ondas.forma === 'pulso') L.push({ k: 'g:bw', rot: 'Banda relativa do pulso', un: '', grupo: 'Fonte' }); }
        for (const id of materiaisUsados()) {
            const m = mat(id);
            for (const q of Materiais.PARAMS[m.modelo] || []) L.push({ k: 'm:' + id + ':' + q.k, rot: m.nome + ' — ' + q.rot, un: q.un, grupo: 'Materiais' });
            if (e.estudo === 'ondas' && e.ondas.tipo === 'acustica') for (const q of Materiais.PARAMS_ACUSTICA) L.push({ k: 'm:' + id + ':ac.' + q.k, rot: m.nome + ' — ' + q.rot, un: q.un, grupo: 'Materiais' });
        }
        for (const o of e.objetos) {
            const g = 'Peça: ' + o.nome;
            if (o.tipo === 'conjunto') for (const [k, rot, , un] of Geometria.CONJUNTOS[o.sub].params) { if (un !== 'material') L.push({ k: 'o:' + o.id + ':' + k, rot: o.nome + ' — ' + rot, un, grupo: g }); }
            else {
                for (const [k, rot] of Geometria.TIPOS[o.tipo].dims) L.push({ k: 'o:' + o.id + ':d.' + k, rot: o.nome + ' — ' + rot, un: 'mm', grupo: g });
                const fp = { eletrodo: [['potencial', 'Tensão', 'V'], ['fase', 'Fase', '°']], bobina: [['corrente', 'Corrente', 'A'], ['espiras', 'Espiras', '']], condutor: [['corrente', 'Corrente', 'A']], transdutor: [['angulo', 'Ângulo de feixe', '°'], ['inclinacao', 'Inclinação do feixe', '°']] }[o.papel] || [];
                for (const [k, rot, un] of fp) L.push({ k: 'o:' + o.id + ':f.' + k, rot: o.nome + ' — ' + rot, un, grupo: g });
            }
            ['x', 'y', 'z'].forEach((a, i) => L.push({ k: 'o:' + o.id + ':pos.' + i, rot: o.nome + ' — posição ' + a, un: 'mm', grupo: g }));
            ['x', 'y', 'z'].forEach((a, i) => L.push({ k: 'o:' + o.id + ':rot.' + i, rot: o.nome + ' — rotação em ' + a, un: '°', grupo: g }));
        }
        return L;
    }
    function valorParam(e, k) {
        const [t, a, b] = [k.split(':')[0], k.split(':')[1], k.split(':').slice(2).join(':')];
        if (t === 'g') return { f: e.eletrico.f, amp: e.eletrico.amplitude, escI: e.magnetico.escalaCorrente, fc: e.ondas.fc, bw: e.ondas.bw }[a];
        if (t === 'm') { const m = Malha.material(Malha.listaMateriais(e), a); return obter(b.startsWith('ac.') ? m : m.p, b); }
        if (t === 'o') { const o = e.objetos.find(x => x.id === a); if (!o) return NaN; return obter(o.tipo === 'conjunto' && !b.includes('.') ? o.p : o, b); }
    }
    function aplicarParam(e, k, v) {
        const [t, a] = k.split(':'), b = k.split(':').slice(2).join(':');
        if (t === 'g') { if (a === 'f') e.eletrico.f = v; else if (a === 'amp') e.eletrico.amplitude = v; else if (a === 'escI') e.magnetico.escalaCorrente = v; else if (a === 'fc') e.ondas.fc = v; else if (a === 'bw') e.ondas.bw = v; return; }
        if (t === 'm') {
            e.materiais = e.materiais || [];
            let m = e.materiais.find(x => x.id === a);
            if (!m) { m = Materiais.copia(Malha.material(Malha.listaMateriais(e), a)); e.materiais.push(m); }
            if (b.startsWith('ac.')) { m.ac = m.ac || {}; m.ac[b.slice(3)] = v; } else m.p[b] = v;
            return;
        }
        if (t === 'o') { const o = e.objetos.find(x => x.id === a); if (!o) return; if (o.tipo === 'conjunto' && !b.includes('.')) o.p[b] = v; else definir(o, b, v); }
    }
    function saidas() {
        const e = estado;
        if (e.estudo === 'eletrico') {
            if (e.eletrico.modo === 'eletrostatico') return [['C', 'Capacitância', 'F'], ['energia', 'Energia', 'J'], ['Emax', '|E| máximo', 'V/m'], ['Fz', 'Força Fz no corpo', 'N']];
            if (e.eletrico.modo === 'dc') return [['G', 'Condutância', 'S'], ['R', 'Resistência', 'Ω'], ['potencia', 'Potência', 'W'], ['Emax', '|E| máximo', 'V/m']];
            return [['C', 'Capacitância', 'F'], ['G', 'Condutância', 'S'], ['Zmod', '|Z|', 'Ω'], ['Zfase', 'Fase de Z', '°'], ['tand', 'tan δ', ''], ['I', 'Corrente', 'A'], ['potencia', 'Potência dissipada', 'W'], ['Emax', '|E| máximo', 'V/m']];
        }
        if (e.estudo === 'magnetico') return [['L', 'Indutância', 'H'], ['energia', 'Energia', 'J'], ['Fz', 'Força Fz', 'N'], ['Fx', 'Força Fx', 'N'], ['Fy', 'Força Fy', 'N'], ['T', 'Torque', 'N·m'], ['Bmax', '|B| máximo', 'T'], ['fluxoA', 'Fluxo concatenado fase A', 'Wb']];
        return [['retorno', 'Energia que volta ao transdutor', '%'], ['absorvida', 'Energia absorvida', '%'], ['picoEco', 'Pico do eco', ''], ['tempoEco', 'Tempo do 1º eco', 's'], ['receptor', 'Pico no 1º receptor', ''], ['receptorDb', '1º receptor ÷ entrada', 'dB']];
    }
    function extrairSaida(res, k) {
        const s = res.resumo;
        switch (k) {
            case 'Fx': return s.forca ? s.forca.F[0] : NaN;
            case 'Fy': return s.forca ? s.forca.F[1] : NaN;
            case 'Fz': return s.forca ? s.forca.F[2] : NaN;
            case 'T': return s.forca ? s.forca.torque : NaN;
            case 'fluxoA': return s.fluxoFase ? s.fluxoFase.A : NaN;
            case 'retorno': return 100 * s.energiaRetorno / s.energiaInjetada;
            case 'absorvida': return 100 * s.energiaAbsorvida / s.energiaInjetada;
            case 'picoEco': { let m = 0; for (const v of res.campo.eco) m = Math.max(m, Math.abs(v)); return m; }
            case 'tempoEco': { const t = atrasoEco(res.campo.sIn, res.campo.eco, s.dt); return t == null ? NaN : t; }
            case 'receptor': { const r = res.campo.receptores[0]; if (!r) return NaN; let m = 0; for (const v of r.s) m = Math.max(m, Math.abs(v)); return m; }
            case 'receptorDb': { const r = res.campo.receptores[0]; if (!r) return NaN; let m = 0, mi = 0; for (const v of r.s) m = Math.max(m, Math.abs(v)); for (const v of res.campo.sIn) mi = Math.max(mi, Math.abs(v)); return 20 * Math.log10(m / mi); }
            default: return s[k] != null ? s[k] : NaN;
        }
    }
    function rVariacoes() {
        const v = estado.varredura, P = parametros(), S = saidas();
        if (!P.find(p => p.k === v.p1)) v.p1 = P.length ? P[0].k : '';
        if (v.p2 && !P.find(p => p.k === v.p2)) v.p2 = '';
        if (!v.saidas || !v.saidas.some(k => S.find(s => s[0] === k))) v.saidas = [S[0][0]];
        const grupos = {}; for (const p of P) (grupos[p.grupo] = grupos[p.grupo] || []).push(p);
        const opts = (atual, vazio) => (vazio ? '<option value="">(nenhum)</option>' : '') + Object.entries(grupos).map(([g, l]) => '<optgroup label="' + esc(g) + '">' + l.map(p => '<option value="' + esc(p.k) + '"' + (p.k === atual ? ' selected' : '') + '>' + esc(p.rot) + (p.un ? ' (' + esc(p.un) + ')' : '') + '</option>').join('') + '</optgroup>').join('');
        const p1 = P.find(p => p.k === v.p1);
        const atual = p1 ? valorParam(estado, p1.k) : null;
        let h = titulo(7, 'Variações e gráficos', 'Escolha um parâmetro para variar (e, se quiser, um segundo para gerar uma família de curvas) e as grandezas de saída. Cada ponto é uma simulação completa.') +
            '<div class="card"><h2>Parâmetro variado</h2><div class="grade-campos"><label class="largo">Parâmetro<select id="var-p1">' + opts(v.p1) + '</select></label>' +
            campoNum('Início', 'varredura.ini', p1 ? p1.un : '') + campoNum('Fim', 'varredura.fim', p1 ? p1.un : '') + campoNum('Pontos', 'varredura.n', '') +
            campoSel('Escala', 'varredura.log', [[false, 'Linear'], [true, 'Logarítmica']]) + '</div>' + (atual != null && isFinite(atual) ? '<p class="nota">Valor atual no projeto: ' + esc(siTxt(atual)) + (p1.un ? ' ' + esc(p1.un) : '') + '.</p>' : '') +
            '<h3>Família de curvas (opcional)</h3><div class="grade-campos"><label>Segundo parâmetro<select id="var-p2">' + opts(v.p2, true) + '</select></label>' +
            '<label>Valores (separados por ;)<input type="text" data-campo="varredura.v2" value="' + esc(v.v2 || '') + '" placeholder="ex.: 10; 13; 16"></label></div>' +
            '<h3>Saídas</h3><div class="var-saidas">' + S.map(([k, r, un]) => '<label><input type="checkbox" data-saida="' + k + '"' + (v.saidas.includes(k) ? ' checked' : '') + '> ' + esc(r) + (un ? ' (' + esc(un) + ')' : '') + '</label>').join('') + '</div>' +
            '<div class="barra-sim" style="margin-top:.8rem"><button type="button" class="btn btn-primary" data-acao="varrer">▶ Rodar a variação</button><button type="button" class="btn btn-secondary" data-acao="cancelar-var" hidden>■ Parar</button>' +
            '<div class="progresso-sim"><div class="trilho" id="trilho-var"><i></i></div><div class="msg-sim" id="msg-var">' + esc(contarPontos()) + '</div></div></div></div><div id="var-res"></div>';
        $('#pag-variacoes').innerHTML = h;
        mostrarVarredura();
    }
    function valores1() {
        const v = estado.varredura, n = Math.max(1, Math.min(60, Math.round(v.n))), a = v.ini, b = v.fim, out = [];
        for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : i / (n - 1); out.push(v.log && a > 0 && b > 0 ? a * Math.pow(b / a, t) : a + t * (b - a)); }
        return out;
    }
    function valores2() { const v = estado.varredura; if (!v.p2) return [null]; const l = String(v.v2 || '').split(/[;\s]+/).map(lerNum).filter(isFinite); return l.length ? l : [null]; }
    function contarPontos() { const n = valores1().length * valores2().length; return n + ' simulações. Dica: use a malha "Rápida" (etapa 5) para explorar e "Normal" ou "Fina" para o resultado final.'; }
    let varCancel = false;
    async function varrer() {
        if (rodando) return;
        const v = estado.varredura; if (!v.p1) { aviso('Escolha o parâmetro.'); return; }
        if (!estado.objetos.length) { aviso('Desenhe as peças antes.'); return; }
        const x = valores1(), v2 = valores2(), S = saidas().filter(s => v.saidas.includes(s[0]));
        if (!S.length) { aviso('Marque pelo menos uma saída.'); return; }
        rodando = true; varCancel = false;
        const tr = $('#trilho-var'), msg = $('#msg-var'), bc = document.querySelector('[data-acao="cancelar-var"]'); bc.hidden = false;
        const P = parametros(), p1 = P.find(p => p.k === v.p1), p2 = v.p2 ? P.find(p => p.k === v.p2) : null;
        const res = { p1: { k: v.p1, rot: p1.rot, un: p1.un }, p2: p2 ? { k: v.p2, rot: p2.rot, un: p2.un } : null, x, v2, saidas: S, y: {}, log: !!v.log, quando: new Date().toLocaleString('pt-BR') };
        for (const s of S) res.y[s[0]] = v2.map(() => x.map(() => NaN));
        const total = x.length * v2.length; let feito = 0;
        try {
            for (let b = 0; b < v2.length && !varCancel; b++) {
                let chute = null;
                for (let a = 0; a < x.length && !varCancel; a++) {
                    const e = JSON.parse(JSON.stringify(estado));
                    if (p2) aplicarParam(e, v.p2, v2[b]);
                    aplicarParam(e, v.p1, x[a]);
                    msg.textContent = 'Simulação ' + (feito + 1) + ' de ' + total + ': ' + p1.rot + ' = ' + siTxt(x[a]) + (p2 ? ' · ' + p2.rot + ' = ' + siTxt(v2[b]) : '');
                    const r = await Trabalhador.rodar(e, {}, { chute, guardarSolucao: estado.estudo === 'eletrico' }, () => { });
                    chute = r.solucao && r.solucao.length ? r.solucao : null;
                    if (estado.varredura.p1.startsWith('o:')) chute = null;   // geometria muda: a malha muda
                    for (const s of S) res.y[s[0]][b][a] = extrairSaida(r, s[0]);
                    feito++; tr.querySelector('i').style.width = Math.round(100 * feito / total) + '%';
                    varRes = res; mostrarVarredura();
                }
            }
            msg.textContent = varCancel ? 'Parado em ' + feito + ' de ' + total + '.' : 'Pronto: ' + total + ' simulações.';
        } catch (e) { msg.textContent = e.message === 'cancelado' ? 'Parado.' : 'Erro: ' + e.message; }
        finally { rodando = false; bc.hidden = true; atualizarEtapas(); }
    }
    function mostrarVarredura() {
        const el = $('#var-res'); if (!el) return;
        const r = varRes; if (!r) { el.innerHTML = ''; return; }
        let h = '';
        const nome2 = b => r.p2 ? r.p2.rot.split(' — ').pop() + ' = ' + siTxt(r.v2[b]) + (r.p2.un ? ' ' + r.p2.un : '') : r.saidas[0][1];
        const xl = r.p1.rot + (r.p1.un ? ' (' + r.p1.un + ')' : '');
        h += '<div class="grafs-2">' + r.saidas.map(([k, rot, un]) => {
            const ser = r.v2.map((_, b) => ({ nome: nome2(b), x: r.x, y: r.y[k][b] }));
            const pos = ser.every(s => s.y.every(v => !isFinite(v) || v > 0));
            return '<div class="card">' + Graficos.linhas({ titulo: rot + ' × ' + r.p1.rot.split(' — ').pop(), xlog: r.log, ylog: r.log && pos && ['C', 'G', 'Zmod', 'I', 'potencia', 'tand'].includes(k), xun: ['Hz'].includes(r.p1.un) ? 'Hz' : '', yun: ['F', 'S', 'Ω', 'H', 'J', 'W', 'A', 'N', 'T', 'Wb', 's', 'V/m'].includes(un) ? un : '', xlabel: xl, ylabel: rot + (un ? ' (' + un + ')' : ''), series: ser, h: 280 }) + '</div>';
        }).join('') + '</div>';
        h += '<div class="card"><div class="card-topo"><h2>Tabela</h2><div class="botoes"><button type="button" class="btn btn-secondary btn-sm" data-acao="var-csv">⬇ CSV</button></div></div><div class="tabela-rolagem"><table class="tabela"><thead><tr>' + (r.p2 ? '<th>' + esc(r.p2.rot) + '</th>' : '') + '<th>' + esc(xl) + '</th>' +
            r.saidas.map(([, rot, un]) => '<th class="col-num">' + esc(rot) + (un ? ' (' + esc(un) + ')' : '') + '</th>').join('') + '</tr></thead><tbody>' +
            r.v2.map((v2, b) => r.x.map((x, a) => '<tr>' + (r.p2 ? '<td>' + esc(fmt(v2)) + '</td>' : '') + '<td class="col-num">' + esc(fmt(x, r.p1.un === 'Hz' ? 'Hz' : '')) + '</td>' + r.saidas.map(([k, , un]) => '<td class="col-num">' + esc(fmt(r.y[k][b][a], ['F', 'S', 'Ω', 'H', 'J', 'W', 'A', 'N', 'T', 'Wb', 's'].includes(un) ? un : '')) + '</td>').join('') + '</tr>').join('')).join('') + '</tbody></table></div></div>';
        // estatística de torque e dinâmica do êmbolo
        if (r.y.T) {
            h += '<div class="card"><h2>Torque ao longo do giro</h2><div class="cartoes-num">' + r.v2.map((_, b) => { const y = r.y.T[b].filter(isFinite); if (!y.length) return ''; const m = y.reduce((a, c) => a + c, 0) / y.length, rp = Math.max(...y) - Math.min(...y); return num('Médio — ' + nome2(b), fmt(m, 'N·m'), 'ondulação pico a pico ' + fmt(rp, 'N·m') + (m ? ' (' + fmt(100 * rp / Math.abs(m), '', 3) + ' %)' : '')); }).join('') + '</div><p class="nota">Com corrente zero, a curva é o torque de relutância (cogging) dos ímãs com as ranhuras.</p></div>';
        }
        const forcaK = ['Fz', 'Fx', 'Fy'].find(k => r.y[k] && r.y[k][0].some(isFinite));
        if (forcaK && /pos\.|z_emb|gap|pos/.test(r.p1.k) && r.p1.un === 'mm') h += blocoDinamica(r, forcaK);
        el.innerHTML = h;
        Graficos.ativar(el);
        if (forcaK && $('#din-res')) rodarDinamica();
    }
    function blocoDinamica(r, k) {
        const d = estado.dinamica || (estado.dinamica = { m: 0.02, k: 10, x0mola: 25, c: 0.2, x0: 20, v0: 0, T: 0.1, curva: r.v2.length - 1 });
        const c = (rot, ch, un) => '<label>' + esc(rot) + ' <small>(' + esc(un) + ')</small><input type="text" inputmode="decimal" data-campo="dinamica.' + ch + '" data-tipo="num" value="' + esc(numTxt(d[ch])) + '"></label>';
        return '<div class="card"><h2>Movimento (força eletromagnética + mola)</h2><p class="nota">Usa a curva de ' + esc(k) + ' contra ' + esc(r.p1.rot) + ' (interpolada) e resolve m·ẍ = F(x) − k·(x − x_livre) − c·ẋ, com batentes no início e no fim da curva.</p>' +
            '<div class="grade-campos">' + c('Massa móvel', 'm', 'kg') + c('Rigidez da mola', 'k', 'N/m') + c('Posição livre da mola', 'x0mola', 'mm') + c('Amortecimento', 'c', 'N·s/m') + c('Posição inicial', 'x0', 'mm') + c('Velocidade inicial', 'v0', 'm/s') + c('Tempo simulado', 'T', 's') +
            (r.v2.length > 1 ? '<label>Curva<select data-campo="dinamica.curva" data-tipo="num">' + r.v2.map((v, b) => '<option value="' + b + '"' + (d.curva === b ? ' selected' : '') + '>' + esc(siTxt(v)) + '</option>').join('') + '</select></label>' : '') + '</div><div id="din-res"></div></div>';
    }
    function rodarDinamica() {
        const r = varRes, k = ['Fz', 'Fx', 'Fy'].find(q => r.y[q] && r.y[q][0].some(isFinite)), d = estado.dinamica, b = Math.min(d.curva || 0, r.v2.length - 1);
        const xs = r.x, Fs = r.y[k][b];
        const F = x => { if (x <= xs[0]) return Fs[0]; if (x >= xs[xs.length - 1]) return Fs[Fs.length - 1]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return Fs[i - 1] + t * (Fs[i] - Fs[i - 1]); } return 0; };
        const n = 2000, dt = d.T / n, xmin = Math.min(xs[0], xs[xs.length - 1]), xmax = Math.max(xs[0], xs[xs.length - 1]);
        let x = d.x0 * 1e-3, v = d.v0;
        const T = [], X = [], FF = [];
        const acel = (x, v) => (F(x * 1e3) - d.k * (x - d.x0mola * 1e-3) - d.c * v) / Math.max(d.m, 1e-9);
        for (let i = 0; i <= n; i++) {
            T.push(i * dt); X.push(x * 1e3); FF.push(F(x * 1e3));
            const k1x = v, k1v = acel(x, v), k2x = v + k1v * dt / 2, k2v = acel(x + k1x * dt / 2, v + k1v * dt / 2), k3x = v + k2v * dt / 2, k3v = acel(x + k2x * dt / 2, v + k2v * dt / 2), k4x = v + k3v * dt, k4v = acel(x + k3x * dt, v + k3v * dt);
            x += dt / 6 * (k1x + 2 * k2x + 2 * k3x + k4x); v += dt / 6 * (k1v + 2 * k2v + 2 * k3v + k4v);
            if (x * 1e3 < xmin) { x = xmin * 1e-3; v = 0; } if (x * 1e3 > xmax) { x = xmax * 1e-3; v = 0; }
        }
        $('#din-res').innerHTML = '<div class="grafs-2"><div>' + Graficos.linhas({ titulo: 'Posição no tempo', xun: 's', xlabel: 'Tempo (s)', ylabel: 'Posição (mm)', series: [{ nome: 'x(t)', x: T, y: X }], h: 240 }) + '</div><div>' +
            Graficos.linhas({ titulo: 'Força eletromagnética no tempo', xun: 's', yun: 'N', xlabel: 'Tempo (s)', ylabel: k + ' (N)', series: [{ nome: k, x: T, y: FF }], h: 240 }) + '</div></div>' +
            '<p class="nota">Posição final ' + esc(fmt(X[X.length - 1], '', 4)) + ' mm.</p>';
        Graficos.ativar($('#din-res'));
    }

    /* ======================= 8. relatório ======================= */
    function rRelatorio() {
        const e = estado, ms = materiaisUsados().map(mat), r = resultado;
        const f = e.estudo === 'ondas' ? e.ondas.fc : e.estudo === 'eletrico' && e.eletrico.modo === 'ac' ? e.eletrico.f : 0;
        let h = titulo(8, 'Relatório', 'Dados, método e resultados para imprimir, salvar em PDF ou baixar.') +
            '<div class="barra-acoes botoes" style="margin-bottom:.8rem"><button type="button" class="btn btn-primary" data-acao="imprimir">🖨 Imprimir / salvar PDF</button><button type="button" class="btn btn-secondary" data-acao="baixar-html">⬇ Baixar HTML</button>' + (varRes ? '<button type="button" class="btn btn-secondary" data-acao="var-csv">⬇ Variação (CSV)</button>' : '') + '</div>';
        let c = '<h1>' + esc(e.nome || 'Simulação de campos') + '</h1><p class="muted">Gerado em ' + esc(new Date().toLocaleString('pt-BR')) + ' com o Simulador de Campos (https://marlonsigales.github.io/simulador-de-campo/).</p>';
        const img = Vista3D.imagem && vista3dOk ? Vista3D.imagem() : null;
        c += '<h2>1. Estudo</h2><p><b>' + esc(ESTUDOS[e.estudo].nome) + '</b> · ' + esc({ '3d': '3D', '2d': '2D plano (corte ' + e.plano.toUpperCase() + ' em ' + numTxt(e.corte) + ' mm)', axi: '2D axissimétrico (eixo z)' }[e.dim]) + '. ' + esc(descFonte()) + '</p>';
        if (img) c += '<img class="fig3d" src="' + img + '" alt="Desenho 3D">';
        c += '<h2>2. Geometria</h2><div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Peça</th><th>Tipo</th><th>Papel</th><th>Material</th><th>Posição (mm)</th><th>Dimensões / parâmetros</th></tr></thead><tbody>' +
            e.objetos.map(o => '<tr><td>' + esc(o.nome) + '</td><td>' + esc(o.tipo === 'conjunto' ? Geometria.CONJUNTOS[o.sub].nome : Geometria.TIPOS[o.tipo].nome) + '</td><td>' + esc(o.tipo === 'conjunto' ? 'vários' : Geometria.PAPEIS[o.papel]) + '</td><td>' + esc(o.tipo === 'conjunto' ? '—' : (o.tipo === 'transdutor' || o.tipo === 'receptor' ? '—' : mat(o.material).nome)) + '</td><td>' + esc((o.pos || []).map(numTxt).join('; ')) + '</td><td class="pequeno">' +
                esc(o.tipo === 'conjunto' ? Geometria.CONJUNTOS[o.sub].params.map(([k, rot, , un]) => rot + ': ' + (un === 'material' ? mat(o.p[k]).nome : numTxt(o.p[k]) + (un ? ' ' + un : ''))).join(' · ') : Object.entries(o.d).map(([k, v]) => k + ' = ' + numTxt(v)).join(' · ') + (o.f && Object.keys(o.f).length ? ' · ' + Object.entries(o.f).map(([k, v]) => k + ' = ' + v).join(' · ') : '')) + '</td></tr>').join('') + '</tbody></table></div>';
        c += '<h2>3. Materiais' + (f ? ' (em ' + esc(fmt(f, 'Hz')) + ')' : '') + '</h2><div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Material</th><th>Modelo e parâmetros</th><th class="col-num">ε\'</th><th class="col-num">ε\'\'</th><th class="col-num">σ (S/m)</th><th class="col-num">μr</th></tr></thead><tbody>' +
            ms.map(m => { const p = Materiais.propriedades(m, f || 1e3); return '<tr><td>' + esc(m.nome) + '</td><td class="pequeno">' + esc(m.modelo + ': ' + (Materiais.PARAMS[m.modelo] || []).map(q => q.rot + ' ' + siTxt(m.p[q.k]) + (q.un ? ' ' + q.un : '')).join(' · ')) + '</td><td class="col-num">' + esc(fmt(p.epsR)) + '</td><td class="col-num">' + esc(fmt(p.epsI)) + '</td><td class="col-num">' + esc(fmt(p.sigma)) + '</td><td class="col-num">' + esc(fmt(p.muR)) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
            '<p class="pequeno">' + ms.map(m => notaModelo(m)).filter((v, i, a) => v && a.indexOf(v) === i).map(esc).join(' ') + '</p>';
        c += '<h2>4. Meio, contorno e malha</h2><p>Meio externo: ' + esc(mat(e.meio.material).nome) + '; sistema ' + (e.meio.fechamento === 'terra' ? 'fechado' : 'aberto') + '; margem ' + numTxt(e.meio.margem) + ' %; malha ' + esc(e.malha.qualidade) + (r ? ' (' + (r.resumo.nos || 0).toLocaleString('pt-BR') + ' nós)' : '') + '.</p>';
        c += '<h2>5. Método</h2>' + metodo();
        c += '<h2>6. Resultados</h2>' + secaoResultadoRel();
        if (varRes) {
            c += '<h2>7. Variação de parâmetros</h2><p>' + esc(varRes.p1.rot) + ' de ' + esc(siTxt(varRes.x[0])) + ' a ' + esc(siTxt(varRes.x[varRes.x.length - 1])) + ' ' + esc(varRes.p1.un || '') + (varRes.p2 ? '; família: ' + esc(varRes.p2.rot) + ' = ' + varRes.v2.map(siTxt).join('; ') : '') + '.</p>';
            c += varRes.saidas.map(([k, rot, un]) => Graficos.linhas({ titulo: rot, xlog: varRes.log, xlabel: varRes.p1.rot + (varRes.p1.un ? ' (' + varRes.p1.un + ')' : ''), ylabel: rot + (un ? ' (' + un + ')' : ''), series: varRes.v2.map((v, b) => ({ nome: varRes.p2 ? siTxt(v) + ' ' + (varRes.p2.un || '') : rot, x: varRes.x, y: varRes.y[k][b] })), h: 260 })).join('');
        }
        c += '<h2>Limitações</h2><ul><li>Materiais lineares e isotrópicos; ferro sem saturação nem histerese; sem correntes induzidas no estudo magnético.</li><li>Elétrico AC quase-estático: válido enquanto o desenho for bem menor que o comprimento de onda no meio.</li><li>Ondas: meios lineares (não geram harmônicas novas); acústica como fluido (sem cisalhamento); 2D supõe o desenho infinito na direção normal ao plano.</li><li>Modelos de solo e grãos com parâmetros de ajuste: calibrar com medidas para uso quantitativo.</li></ul>';
        c += '<h2>Referências</h2><ul class="pequeno"><li>Dobson, M. C.; Ulaby, F. T.; Hallikainen, M. T.; El-Rayes, M. A. Microwave dielectric behavior of wet soil — Part II: dielectric mixing models. IEEE Trans. Geosci. Remote Sens., GE-23(1), 1985.</li><li>Topp, G. C.; Davis, J. L.; Annan, A. P. Electromagnetic determination of soil water content. Water Resour. Res., 16(3), 1980.</li><li>Rhoades, J. D.; Raats, P. A. C.; Prather, R. J. Effects of liquid-phase electrical conductivity, water content, and surface conductivity on bulk soil electrical conductivity. Soil Sci. Soc. Am. J., 40, 1976.</li><li>Nelson, S. O.; Trabelsi, S. Factors influencing the dielectric properties of agricultural and food products. J. Microw. Power Electromagn. Energy, 46(2), 2012.</li><li>Stogryn, A. Equations for calculating the dielectric constant of saline water. IEEE Trans. Microw. Theory Tech., 19(8), 1971.</li><li>Yee, K. S. Numerical solution of initial boundary value problems involving Maxwell\'s equations in isotropic media. IEEE Trans. Antennas Propag., 14(3), 1966.</li><li>Taflove, A.; Hagness, S. C. Computational Electrodynamics: The Finite-Difference Time-Domain Method. Artech House.</li><li>Coulomb, J. L. A methodology for the determination of global electromechanical quantities from a finite element analysis and its application to the evaluation of magnetic forces, torques and stiffness. IEEE Trans. Magn., 19(6), 1983.</li><li>Jin, J. The Finite Element Method in Electromagnetics. Wiley.</li></ul>';
        c += '<h2>Como citar</h2><p>SIGALES, M. S.; ARAÚJO, Á. S. Simulador de Campos: elementos finitos para campos elétricos, magnéticos e ondas no navegador. Pelotas: UFPel, 2026. Disponível em: https://marlonsigales.github.io/simulador-de-campo/.</p><p class="pequeno">Desenvolvedores: Marlon Soares Sigales e Ádamo de Sousa Araújo · Equipe Inova Agro - UFPel - EMBRAPII.</p>';
        $('#pag-relatorio').innerHTML = h + '<div class="relatorio" id="relatorio-corpo">' + c + '</div>';
        Graficos.ativar($('#pag-relatorio'));
    }
    function secaoResultadoRel() {
        const rr = estado.relRes;
        if (!rr || rr.estudo !== estado.estudo) return '<p class="muted">Simule na etapa 6 para incluir os resultados (números, mapa do campo, vista 3D e gráficos).</p>';
        let h = '<p class="pequeno">Simulação de ' + esc(rr.quando) + '.' + (rr.assinatura !== assinatura(estado) ? ' <b>O projeto mudou depois desta simulação</b>: simule de novo para atualizar.' : '') + '</p>' + rr.texto + (rr.tabela || '');
        if (rr.eq) h += '<h3>Equação aproximada do meio e do sistema</h3>' + rr.eq;
        if (rr.mapa) h += '<figure class="fig-res"><img src="' + rr.mapa + '" alt="Mapa do campo"><figcaption>' + esc(rr.mapaLegenda || 'Mapa do campo') + '</figcaption></figure>';
        if (rr.vista3d) h += '<figure class="fig-res"><img src="' + rr.vista3d + '" alt="Vista 3D do resultado"><figcaption>Vista 3D com o corte do campo</figcaption></figure>';
        if (rr.graficos && rr.graficos.length) h += rr.graficos.join('');
        return h;
    }
    function descFonte() {
        const e = estado;
        if (e.estudo === 'eletrico') return e.eletrico.modo === 'ac' ? 'AC quase-estático em ' + fmt(e.eletrico.f, 'Hz') + '.' : e.eletrico.modo === 'dc' ? 'Condução DC.' : 'Eletrostático.';
        if (e.estudo === 'magnetico') return 'Magnetostático; multiplicador das correntes ' + numTxt(e.magnetico.escalaCorrente) + '.';
        const o = e.ondas; return (o.tipo === 'acustica' ? 'Onda acústica' : 'Onda eletromagnética') + ': ' + { pulso: 'pulso gaussiano', burst: 'rajada senoidal de ' + o.ciclos + ' ciclos', quadrada: 'rajada quadrada de ' + o.ciclos + ' ciclos até a ' + o.harmonicas + 'ª harmônica', chirp: 'chirp até ' + fmt(o.f2, 'Hz'), cw: 'senoide contínua' }[o.forma] + ' em ' + fmt(o.fc, 'Hz') + ', amplitude ' + numTxt(o.amplitude) + (o.tipo === 'acustica' ? ' Pa' : ' V/m') + '.';
    }
    function metodo() {
        const e = estado;
        if (e.estudo === 'eletrico') return '<p>Elementos finitos de Lagrange de 1ª ordem (quadriláteros/hexaedros) em malha retilínea com linhas nas faces das peças e graduação geométrica; cada célula recebe o coeficiente médio dos materiais que a ocupam (8 subamostras no 3D, 4 no 2D).</p><div class="eq">∇·(κ ∇φ) = 0, κ = σ + jωε₀ε* (AC), κ = ε₀ε\' (eletrostático), κ = σ (DC)</div><p>Eletrodos com potencial imposto; metais sem eletrodo como condutores flutuantes. O sistema complexo simétrico é resolvido por COCG com Jacobi (real: gradiente conjugado). A corrente (ou carga) de cada eletrodo é o resíduo nos seus nós; Y = I/V = G + jωC; Z = 1/Y; tan δ = G/(ωC). No axissimétrico a integral leva o peso 2πr.</p>';
        if (e.estudo === 'magnetico') return '<p>3D: potencial escalar reduzido — o campo das bobinas Hs vem de Biot–Savart (espiras discretizadas em polígonos) e o ferro e os ímãs entram como correção:</p><div class="eq">∇·(μ∇ψ) = ∇·((μ − μ₀)Hs + Br), H = Hs − ∇ψ, B = μH + Br</div><p>2D plano (Az) e axissimétrico (Aφ):</p><div class="eq">∇·(ν∇A) = −J − ∇×(νBr), B = ∇×A</div><p>Indutância por energia, L = 2W/I² (no 3D, a energia no ar das bobinas é calculada exatamente pelas mútuas entre espiras com integrais elípticas). Força e torque pelo tensor de Maxwell T = ν(B⊗B − ½B²I) aplicado numa camada de elementos em volta do corpo (método de Coulomb): F = −∫ T·∇g dV.</p>';
        return '<p>Equações de Maxwell (ou da acústica linear) no tempo, discretizadas com elementos de aresta de ordem mínima em malha uniforme e massa concentrada (equivalente ao esquema de Yee), passo de tempo pelo critério de Courant. Meios dispersivos com um polo de Debye mais condução, ajustado ao modelo do material na faixa do sinal:</p><div class="eq">ε*(ω) ≈ ε∞ + Δε/(1 + jωτ) − jσ/(ωε₀)</div><p>O transdutor é uma abertura na face com apodização e atraso linear (inclinação do feixe), injetada como fronteira de campo total/espalhado: emite só para a frente e o que volta passa para trás da face, onde é gravado (eco com recepção focada na mesma direção). Bordas com camada absorvente graduada. Espectros por FFT; a razão saída/entrada mostra o que o caminho faz com cada frequência.</p>';
    }
    function resultadoTexto(r) {
        const s = r.resumo;
        if (r.estudo === 'eletrico') return '<ul>' + (s.C != null ? '<li>Capacitância: ' + esc(fmt(s.C, 'F')) + '</li>' : '') + (s.G != null ? '<li>Condutância: ' + esc(fmt(s.G, 'S')) + '</li>' : '') + (s.Zmod != null ? '<li>|Z| = ' + esc(fmt(s.Zmod, 'Ω')) + ', fase ' + esc(fmt(s.Zfase)) + '°, tan δ = ' + esc(fmt(s.tand)) + '</li>' : '') + '<li>|E| máximo: ' + esc(fmt(s.Emax, 'V/m')) + '</li><li>Energia: ' + esc(fmt(s.energia, 'J')) + (s.potencia ? '; potência dissipada: ' + esc(fmt(s.potencia, 'W')) : '') + '</li></ul>';
        if (r.estudo === 'magnetico') return '<ul><li>|B| máximo: ' + esc(fmt(s.Bmax, 'T')) + '</li>' + (s.L != null ? '<li>Indutância: ' + esc(fmt(s.L, 'H')) + '</li>' : '') + (s.forca ? '<li>Força no corpo: Fx ' + esc(fmt(s.forca.F[0], 'N')) + ', Fy ' + esc(fmt(s.forca.F[1], 'N')) + ', Fz ' + esc(fmt(s.forca.F[2], 'N')) + (r.dim === '2d' ? '; torque ' + esc(fmt(s.forca.torque, 'N·m')) : '') + '</li>' : '') + '</ul>';
        const a = r.analise || {};
        return '<ul><li>Abertura efetiva ' + esc(fmt(s.D * 1e-3, 'm')) + ', λ = ' + esc(fmt(s.lambda, 'm')) + (a.largura != null ? ', feixe −3 dB medido ' + esc(fmt(a.largura)) + '°' : '') + '</li><li>Energia que volta: ' + esc(fmt(100 * s.energiaRetorno / s.energiaInjetada, '', 3)) + ' %; absorvida: ' + esc(fmt(100 * s.energiaAbsorvida / s.energiaInjetada, '', 3)) + ' %</li>' + (a.tEco ? '<li>1º eco forte em ' + esc(fmt(a.tEco, 's')) + '</li>' : '') + '</ul>' + (a.tabelaHarm || '');
    }

    /* ======================= eventos ======================= */
    function aoMudarCampo(el) {
        const cam = el.dataset.campo; let v = el.value;
        if (el.dataset.tipo === 'num') { v = lerNum(v); if (!isFinite(v)) { aviso('Número inválido.'); return; } }
        else if (el.tagName === 'SELECT' && (v === 'true' || v === 'false')) v = v === 'true';
        definir(estado, cam, v);
        if (cam === 'estudo' || cam === 'dim' || cam === 'eletrico.modo' || cam === 'ondas.forma' || cam === 'ondas.tipo') { if (estado.estudo === 'ondas' && estado.dim === 'axi') estado.dim = '2d'; }
        salvar();
        const p = paginaAtual();
        if (['dim', 'plano', 'corte', 'eletrico.modo', 'ondas.forma', 'ondas.tipo', 'meio.fechamento', 'malha.qualidade', 'meio.margem', 'malha.hmin', 'meio.formato', 'meio.material'].includes(cam) || cam.startsWith('meio.dominio')) { if (p !== 'simular') render(); atualizarCena(); }
        if (cam === 'nome') $('#topbar-projeto-nome').textContent = estado.nome;
        if (cam.startsWith('varredura.')) { const m = $('#msg-var'); if (m && !rodando) m.textContent = contarPontos(); }
        if (cam.startsWith('dinamica.') && varRes) rodarDinamica();
        if (p === 'estudo' && cam === 'eletrico.f') render();
    }
    function aoMudarObjeto(el) {
        const o = estado.objetos.find(x => x.id === sel); if (!o) return;
        let v = el.value; const cam = el.dataset.obj;
        if (el.dataset.tipo === 'num') { v = lerNum(v); if (!isFinite(v)) { aviso('Número inválido.'); return; } }
        lembrar();
        if (o.tipo === 'conjunto' && cam.startsWith('p.')) o.p[cam.slice(2)] = v; else definir(o, cam, v);
        if (cam === 'papel') { o.f = o.f || {}; if (v === 'eletrodo' && o.f.potencial == null) o.f.potencial = 1; if (v === 'ima' && !/ndfeb|ima/.test(o.material)) o.material = 'ndfeb'; if ((v === 'eletrodo' || v === 'terra' || v === 'condutor') && mat(o.material).modelo !== 'metal') o.material = 'cobre'; props(); }
        if (cam === 'material') listaPecas();
        if (cam === 'nome') listaPecas();
        mudou();
    }
    function aoMudarMaterial(el) {
        const lista = mats(), base = Malha.material(lista, matSel);
        estado.materiais = estado.materiais || [];
        let m = estado.materiais.find(x => x.id === matSel);
        if (!m) { m = Materiais.copia(base); estado.materiais.push(m); }
        const cam = el.dataset.mat;
        if (cam === 'tabela') m.tabela = el.value.split(/\n/).map(l => l.split(/[;\t]/).map(lerNum)).filter(l => l.length >= 3 && l.every(isFinite));
        else if (el.dataset.tipo === 'num') { const v = lerNum(el.value); if (!isFinite(v)) { aviso('Número inválido.'); return; } if (cam.startsWith('ac.')) { m.ac = m.ac || {}; m.ac[cam.slice(3)] = v; } else m.p[cam.slice(2)] = v; }
        else m[cam] = el.value;
        salvar(); rMateriais(); atualizarCena();
    }

    document.addEventListener('change', ev => {
        const el = ev.target;
        if (el.id === 'importar-json') return importar(el);
        if (el.id === 'sel-exemplo') { if (el.value) carregarExemplo(el.value); el.value = ''; return; }
        if (el.dataset.campo) return aoMudarCampo(el);
        if (el.dataset.obj) return aoMudarObjeto(el);
        if (el.dataset.mat) return aoMudarMaterial(el);
        if (el.dataset.saida) { const s = estado.varredura.saidas; const k = el.dataset.saida; if (el.checked) { if (!s.includes(k)) s.push(k); } else estado.varredura.saidas = s.filter(x => x !== k); salvar(); return; }
        if (el.id === 'var-p1') { estado.varredura.p1 = el.value; const v = valorParam(estado, el.value); if (isFinite(v)) { estado.varredura.ini = v === 0 ? 0 : v / 2; estado.varredura.fim = v === 0 ? 10 : v * 2; estado.varredura.log = /g:f|g:fc/.test(el.value); } salvar(); rVariacoes(); return; }
        if (el.id === 'var-p2') { estado.varredura.p2 = el.value; const v = valorParam(estado, el.value); if (el.value && isFinite(v)) estado.varredura.v2 = [v * 0.5, v, v * 1.5].map(x => +x.toPrecision(3)).join('; '); salvar(); rVariacoes(); return; }
        if (el.id === 'viz-g') { viz.grandeza = el.value; viz.min = viz.max = null; prepararMapa(); return; }
        if (el.id === 'viz-n') { viz.normal = +el.value; viz.pos = -1; sonda = null; viz.janela = null; prepararMapa(); return; }
        if (el.id === 'viz-log') { viz.log = el.checked; desenharMapa(); return; }
        if (el.id === 'viz-setas') { viz.setas = el.checked; desenharMapa(); return; }
        if (el.id === 'viz-cont') { viz.contornos = el.checked; desenharMapa(); return; }
        if (el.id === 'viz-reg') { viz.regioes = el.checked; resultado && resultado.estudo === 'ondas' ? desenharOnda() : desenharMapa(); return; }
        if (el.id === 'viz-min' || el.id === 'viz-max') { const v = el.value.trim() === '' ? null : lerNum(el.value); viz[el.id === 'viz-min' ? 'min' : 'max'] = isFinite(v) ? v : null; desenharMapa(); return; }
        if (el.id === 'onda-modo') { viz.modoOnda = el.value; pararAnimacao(); desenharOnda(); return; }
        if (el.id === 'onda-db') { viz.db = el.checked; desenharOnda(); return; }
        if (el.id === 'sel-conjunto') return;
        if (el.id === 'auto-sim') { estado.autoSim = el.checked; salvar(); if (el.checked) verificarDesatualizado(); return; }
        if (el.dataset.ctrlLim != null) { const c = estado.controles[+el.dataset.ctrlLim], v = lerNum(el.value); if (c && isFinite(v)) { c[el.dataset.l] = v; if (c.log && !(c.min > 0 && c.max > 0)) c.log = false; salvar(); rAoVivo(); } return; }
        if (el.dataset.ctrl != null) { aplicarControle(el, true); return; }
    });
    function aplicarControle(el, fim) {
        const i = +el.dataset.ctrl, c = estado.controles[i]; if (!c) return;
        const v = arred(valorControle(c, el.value / 1000));
        aplicarParam(estado, c.k, v);
        const P = parametros().find(x => x.k === c.k), sp = document.getElementById('ctrl-val-' + i);
        if (sp) sp.textContent = siTxt(v) + (P && P.un ? ' ' + P.un : '');
        salvar();
        atualizarVistaRes();
        if (estado.autoSim === false && fim) aviso('Valor aplicado. Clique em ▶ Simular (ou ligue "Atualizar sozinho").');
    }
    document.addEventListener('input', ev => {
        const el = ev.target;
        if (el.id === 'viz-pos') { viz.pos = +el.value; desenharMapa(); }
        if (el.id === 'onda-quadro') { viz.quadro = +el.value; pararAnimacao(); desenharOnda(); }
        if (el.dataset.ctrl != null) aplicarControle(el, false);
    });
    document.addEventListener('click', ev => {
        const b = ev.target.closest('[data-acao]'); if (!b) return;
        const ac = b.dataset.acao;
        if (b.type === 'checkbox' && ac !== 'dominio-fixo') return;
        switch (ac) {
            case 'simular': simular(); break;
            case 'eq-ajustar': ajustarEquacao(); break;
            case 'ctrl-add': { const k = $('#ctrl-novo').value; if (!k) return; estado.controles = estado.controles || []; if (!estado.controles.some(c => c.k === k)) estado.controles.push(novoControle(k)); salvar(); rAoVivo(); break; }
            case 'ctrl-del': estado.controles.splice(+b.dataset.i, 1); salvar(); rAoVivo(); break;
            case 'vres': if (vistaResOk) vistaRes.vista(b.dataset.v); break;
            case 'vres-alcas': document.querySelectorAll('[data-acao="vres-alcas"]').forEach(x => x.classList.toggle('ativo', x === b)); if (vistaResOk) vistaRes.modoAlcas(b.dataset.m); break;
            case 'cancelar': Trabalhador.cancelar(); break;
            case 'estudo': case 'estudo-zero':
                if (ac === 'estudo-zero') { if (estado.objetos.length && !confirm('Começar um projeto novo? O desenho atual será apagado deste navegador (exporte antes se quiser guardar).')) return; estado = Exemplos.base({ estudo: b.dataset.e, dim: b.dataset.e === 'ondas' ? '2d' : '3d', plano: b.dataset.e === 'ondas' ? 'xz' : 'xy' }); resultado = null; varRes = null; sel = null; salvar(); location.hash = '#desenho'; render(); break; }
                estado.estudo = b.dataset.e; if (estado.estudo === 'ondas' && estado.dim === 'axi') estado.dim = '2d'; resultado = resultado && resultado.estudo === estado.estudo ? resultado : null; salvar(); render(); break;
            case 'exemplo': carregarExemplo(b.dataset.id); break;
            case 'novo': if (confirm('Começar do zero? O projeto atual será apagado deste navegador (exporte antes se quiser guardar).')) { estado = Exemplos.base(); resultado = null; varRes = null; sel = null; salvar(); location.hash = '#inicio'; render(); atualizarCena(); } break;
            case 'exportar': baixar((estado.nome || 'simulacao').replace(/[^\w\-]+/g, '_') + '.campo.json', JSON.stringify(estado, null, 1), 'application/json'); break;
            case 'fechar-menu': document.body.classList.remove('sidebar-aberta'); break;
            case 'add': adicionar(b.dataset.t); break;
            case 'add-conjunto': { const s = $('#sel-conjunto').value; if (!s) { aviso('Escolha um conjunto na lista.'); return; } adicionar(s); break; }
            case 'selecionar': sel = b.dataset.id; listaPecas(); props(); atualizarCena(); break;
            case 'visivel': { const o = estado.objetos.find(x => x.id === b.dataset.id); lembrar(); o.visivel = o.visivel === false; mudou(); listaPecas(); break; }
            case 'duplicar': duplicar(); break;
            case 'apagar': apagar(); break;
            case 'ordem': { const i = estado.objetos.findIndex(x => x.id === sel), j = i + (+b.dataset.d); if (i < 0 || j < 0 || j >= estado.objetos.length) return; lembrar(); [estado.objetos[i], estado.objetos[j]] = [estado.objetos[j], estado.objetos[i]]; mudou(); listaPecas(); break; }
            case 'explodir': explodir(); break;
            case 'vista': Vista3D.vista(b.dataset.v); break;
            case 'alcas': document.querySelectorAll('[data-acao="alcas"]').forEach(x => x.classList.toggle('ativo', x === b)); Vista3D.modoAlcas(b.dataset.m); break;
            case 'desfazer': desfazer(); break;
            case 'refazer': refazer(); break;
            case 'mat-sel': matSel = b.dataset.id; rMateriais(); break;
            case 'mat-duplicar': { const m = Materiais.copia(mat(matSel)); m.id = 'm_' + Math.random().toString(36).slice(2, 8); m.nome += ' (cópia)'; m.cat = 'Meus materiais'; estado.materiais.push(m); matSel = m.id; salvar(); rMateriais(); break; }
            case 'mat-novo': { const m = { id: 'm_' + Math.random().toString(36).slice(2, 8), nome: 'Material medido', cat: 'Meus materiais', modelo: 'tabela', p: {}, cor: '#8a5cd0', tabela: [[1e3, 10, 5, 0.001], [1e6, 8, 1, 0.001], [1e9, 6, 0.5, 0.001]], ac: { rho: 1000, c: 1500, alfa: 0.5, y: 1 } }; estado.materiais.push(m); matSel = m.id; salvar(); rMateriais(); break; }
            case 'mat-restaurar': estado.materiais = estado.materiais.filter(x => x.id !== matSel); if (!Materiais.BIBLIOTECA.some(x => x.id === matSel)) matSel = 'ar'; salvar(); rMateriais(); atualizarCena(); break;
            case 'dominio-fixo': {
                if (b.checked) { let mn = [-50, -50, -50], mx = [50, 50, 50]; try { const pr = Geometria.expandir(estado.objetos); if (pr.length) { mn = [1e9, 1e9, 1e9]; mx = [-1e9, -1e9, -1e9]; for (const p of pr) { const [a, c] = Geometria.caixaMundial(p); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[k]); mx[k] = Math.max(mx[k], c[k]); } } const m = 0.3 * Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]); mn = mn.map(v => Math.round(v - m)); mx = mx.map(v => Math.round(v + m)); } } catch (e) { } estado.meio.dominio = { min: mn, max: mx }; }
                else estado.meio.dominio = null;
                salvar(); rMeio(); break;
            }
            case 'sonda': sonda = []; aviso('Clique em dois pontos do mapa.'); break;
            case 'mapa-3d': viz.no3d = true; resultado.estudo === 'ondas' ? mostrarNo3dOnda() : mostrarNo3d(); aviso('O corte também foi posto no desenho 3D (etapa 3); a vista 3D do resultado fica acima do mapa.'); break;
            case 'mapa-png': { const cv = $('#mapa'); if (cv) { const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = 'mapa.png'; a.click(); } break; }
            case 'mapa-csv': mapaCsv(); break;
            case 'animar': animar(); break;
            case 'varrer': varrer(); break;
            case 'cancelar-var': varCancel = true; Trabalhador.cancelar(); break;
            case 'var-csv': varCsv(); break;
            case 'imprimir': window.print(); break;
            case 'baixar-html': baixarHtml(); break;
        }
    });
    document.addEventListener('pointerdown', ev => {
        if (ev.target.id !== 'mapa' || !ultimoMapa || !ultimoMapa.busca) return;
        if (sonda && sonda.length < 2) {
            const r = ev.target.getBoundingClientRect(), p = ultimoMapa.busca(ev.clientX - r.left, ev.clientY - r.top); if (!p) return;
            const u = ultimoMapa.u0 + (ev.clientX - r.left - ultimoMapa.ox) / ultimoMapa.esc;
            sonda.push({ u, v: p.v });
            desenharMapa();
        }
    });
    let arrasteMapa = null;
    document.addEventListener('wheel', ev => {
        if (ev.target.id !== 'mapa' || !ultimoMapa) return;
        ev.preventDefault();
        const r = ev.target.getBoundingClientRect();
        zoomMapa(ev.deltaY > 0 ? 1.2 : 1 / 1.2, ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
    document.addEventListener('dblclick', ev => { if (ev.target.id === 'mapa') { viz.janela = null; if (resultado && resultado.estudo === 'ondas') viz.janela = null; redesenhar(); } });
    document.addEventListener('pointerdown', ev => { if (ev.target.id === 'mapa' && ultimoMapa && !(sonda && sonda.length < 2)) arrasteMapa = { x: ev.clientX, y: ev.clientY, j: [ultimoMapa.u0, ultimoMapa.u1, ultimoMapa.v0, ultimoMapa.v1], esc: ultimoMapa.esc }; });
    document.addEventListener('pointerup', () => { arrasteMapa = null; });
    document.addEventListener('pointermove', ev => {
        if (arrasteMapa && ev.buttons) {
            const du = (ev.clientX - arrasteMapa.x) / arrasteMapa.esc, dv = (ev.clientY - arrasteMapa.y) / arrasteMapa.esc, j = arrasteMapa.j;
            if (Math.abs(ev.clientX - arrasteMapa.x) + Math.abs(ev.clientY - arrasteMapa.y) > 3) { viz.janela = [j[0] - du, j[1] - du, j[2] + dv, j[3] + dv]; redesenhar(); }
            return;
        }
        if (ev.target.id !== 'mapa' || !ultimoMapa || !ultimoMapa.busca) { const l = $('#leitura'); if (l && ev.target.id !== 'mapa') l.hidden = true; return; }
        const r = ev.target.getBoundingClientRect(), p = ultimoMapa.busca(ev.clientX - r.left, ev.clientY - r.top), l = $('#leitura'); if (!l) return;
        if (!p) { l.hidden = true; return; }
        const d = ultimoMapa.dados;
        l.hidden = false;
        l.textContent = fmt(p.u, 'm', 3) + ', ' + fmt(p.v, 'm', 3) + ' → ' + fmt(p.val, d.unidade && d.unidade !== 'dB' ? d.unidade : '', 4) + (d.unidade === 'dB' ? ' dB' : '');
    });
    document.addEventListener('keydown', ev => {
        if (paginaAtual() !== 'desenho' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
        if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); desfazer(); }
        else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); refazer(); }
        else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') { ev.preventDefault(); duplicar(); }
        else if (ev.key === 'Delete') apagar();
        else if (ev.key === 'Escape') { sel = null; listaPecas(); props(); atualizarCena(); }
    });
    document.querySelector('.sidebar-toggle').addEventListener('click', () => document.body.classList.toggle('sidebar-aberta'));
    window.addEventListener('hashchange', render);
    window.addEventListener('resize', () => { if (paginaAtual() === 'simular' && resultado) { resultado.estudo === 'ondas' ? desenharOnda() : desenharMapa(); } });

    function duplicar() { const o = estado.objetos.find(x => x.id === sel); if (!o) return; lembrar(); const c = JSON.parse(JSON.stringify(o)); c.id = Geometria.novoId(); c.nome += ' (cópia)'; c.pos = [c.pos[0] + 5, c.pos[1] + 5, c.pos[2]]; estado.objetos.push(c); sel = c.id; mudou(); listaPecas(); props(); }
    function apagar() { const i = estado.objetos.findIndex(x => x.id === sel); if (i < 0) return; lembrar(); estado.objetos.splice(i, 1); sel = null; mudou(); listaPecas(); props(); }
    function explodir() {
        const i = estado.objetos.findIndex(x => x.id === sel); if (i < 0) return; const o = estado.objetos[i]; if (o.tipo !== 'conjunto') return;
        lembrar();
        const prims = Geometria.expandir([o]).map(p => ({ id: Geometria.novoId(), nome: p.nome, tipo: p.tipo, papel: p.papel, material: p.material, pos: p.t.map(v => Math.round(v * 1e4) / 1e4), rot: Geometria.eulerDe(p.R), d: Object.assign({}, p.d), f: Object.assign({}, p.f), visivel: true }));
        estado.objetos.splice(i, 1, ...prims); sel = prims[0] ? prims[0].id : null; mudou(); listaPecas(); props();
        aviso('O conjunto virou ' + prims.length + ' peças soltas.');
    }
    function desfazer() { if (!pilhaDesfazer.length) return; pilhaRefazer.push(JSON.stringify(estado.objetos)); estado.objetos = JSON.parse(pilhaDesfazer.pop()); if (!estado.objetos.find(o => o.id === sel)) sel = null; mudou(); listaPecas(); props(); }
    function refazer() { if (!pilhaRefazer.length) return; pilhaDesfazer.push(JSON.stringify(estado.objetos)); estado.objetos = JSON.parse(pilhaRefazer.pop()); mudou(); listaPecas(); props(); }
    function carregarExemplo(id) {
        const ex = Exemplos.porId(id); if (!ex) return;
        if (estado.objetos.length && !confirm('Carregar o exemplo "' + ex.nome + '"? O projeto atual será substituído (exporte antes se quiser guardar).')) return;
        estado = normalizar(ex.criar());
        // chaves de varredura com índice de peça → id
        const fixa = k => k && k.replace(/^o:(\d+):/, (m, i) => 'o:' + (estado.objetos[+i] ? estado.objetos[+i].id : i) + ':');
        estado.varredura.p1 = fixa(estado.varredura.p1); estado.varredura.p2 = fixa(estado.varredura.p2);
        resultado = null; varRes = null; sel = null; pilhaDesfazer = []; salvar();
        location.hash = '#desenho'; render(); atualizarCena(); if (vista3dOk) Vista3D.vista('iso');
        aviso('Exemplo carregado: ' + esc(ex.nome) + '. Clique em ▶ Simular.');
    }
    function importar(inp) {
        const f = inp.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { try { estado = normalizar(JSON.parse(rd.result)); resultado = null; varRes = null; sel = null; salvar(); location.hash = '#desenho'; render(); atualizarCena(); aviso('Projeto aberto.'); } catch (e) { aviso('Arquivo inválido.'); } inp.value = ''; };
        rd.readAsText(f);
    }
    function varCsv() {
        const r = varRes; if (!r) return;
        let s = (r.p2 ? r.p2.rot + ';' : '') + r.p1.rot + ';' + r.saidas.map(([, rot, un]) => rot + (un ? ' (' + un + ')' : '')).join(';') + '\n';
        r.v2.forEach((v2, b) => r.x.forEach((x, a) => { s += (r.p2 ? v2 + ';' : '') + x + ';' + r.saidas.map(([k]) => r.y[k][b][a]).join(';') + '\n'; }));
        baixar('variacao.csv', s.replace(/\./g, ','), 'text/csv');
    }
    function mapaCsv() {
        if (!ultimoMapa) return; const d = ultimoMapa.dados, nu = d.us.length - 1, nv = d.vs.length - 1;
        let s = 'u (m);v (m);' + d.q.nome + (d.unidade ? ' (' + d.unidade + ')' : '') + '\n';
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) s += ((d.us[i] + d.us[i + 1]) / 2) + ';' + ((d.vs[j] + d.vs[j + 1]) / 2) + ';' + d.val[i + nu * j] + '\n';
        baixar('corte.csv', s.replace(/\./g, ','), 'text/csv');
    }
    function baixarHtml() {
        rRelatorio();
        const corpo = $('#relatorio-corpo').innerHTML, css = Array.from(document.styleSheets).map(sh => { try { return Array.from(sh.cssRules).map(r => r.cssText).join('\n'); } catch (e) { return ''; } }).join('\n');
        baixar((estado.nome || 'relatorio').replace(/[^\w\-]+/g, '_') + '.html', '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + esc(estado.nome) + '</title><style>' + css + '</style></head><body><div class="container"><div class="relatorio">' + corpo + '</div><p class="pequeno">© 2026 Simulador de Campos — Marlon Sigales. Gerado em https://marlonsigales.github.io/simulador-de-campo/</p></div></body></html>', 'text/html');
    }

    /* ======================= início ======================= */
    estado = carregar() || normalizar(Exemplos.LISTA[0].criar());
    if (!carregar()) { const fixa = k => k && k.replace(/^o:(\d+):/, (m, i) => 'o:' + (estado.objetos[+i] ? estado.objetos[+i].id : i) + ':'); estado.varredura.p1 = fixa(estado.varredura.p1); estado.varredura.p2 = fixa(estado.varredura.p2); salvar(); }
    $('#sel-exemplo').innerHTML = '<option value="">🧪 Carregar um exemplo…</option>' + Exemplos.LISTA.map(e => '<option value="' + e.id + '">' + esc(e.nome) + '</option>').join('');
    render();
    window.SimuladorCampo = { estado: () => estado, resultado: () => resultado, varRes: () => varRes, simular, carregarExemplo };
})();
