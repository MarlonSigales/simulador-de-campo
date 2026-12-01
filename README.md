# Simulador de Campos — elétrico, magnético e ondas (micro-ondas e som)

Simulador por elementos finitos que roda no navegador, no mesmo padrão dos outros apps de Marlon Sigales.
Desenvolvedores: Marlon Soares Sigales e Ádamo de Sousa Araújo (Engenharia Agrícola, CEng/UFPel · Inova Agro UFPel EMBRAPII). Desenhe em 3D, escolha os materiais (inclusive solo com
umidade, pH e NPK e massas de grãos com umidade), simule e veja como cada parâmetro muda o sistema.

**Usar:** https://marlonsigales.github.io/simulador-de-campo/ (GitHub Pages) ou abra `index.html` direto do disco.
HTML, CSS e JavaScript puros, sem servidor e sem CDN (three.js copiado em `vendor/`).

## Três estudos, mesma fonte e mesmo desenho

| Estudo | Você desenha | O simulador calcula |
|---|---|---|
| ⚡ **Campo elétrico** (eletrostático, DC ou AC quase-estático) | eletrodos e o meio entre eles | capacitância, condutância, \|Z\|, fase, tan δ, corrente, energia, perdas, campo, força |
| 🧲 **Campo magnético e movimento** | bobinas, núcleos, êmbolos, ímãs, motores | B, H, indutância, energia, força e torque, fluxo por fase, movimento do êmbolo com mola |
| 📡 **Ondas: micro-ondas e som** | o meio e o transdutor (abertura, ângulo de feixe, inclinação) | propagação animada, feixe medido, eco que volta, espectros, ganho por frequência, harmônicas, absorção por material |

Dimensões: **3D**, **2D plano** (corte XY, XZ ou YZ, extrudado) ou **2D axissimétrico** (eixo z; o mais preciso para
capacitores cilíndricos e solenoides).

## Fluxo (etapas no menu lateral)

1. **Início** — exemplos prontos ou começar do zero.
2. **Estudo e fonte** — estudo, dimensão, frequência, amplitude e a forma da onda de entrada (pulso, rajada, quadrada com
   harmônicas, chirp, contínua).
3. **Desenho 3D** — peças (caixa, cilindro, tubo, esfera, setor, toro, bobina, transdutor, receptor) e conjuntos prontos:
   capacitor cilíndrico, capacitor de placas, sensor interdigitado, solenoide com êmbolo, indutor com núcleo, motor de ímãs,
   perfil de solo em camadas e tubo/silo com grãos. Cada peça tem papel (meio, eletrodo, terra, bobina, condutor, ímã, corpo
   móvel, transdutor, receptor) e material. Mover/girar com alças, desfazer/refazer, duplicar, separar conjunto em peças.
4. **Materiais** — biblioteca com modelos dependentes da frequência; edite os parâmetros, duplique, crie por tabela medida;
   gráficos de ε', ε'' e σ contra frequência e umidade; reflexão entre os materiais do projeto.
5. **Meio e malha** — meio externo, sistema aberto ou fechado (caixa aterrada / parede refletora), margem ou domínio fixo,
   qualidade da malha.
6. **Simular e ver campos** — ajuste ao vivo com controles deslizantes (qualquer parâmetro de fonte, material ou peça) e
   "atualizar sozinho" quando o projeto muda; vista 3D do resultado (girar a vista, mover e girar peças, corte do campo dentro
   do desenho); números do sistema; equação aproximada do meio e do sistema (permissividade complexa por material,
   permissividade efetiva do sensor ε*ef(ω) com C(ω) e G(ω) em forma fechada, circuito magnético equivalente e F ≈ ½I²dL/dx,
   propagação γ = α + jβ e eco previsto por ondas planas); mapa no corte (escala plasma) com setas, linhas de campo, contorno das
   peças, zoom, sonda em linha, CSV e PNG; o corte pode ser mostrado dentro do desenho 3D. Ondas: animação, pico em cada
   ponto, sinais, espectros, padrão do feixe e tabela de harmônicas.
7. **Variações e gráficos** — varre um parâmetro (fonte, material ou peça) com família de curvas por outro; gráficos,
   tabela e CSV; torque médio e ondulação; movimento do êmbolo (força eletromagnética + mola).
8. **Relatório** — dados, método, resultados da simulação (números, tabela por região, mapa, vista 3D e gráficos das ondas), variações, limitações e referências; imprimir/PDF ou baixar HTML.

Projeto guardado no navegador; **Exportar/Continuar** em `.json`.

## Métodos

- **Elétrico:** ∇·(κ∇φ) = 0 com κ = σ + jωε (AC), κ = ε (eletrostático) ou κ = σ (DC); elementos Q1 em malha retilínea
  refinada nas faces das peças; COCG (complexo) / gradiente conjugado; corrente de cada eletrodo pelo resíduo.
- **Magnético:** 3D por potencial escalar reduzido (Biot–Savart das bobinas + correção do ferro e dos ímãs); 2D por Az e
  axissimétrico por Aφ; indutância por energia (no 3D, energia no ar exata pelas mútuas entre espiras); força e torque pelo
  tensor de Maxwell numa camada em volta do corpo (Coulomb).
- **Ondas:** elementos de aresta de ordem mínima no tempo com massa concentrada (esquema de Yee), meios dispersivos
  (Debye + condução ajustados ao material), camada absorvente, transdutor como fronteira de campo total/espalhado
  (emite para a frente e separa o eco), recepção com o mesmo atraso da emissão; acústica como fluido.
- **Materiais:** solo por Dobson et al. (1985) com água de Debye, condutividade da água dos poros por CE + N+P+K + pH e do
  solo por Rhoades; grãos por mistura LLL de matéria seca, água ligada e água livre; parâmetros de ajuste para calibrar.

Limitações: materiais lineares (sem saturação nem histerese), sem correntes induzidas no magnético, ondas lineares (o meio não
gera harmônicas novas), acústica sem cisalhamento.

## Testes

`node tests/testes.js` — 21 testes contra a teoria (capacitor coaxial em 3 modos, AC com perdas, solenoide, Wheeler, fio reto,
trabalho virtual, motor, direção do transdutor, eco, velocidade no dielétrico, acústica, exemplos).

## Arquivos

```
index.html            página
css/style.css         identidade visual comum (QFD, Gestão de Projetos, Comparador...)
css/campo.css         telas do simulador
js/materiais.js       biblioteca e modelos de material
js/geometria.js       primitivas, conjuntos, transformações, SDF
js/malha.js           malha e montagem de cada problema
js/nucleo.js          solvers, pós-processamento, força/torque, ondas no tempo
js/trabalhador.js     Web Worker criado a partir dos módulos (funciona do disco)
js/graficos.js        plasma, mapas, gráficos SVG, polar, FFT
js/vista3d.js         desenho 3D (three.js)
js/exemplos.js        exemplos prontos
js/app.js             fluxo de etapas, varreduras, relatório
vendor/three/         three.js r147 (MIT)
tests/testes.js       testes
todoQA.txt            diretrizes, o que foi feito e QA
```

© 2026 Marlon Sigales. Todos os direitos reservados (ver LICENSE).
