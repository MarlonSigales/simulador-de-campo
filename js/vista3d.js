/* © 2026 Simulador de Campos — Marlon Sigales. Todos os direitos reservados; copiar, reproduzir ou alterar exige autorização do autor (ver LICENSE).
 *
 * VISTA 3D — desenho com three.js (vendor/three, MIT): peças coloridas pelo material, seleção por clique, mover/girar com
 * as alças, vistas prontas, plano de corte dos modos 2D e o mapa de resultado mostrado dentro da cena. Unidades da cena: mm.
 */
'use strict';

function criarVista3D() {
    let cont, renderer, cena, camera, orbita, alcas, grupoObjetos, grade, eixos, planoCorte, planoMapa, raio, ponteiro;
    let aoSelecionar = null, aoMover = null, selecionado = null, grupos = {}, arrastando = false, ok = false, modo = 'translate';
    let caixaCena = null;

    function disponivel() { return typeof THREE !== 'undefined'; }

    function iniciar(el, cb) {
        if (!disponivel()) { el.innerHTML = '<div class="vazio">A visualização 3D não carregou (vendor/three).</div>'; return false; }
        cont = el; aoSelecionar = cb.selecionar; aoMover = cb.mover;
        try { renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); }
        catch (e) { el.innerHTML = '<div class="vazio">Este navegador não liberou o WebGL para o desenho 3D.</div>'; return false; }
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.setClearColor(0xf7faf9);
        el.appendChild(renderer.domElement);
        cena = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1e6);
        camera.up.set(0, 0, 1);
        camera.position.set(160, -220, 140);
        cena.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 0.75));
        const luz = new THREE.DirectionalLight(0xffffff, 0.65); luz.position.set(1, -1.4, 2); cena.add(luz);
        const luz2 = new THREE.DirectionalLight(0xffffff, 0.25); luz2.position.set(-1, 1, -0.5); cena.add(luz2);
        grupoObjetos = new THREE.Group(); cena.add(grupoObjetos);
        orbita = new THREE.OrbitControls(camera, renderer.domElement);
        orbita.enableDamping = false; orbita.screenSpacePanning = true;
        orbita.addEventListener('change', desenhar);
        alcas = new THREE.TransformControls(camera, renderer.domElement);
        alcas.setSize(0.8);
        alcas.addEventListener('change', desenhar);
        alcas.addEventListener('dragging-changed', ev => {
            orbita.enabled = !ev.value; arrastando = ev.value;
            if (!ev.value && alcas.object) informarMovimento(alcas.object, true);
        });
        alcas.addEventListener('objectChange', () => { if (alcas.object) informarMovimento(alcas.object, false); });
        cena.add(alcas);
        raio = new THREE.Raycaster(); ponteiro = new THREE.Vector2();
        let baixo = null;
        renderer.domElement.addEventListener('pointerdown', ev => { baixo = [ev.clientX, ev.clientY]; });
        renderer.domElement.addEventListener('pointerup', ev => {
            if (!baixo || arrastando) return;
            if (Math.hypot(ev.clientX - baixo[0], ev.clientY - baixo[1]) > 4) return;
            const r = renderer.domElement.getBoundingClientRect();
            ponteiro.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
            raio.setFromCamera(ponteiro, camera);
            const hits = raio.intersectObjects(grupoObjetos.children, true).filter(h => h.object.userData.origem);
            aoSelecionar && aoSelecionar(hits.length ? hits[0].object.userData.origem : null);
        });
        new ResizeObserver(redimensionar).observe(el);
        redimensionar();
        ok = true;
        return true;
    }

    function redimensionar() {
        if (!renderer || !cont) return;
        const w = cont.clientWidth || 600, h = cont.clientHeight || 420;
        renderer.setSize(w, h, false);
        camera.aspect = w / h; camera.updateProjectionMatrix(); desenhar();
    }
    function desenhar() { if (renderer) renderer.render(cena, camera); }

    function informarMovimento(g, fim) {
        const id = g.userData.id; if (!id || !aoMover) return;
        const r = 1e3, pos = [g.position.x, g.position.y, g.position.z].map(v => Math.round(v * r) / r);
        const rot = [g.rotation.x, g.rotation.y, g.rotation.z].map(v => Math.round(v * 180 / Math.PI * 100) / 100);
        aoMover(id, pos, rot, fim);
    }

    /* ---------- geometrias ---------- */
    function anel(ri, re, a0, da, seg) {
        const s = new THREE.Shape(), n = seg || 64;
        if (da >= 360) {
            s.absarc(0, 0, re, 0, Math.PI * 2, false);
            if (ri > 0) { const b = new THREE.Path(); b.absarc(0, 0, ri, 0, Math.PI * 2, true); s.holes.push(b); }
            return s;
        }
        const A0 = a0 * Math.PI / 180, A1 = (a0 + da) * Math.PI / 180;
        s.moveTo(re * Math.cos(A0), re * Math.sin(A0));
        s.absarc(0, 0, re, A0, A1, false);
        if (ri > 0) { s.lineTo(ri * Math.cos(A1), ri * Math.sin(A1)); s.absarc(0, 0, ri, A1, A0, true); } else s.lineTo(0, 0);
        s.closePath(); return s;
    }
    function extrudar(shape, h) { const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 48 }); g.translate(0, 0, -h / 2); return g; }
    function geometria(p) {
        const d = p.d;
        switch (p.tipo) {
            case 'caixa': return new THREE.BoxGeometry(Math.max(d.lx, 1e-3), Math.max(d.ly, 1e-3), Math.max(d.lz, 1e-3));
            case 'cilindro': { const g = new THREE.CylinderGeometry(d.r, d.r, d.h, 48); g.rotateX(Math.PI / 2); return g; }
            case 'transdutor': { const g = new THREE.CylinderGeometry(d.abertura / 2, d.abertura / 2, Math.max(d.esp, 0.5), 48); g.rotateX(Math.PI / 2); return g; }
            case 'tubo': case 'bobina': return extrudar(anel(d.ri, d.re, 0, 360), d.h);
            case 'setor': return extrudar(anel(d.ri, d.re, d.a0, d.da), d.h);
            case 'esfera': case 'receptor': return new THREE.SphereGeometry(d.r, 32, 16);
            case 'toro': return new THREE.TorusGeometry(d.R, d.r, 24, 64);
        }
        return new THREE.BoxGeometry(1, 1, 1);
    }

    function m4(R, t) { const m = new THREE.Matrix4(); m.set(R[0], R[1], R[2], t[0], R[3], R[4], R[5], t[1], R[6], R[7], R[8], t[2], 0, 0, 0, 1); return m; }

    /** Reconstrói a cena. objetos = estado.objetos; corMat(id) → cor; opc {selecionado, transparenteAr} */
    function atualizar(objetos, corMat, opc) {
        if (!ok) return;
        opc = opc || {};
        alcas.detach();
        while (grupoObjetos.children.length) { const c = grupoObjetos.children.pop(); c.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
        grupos = {};
        const prims = Geometria.expandir(objetos);
        for (const ob of objetos) {
            if (ob.visivel === false) continue;
            const g = new THREE.Group();
            g.rotation.order = 'ZYX';
            g.position.set(...(ob.pos || [0, 0, 0]));
            g.rotation.set(...(ob.rot || [0, 0, 0]).map(v => v * Math.PI / 180));
            g.userData.id = ob.id;
            const R0 = Geometria.matRot(ob.rot || [0, 0, 0]), t0 = ob.pos || [0, 0, 0];
            for (const p of prims.filter(q => q.origem === ob.id)) {
                const corHex = corMat(p.material);
                const transp = opc.todasTransparentes ? ob.id !== opc.selecionado : (opc.transparente && (p.papel === 'meio') && opc.transparente(p.material));
                const mat = new THREE.MeshStandardMaterial({
                    color: new THREE.Color(corHex), roughness: p.papel === 'eletrodo' || p.papel === 'terra' ? 0.35 : 0.7,
                    metalness: p.papel === 'eletrodo' || p.papel === 'terra' || p.papel === 'bobina' ? 0.35 : 0.05,
                    transparent: true, opacity: transp ? (opc.todasTransparentes ? 0.22 : 0.28) : (p.papel === 'meio' ? 0.82 : (p.papel === 'terra' ? 0.55 : 1)), side: THREE.DoubleSide, depthWrite: !transp
                });
                if (p.papel === 'terra') mat.color.offsetHSL(0, 0, -0.08);
                const mesh = new THREE.Mesh(geometria(p), mat);
                // transformação local em relação ao grupo do objeto
                const Rl = Geometria.mulM([R0[0], R0[3], R0[6], R0[1], R0[4], R0[7], R0[2], R0[5], R0[8]], p.R);
                const tl = Geometria.mulTV(R0, [p.t[0] - t0[0], p.t[1] - t0[1], p.t[2] - t0[2]]);
                mesh.matrixAutoUpdate = false; mesh.matrix.copy(m4(Rl, tl));
                mesh.userData.origem = ob.id;
                g.add(mesh);
                const arestas = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25), new THREE.LineBasicMaterial({ color: ob.id === opc.selecionado ? 0xa8e156 : 0x2a3a3a, transparent: true, opacity: ob.id === opc.selecionado ? 1 : 0.35 }));
                arestas.matrixAutoUpdate = false; arestas.matrix.copy(mesh.matrix);
                g.add(arestas);
                if (p.papel === 'transdutor') g.add(cone(p, Rl, tl, opc.lambda));
                if (p.papel === 'bobina') g.add(setaCorrente(p, Rl, tl));
            }
            grupoObjetos.add(g); grupos[ob.id] = g;
        }
        selecionado = opc.selecionado || null;
        if (selecionado && grupos[selecionado] && opc.alcas !== false) { alcas.attach(grupos[selecionado]); alcas.setMode(modo); }
        ajustarGrade();
        atualizarCorte(opc.corte);
        desenhar();
    }

    function cone(p, Rl, tl, lambda) {
        // feixe aproximado: abertura −3 dB informada ou estimada por 0,886·λ/D (meio onde está o transdutor)
        const ang = (p.f && p.f.angulo) > 0 ? p.f.angulo : (lambda ? Math.min(170, 0.886 * lambda / p.d.abertura * 180 / Math.PI) : 30);
        const L = Math.max(30, p.d.abertura * 2.5), r = L * Math.tan(ang * Math.PI / 360) + p.d.abertura / 2;
        const g = new THREE.CylinderGeometry(p.d.abertura / 2, r, L, 40, 1, true);
        g.rotateX(-Math.PI / 2); g.translate(0, 0, L / 2 + p.d.esp / 2);
        const incl = ((p.f && p.f.inclinacao) || 0) * Math.PI / 180;
        if (incl) g.rotateY(incl);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xf47230, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
        m.matrixAutoUpdate = false; m.matrix.copy(m4(Rl, tl));
        return m;
    }
    function setaCorrente(p, Rl, tl) {
        const seta = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(p.d.re + 2, 0, 0), Math.max(6, p.d.re * 0.6), (p.f.corrente || 0) >= 0 ? 0xd94b2b : 0x2b6bd9, 3, 2);
        const g = new THREE.Group(); g.add(seta); g.matrixAutoUpdate = false; g.matrix.copy(m4(Rl, tl)); return g;
    }

    function ajustarGrade() {
        const b = new THREE.Box3().setFromObject(grupoObjetos);
        caixaCena = b.isEmpty() ? null : b;
        const ext = caixaCena ? Math.max(...caixaCena.getSize(new THREE.Vector3()).toArray(), 10) : 100;
        const passo = Math.pow(10, Math.floor(Math.log10(ext / 4))), tam = Math.ceil(ext * 1.6 / passo) * passo;
        if (grade) { cena.remove(grade); grade.geometry.dispose(); }
        grade = new THREE.GridHelper(tam, Math.round(tam / passo), 0xb9c9c5, 0xe1e9e7);
        grade.rotation.x = Math.PI / 2; grade.position.z = caixaCena ? caixaCena.min.z - 0.01 * ext : 0;
        cena.add(grade);
        if (eixos) cena.remove(eixos);
        eixos = new THREE.AxesHelper(ext * 0.25); cena.add(eixos);
    }

    function atualizarCorte(c) {
        if (planoCorte) { cena.remove(planoCorte); planoCorte.geometry.dispose(); planoCorte = null; }
        if (!c || !caixaCena) return;
        const s = caixaCena.getSize(new THREE.Vector3()), ce = caixaCena.getCenter(new THREE.Vector3()), ext = Math.max(s.x, s.y, s.z) * 1.3;
        let geo;
        if (c.dim === 'axi') { geo = new THREE.PlaneGeometry(ext / 2, ext); geo.rotateX(Math.PI / 2); geo.translate(ext / 4, 0, ce.z); }
        else {
            geo = new THREE.PlaneGeometry(ext, ext);
            if (c.plano === 'xz') { geo.rotateX(Math.PI / 2); geo.translate(ce.x, c.corte, ce.z); }
            else if (c.plano === 'yz') { geo.rotateY(Math.PI / 2); geo.translate(c.corte, ce.y, ce.z); }
            else geo.translate(ce.x, ce.y, c.corte);
        }
        planoCorte = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x409580, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
        cena.add(planoCorte);
    }

    /** Mostra um canvas (mapa) como plano na cena. q = { canvas, normal: 0|1|2, pos (mm), u:[min,max], v:[min,max], eixos:[a,b] } ou null. */
    function mostrarMapa(q) {
        if (!ok) return;
        if (planoMapa) { cena.remove(planoMapa); planoMapa.geometry.dispose(); planoMapa.material.map && planoMapa.material.map.dispose(); planoMapa.material.dispose(); planoMapa = null; }
        if (q) {
            const tex = new THREE.CanvasTexture(q.canvas);
            const w = q.u[1] - q.u[0], h = q.v[1] - q.v[0];
            const geo = new THREE.PlaneGeometry(w, h);
            const pos = geo.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                const a = pos.getX(i) + (q.u[0] + q.u[1]) / 2, b = pos.getY(i) + (q.v[0] + q.v[1]) / 2, p = [0, 0, 0];
                p[q.eixos[0]] = a; p[q.eixos[1]] = b; p[q.normal] = q.pos;
                pos.setXYZ(i, p[0], p[1], p[2]);
            }
            geo.computeVertexNormals();
            planoMapa = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
            cena.add(planoMapa);
        }
        desenhar();
    }

    function vista(tipo) {
        if (!ok) return;
        const b = caixaCena || new THREE.Box3(new THREE.Vector3(-50, -50, -50), new THREE.Vector3(50, 50, 50));
        const c = b.getCenter(new THREE.Vector3()), r = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 5), d = r / Math.sin(camera.fov * Math.PI / 360) * 1.05;
        const dir = { iso: [0.55, -0.75, 0.45], frente: [0, -1, 0.0001], topo: [0.0001, -0.0001, 1], lado: [1, 0, 0.0001] }[tipo] || [0.55, -0.75, 0.45];
        const v = new THREE.Vector3(...dir).normalize();
        camera.position.copy(c.clone().add(v.multiplyScalar(d)));
        camera.near = d / 1000; camera.far = d * 100; camera.updateProjectionMatrix();
        orbita.target.copy(c); orbita.update(); desenhar();
    }
    function modoAlcas(m) { modo = m; if (alcas) { alcas.setMode(m); desenhar(); } }
    function imagem(tipo) { if (!ok) return null; desenhar(); return renderer.domElement.toDataURL(tipo || 'image/png', 0.85); }
    return { disponivel, iniciar, atualizar, vista, modoAlcas, mostrarMapa, imagem, redimensionar, desenhar };
}
const Vista3D = criarVista3D();
