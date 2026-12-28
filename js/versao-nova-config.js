/* © 2026 Marlon Soares Sigales (ver LICENSE). O que a versão atualizada recolhe neste aplicativo. */
(() => {
  "use strict";
  VersaoNova.iniciar({
    id: "campos", padrao: true, chave: ".link-central", chaveAntes: true, raiz: "#conteudo .pagina.ativa", observar: "#conteudo", profundo: true, depoisDe: ".page-titulo", tela: () => (location.hash.replace(/^#\/?/, "").split(/[/?]/)[0] || "inicio"),
    menu: { nav: "#etapas", links: ".sidebar-link", grupo: ".sidebar-grupo", rotulo: "Mais telas", opcionais: [/#meio/, /#variacoes/] },
    telas: {
      inicio: { frase: "<b>O que você quer simular?</b> Escolha o tipo ou comece por um exemplo.", blocos: [/^Passo a passo/] },
      estudo: { frase: "<b>Qual fonte alimenta o campo?</b>" }, desenho: { frase: "<b>Desenhe as peças.</b> Clique numa para mudar as medidas." }, materiais: { frase: "<b>De que é feita cada peça?</b>", blocos: [/^Na frequência/] },
      simular: { frase: "<b>Clique em Simular e veja o resultado.</b>" }, variacoes: { frase: "<b>O que acontece se um parâmetro mudar?</b>", blocos: [/^Família de curvas/] }
    }
  });
})();
