/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * TRABALHADOR — roda a montagem da malha e a solução num Web Worker criado a partir do próprio código dos módulos
 * (funciona também abrindo o index.html direto do disco). Se o navegador não deixar criar o worker, roda na página.
 */
'use strict';

const Trabalhador = (function () {
    let worker = null, fila = null, seq = 0;

    function fonte() {
        return '"use strict";\n' + moduloMateriais.toString() + '\n' + moduloGeometria.toString() + '\n' + moduloMalha.toString() + '\n' + moduloNucleo.toString() + '\n' +
            'var Materiais = moduloMateriais(); var Geometria = moduloGeometria(); var Malha = moduloMalha(); var Nucleo = moduloNucleo();\n' +
            '(' + corpoWorker.toString() + ')();';
    }

    /* código que roda dentro do worker */
    function corpoWorker() {
        self.onmessage = function (ev) {
            const m = ev.data;
            try {
                const t0 = Date.now();
                self.postMessage({ id: m.id, progresso: true, msg: 'Montando a malha…', frac: 0 });
                const P = Malha.montar(m.estado, m.cfg || {});
                const t1 = Date.now();
                const opc = Object.assign({}, m.opc || {}, {
                    progresso: (it, a, msg) => self.postMessage({ id: m.id, progresso: true, msg: msg || ('Iteração ' + it + ' · resíduo ' + Number(a).toExponential(1)), frac: msg && /%/.test(msg) ? (parseFloat(msg.match(/(\d+)%/)[1]) / 100) : null })
                });
                const R = Nucleo.resolver(P, opc);
                const t2 = Date.now();
                const saida = { id: m.id, ok: true, resumo: R.resumo, campo: R.campo, solucao: m.guardarSolucao ? R.solucao : null, tempos: { malha: t1 - t0, solucao: t2 - t1 },
                    problema: extrair(P) };
                self.postMessage(saida);
            } catch (e) {
                self.postMessage({ id: m.id, ok: false, erro: String(e && e.message || e) });
            }
        };
        function extrair(P) {
            const o = { estudo: P.estudo, avisos: P.avisos || [], regioes: P.regioes, fundo: P.fundo, fundoId: P.fundoId };
            if (P.grade) { o.grade = P.grade; o.regiao = P.regiao; }
            if (P.estudo === 'eletrico') { o.epsR = P.epsR; o.sigEf = P.sigEf; o.eletrodos = P.eletrodos; o.modo = P.modo; o.f = P.f; o.profundidade = P.profundidade; }
            if (P.estudo === 'magnetico') { o.mu = P.mu; o.Br = P.Br; o.temIma = P.temIma; o.profundidade = P.profundidade; o.bobinas = P.bobinas; }
            if (P.estudo === 'ondas') { o.tipo = P.tipo; o.dim = P.dim; o.tabela = P.tabela.map(t => ({ v: t.v, eta: t.eta })); o.onda = P.onda; o.transdutor = Object.assign({}, P.transdutor, { elems: null }); o.NL = P.NL; }
            return o;
        }
    }

    function criar() {
        try {
            const url = URL.createObjectURL(new Blob([fonte()], { type: 'text/javascript' }));
            const w = new Worker(url);
            w.onmessage = ev => { const m = ev.data; if (!fila || m.id !== fila.id) return; if (m.progresso) { fila.prog && fila.prog(m); return; } const f = fila; fila = null; m.ok ? f.ok(m) : f.erro(new Error(m.erro)); };
            w.onerror = ev => { if (fila) { const f = fila; fila = null; f.erro(new Error(ev.message || 'Erro no cálculo')); } ev.preventDefault && ev.preventDefault(); };
            return w;
        } catch (e) { return null; }
    }

    /** Roda um estudo. Retorna Promise com { resumo, campo, problema, tempos }. */
    function rodar(estado, cfg, opc, prog) {
        if (fila) cancelar();
        const id = ++seq;
        const copia = JSON.parse(JSON.stringify(estado));
        if (!worker) worker = criar();
        if (!worker) {
            // sem worker: roda na própria página
            return new Promise((ok, erro) => setTimeout(() => {
                try {
                    const P = Malha.montar(copia, cfg || {}), R = Nucleo.resolver(P, opc || {});
                    ok({ resumo: R.resumo, campo: R.campo, solucao: R.solucao, problema: Object.assign({}, P, { avisos: P.avisos || [] }), tempos: {} });
                } catch (e) { erro(e); }
            }, 20));
        }
        return new Promise((ok, erro) => {
            fila = { id, ok, erro, prog };
            worker.postMessage({ id, estado: copia, cfg: cfg || {}, opc: opc || {}, guardarSolucao: !!(opc && opc.guardarSolucao) });
        });
    }
    function cancelar() {
        if (worker) { worker.terminate(); worker = null; }
        if (fila) { const f = fila; fila = null; f.erro(new Error('cancelado')); }
    }
    function ocupado() { return !!fila; }
    return { rodar, cancelar, ocupado };
})();
