/* © 2026 Marlon Soares Sigales (ver LICENSE).
   VERSÃO ATUALIZADA — o mesmo aplicativo com menos decisões na tela. Liga e desliga na caixa "Atualizar versão"; nada é apagado:
   o que fica recolhido continua valendo como está e aparece em "Mostrar tudo desta tela" ou em "Mais telas".
   Módulo comum a todos os aplicativos; cada um diz o que recolher em versao-nova-config.js. */
window.VersaoNova = (() => {
  "use strict";
  const H = document.documentElement, abertas = new Set();
  let C = null, menuTodo = false, marcado = 0;
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const ler = () => { try { const v = localStorage.getItem("versao_nova:" + C.id); return v === null ? !!C.padrao : v === "1"; } catch (e) { return !!C.padrao; } };
  const ligada = () => H.classList.contains("vn");
  const COR = "var(--vn-cor,var(--accent,#0f5a5a))";
  const css = `
.vn-chave{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;font-weight:600;line-height:1.2;user-select:none}
.vn-chave input{width:17px;height:17px;margin:0;flex:none;accent-color:#3f9a80;cursor:pointer}
.actions .vn-chave{padding:5px 11px;border:1.5px solid ${COR};border-radius:20px;color:${COR}}
aside .vn-chave,.lateral .vn-chave{padding:11px 18px;color:#e6f2ef;border-top:1px solid rgba(255,255,255,.18)}
.vn-guia,.vn-mais{display:none}
@media screen{
html.vn [data-vn="fora"]{display:none!important}
html.vn .vn-guia{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;justify-content:space-between;margin:0 0 14px;padding:11px 14px;border-left:4px solid ${COR};background:var(--vn-fundo,var(--accent-soft,#e2f1ec));color:var(--vn-tinta,#17322c);font-size:15px;line-height:1.4}
.vn-guia .vn-aviso{flex:1 1 100%;color:#7a2d00;font-weight:600}
.vn-guia button{font:inherit!important;font-size:13px!important;cursor:pointer;background:none!important;border:0!important;box-shadow:none!important;padding:6px 2px!important;color:inherit!important;width:auto;text-decoration:underline;text-underline-offset:3px}
html.vn .vn-mais{all:unset;display:block;box-sizing:border-box;width:100%;cursor:pointer;padding:10px 18px!important;font-size:13px!important;font-weight:400!important;background:none!important;border:0!important;box-shadow:none!important;text-decoration:underline;text-underline-offset:3px;color:inherit}
html.vn .vn-mais[hidden]{display:none}
aside .vn-mais,.lateral .vn-mais{color:#cfe6e0!important}
html.vn .vn-mais:focus-visible,.vn-guia button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
}
@media (max-width:700px){.vn-guia button,html.vn .vn-mais{min-height:40px;box-sizing:border-box}}`;

  /** O que um título comanda: o cartão dele ou, se o cartão tem outros títulos que ficam, só o trecho até o próximo título. */
  function trecho(h, raiz, res) {
    const T = "h2,h3,summary", card = h.closest(C.cartao || "details,.card,.cartao,.block") || h.parentElement;
    if (card === raiz || !raiz.contains(card)) return h.parentElement === raiz ? ate(h) : [h.parentElement];
    if ($$(T, card).every((x) => x === h || x.closest(C.cartao || "details,.card,.cartao,.block") !== card || res.some((r) => r.test(x.textContent.trim())))) return [card];
    return ate(h);
  }
  function ate(h) { const v = []; for (let e = h; e && (e === h || !/^H[1-3]$/.test(e.tagName)); e = e.nextElementSibling) v.push(e); return v; }
  function recolher(raiz, t) {
    const fora = new Set();
    (t.ocultar || []).concat(t.comum || []).forEach((s) => $$(s, raiz).forEach((e) => fora.add(e)));
    if (t.blocos) $$("h2,h3,summary", raiz).forEach((h) => { if (t.blocos.some((re) => re.test(h.textContent.trim()))) trecho(h, raiz, t.blocos).forEach((e) => fora.add(e)); });
    if (t.colunas) $$("table", raiz).forEach((tb) => {
      const th = $$("thead tr:last-child > th", tb), ix = th.map((x, i) => (t.colunas.some((re) => re.test(x.textContent.trim())) ? i : -1)).filter((i) => i >= 0);
      if (ix.length) $$("tr", tb).forEach((tr) => { if (tr.children.length === th.length) ix.forEach((i) => fora.add(tr.children[i])); });
    });
    $$('[data-vn="fora"]', raiz).forEach((e) => { if (!fora.has(e) && !(C.fixo || []).some((s) => e.matches(s))) e.removeAttribute("data-vn"); });
    fora.forEach((e) => { if (!e.contains(raiz) && !e.classList.contains("vn-guia")) e.setAttribute("data-vn", "fora"); });
    return fora.size ? $$("input,select,textarea", raiz).filter((e) => e.type !== "file" && e.type !== "hidden" && e.closest('[data-vn="fora"]')).length : 0;
  }
  const raizAtual = () => document.querySelector(C.raiz);
  function telaAtual() {
    const raiz = C.raiz && raizAtual(); if (!raiz) return;
    const k = C.tela(), t = C.telas[k] || {}, tudo = abertas.has(k), tem = t.ocultar || t.blocos || t.colunas;
    const n = recolher(raiz, tudo ? {} : { ...t, comum: C.telas[k] ? C.comum : [] });
    let g = raiz.querySelector(".vn-guia"); $$(".vn-guia").forEach((x) => { if (x !== g) x.remove(); });
    const escondeu = !!raiz.querySelector('[data-vn="fora"]');
    const html = (C.aviso ? `<span class="vn-aviso">${C.aviso}</span>` : "") + (t.frase ? `<span>${t.frase}</span>` : "") + (tem && (escondeu || tudo) ? `<button type="button" data-vn-tudo aria-expanded="${tudo}">${tudo ? "Mostrar só o essencial" : `Mostrar tudo desta tela${n ? ` (${n} campo${n > 1 ? "s" : ""} opciona${n > 1 ? "is" : "l"})` : ""}`}</button>` : "");
    if (!html || C.semGuia) { if (g) g.remove(); return; }
    if (!g) { g = document.createElement("div"); g.className = "vn-guia"; const ref = C.depoisDe && raiz.querySelector(C.depoisDe); if (ref) ref.after(g); else raiz.prepend(g); }
    if (g.dataset.h !== html) { g.dataset.h = html; g.innerHTML = html; }
  }
  /** Menu: telas opcionais ficam em "Mais telas"; a atual e as que já estão em uso não somem. */
  function menu() {
    const M = C.menu; if (!M) return;
    const nav = document.querySelector(M.nav); if (!nav) return;
    const L = $$(M.links, nav), chave = (a) => [a.getAttribute("href"), a.dataset.aba, a.dataset.ferramenta, a.getAttribute("onclick")].filter(Boolean).join(" ");
    let n = 0;
    L.forEach((a) => {
      const op = M.opcionais.some((re) => re.test(chave(a))) && !a.matches('.ativo,.ativa,.etapa-proxima,[aria-current="page"]') && !(M.emUso && M.emUso(chave(a)));
      if (op) n++;
      if (op && !menuTodo) a.setAttribute("data-vn", "fora"); else a.removeAttribute("data-vn");
    });
    if (M.grupo) $$(M.grupo, nav).forEach((g) => {
      let vis = false; for (let e = g.nextElementSibling; e && !e.matches(M.grupo); e = e.nextElementSibling) if (e.matches(M.links) && e.dataset.vn !== "fora") vis = true;
      if (vis) g.removeAttribute("data-vn"); else g.setAttribute("data-vn", "fora");
    });
    let m = nav.parentElement.querySelector(".vn-mais"); if (!m) { m = document.createElement("button"); m.type = "button"; m.className = "vn-mais"; nav.after(m); }
    m.hidden = !n; const tx = menuTodo ? "Mostrar só o essencial" : `${M.rotulo || "Mais telas"} (${n})`; if (m.textContent !== tx) m.textContent = tx;
  }
  /** Etapas numeradas com Próxima e Voltar (Projeto Elétrico): o caminho curto pula as opcionais. */
  function caminho() {
    const E = C.etapas; if (!E) return;
    const atual = E.atual(), bts = $$(E.botoes); if (!bts.length) return;
    const lista = document.querySelector(E.lista);
    bts.forEach((b, i) => { const li = b.closest("li") || b, k = E.essenciais.indexOf(i); if (k >= 0 || i === atual || menuTodo) li.removeAttribute("data-vn"); else li.setAttribute("data-vn", "fora");
      const x = E.numero && b.querySelector(E.numero), v = menuTodo ? String(i + 1).padStart(2, "0") : k < 0 ? "•" : String(k + 1); if (x && x.textContent !== v) x.textContent = v; });
    let m = lista.parentElement.querySelector(".vn-mais"); if (!m) { m = document.createElement("button"); m.type = "button"; m.className = "vn-mais"; lista.after(m); }
    const pend = bts.filter((b, i) => !E.essenciais.includes(i) && E.pendente(i)).length;
    const h = menuTodo ? "Mostrar só as etapas principais" : `Conferir ou ajustar mais ${bts.length - E.essenciais.length} etapas${pend ? ` · ${pend} a conferir` : ""}`; if (m.textContent !== h) m.textContent = h;
    const nav = document.querySelector(E.nav); if (!nav) return;
    const prox = E.essenciais.find((i) => i > atual), ant = [...E.essenciais].reverse().find((i) => i < atual);
    $$("[data-go]", nav).forEach((b) => {
      const o = +b.dataset.go, d = o > atual ? prox : o < atual ? ant : undefined; if (d === undefined || o === d) return;
      b.dataset.go = d; b.textContent = o > atual ? E.nome(d) + " →" : "← " + E.nome(d);
    });
  }
  function aplicar() {
    if (!ligada()) { $$("[data-vn]").forEach((e) => e.removeAttribute("data-vn")); return; }
    (C.fixo || []).forEach((s) => $$(s).forEach((e) => e.setAttribute("data-vn", "fora")));
    (C.lados || []).forEach((l) => { const r = document.querySelector(l.raiz); if (r) recolher(r, l); });
    telaAtual(); menu(); caminho();
  }
  const logo = () => { if (!marcado && ligada()) marcado = requestAnimationFrame(() => { marcado = 0; aplicar(); }); };
  function trocar(on, caixa) {
    if (on && C.antes && !window.confirm(C.antes)) { caixa.checked = false; return; }
    H.classList.toggle("vn", on); abertas.clear(); menuTodo = false;
    try { localStorage.setItem("versao_nova:" + C.id, on ? "1" : "0"); } catch (e) { /* sem armazenamento: vale só agora */ }
    aplicar(); if (C.redesenhar) C.redesenhar(); aplicar();
  }
  /** Um link do próprio aplicativo pode levar a um campo recolhido: a tela se abre sozinha. */
  function revelar(e) {
    const f = ligada() && e.closest && e.closest('[data-vn="fora"]'); if (!f) return;
    const r = C.raiz && raizAtual(); if (r && r.contains(f)) { abertas.add(C.tela()); aplicar(); }
  }
  function iniciar(cfg) {
    if (/[?&]gp=1/.test(location.search) || !document.querySelector(cfg.chave)) return; // dentro da Gestão, quem manda é a caixa dela
    C = cfg;
    const st = document.createElement("style"); st.textContent = css + (C.css || ""); document.head.appendChild(st);
    const l = document.createElement("label"); l.className = "vn-chave"; l.title = "Mostra primeiro só o que precisa ser decidido. Desmarque para ver a versão completa; nada se perde.";
    l.innerHTML = '<input type="checkbox"><span>Atualizar versão</span>'; const cx = l.firstChild; cx.checked = ler();
    cx.addEventListener("change", () => trocar(cx.checked, cx));
    const onde = document.querySelector(C.chave); if (C.chaveAntes) onde.before(l); else onde.append(l);
    H.classList.toggle("vn", cx.checked);
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-vn-tudo]")) { const k = C.tela(); if (abertas.has(k)) abertas.delete(k); else abertas.add(k); aplicar(); return; }
      if (e.target.closest(".vn-mais")) { e.stopPropagation(); menuTodo = !menuTodo; aplicar(); return; }
      logo();
    });
    ["hashchange", "change"].forEach((t) => window.addEventListener(t, logo));
    for (const m of ["scrollIntoView", "focus"]) { const P = m === "focus" ? HTMLElement.prototype : Element.prototype, o = P[m]; P[m] = function () { revelar(this); return o.apply(this, arguments); }; }
    // o aplicativo redesenha a tela sozinho: reaplica antes de aparecer (sem piscar)
    const mo = new MutationObserver(() => { if (ligada()) aplicar(); }), rasos = [C.observar || C.raiz, C.menu && C.menu.nav, C.etapas && C.etapas.lista].concat((C.lados || []).map((x) => x.raiz));
    rasos.filter(Boolean).forEach((s) => { const r = document.querySelector(s); if (r) mo.observe(r, { childList: true }); });
// telas montadas aos poucos, ou trocadas só por classe, também contam (sem as de dados ao vivo)
    if (C.raiz && !C.semGuia) { const r = document.querySelector(C.observar || "main") || document.querySelector(C.raiz); if (r) new MutationObserver(logo).observe(r, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] }); }
    aplicar();
  }
  return { iniciar, ligada, aplicar };
})();
