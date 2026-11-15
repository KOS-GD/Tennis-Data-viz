// Onglet « Service et retour » : histogramme 2D (points gagnés au service × au retour) pour les vainqueurs
// et pour les perdants, lié à un diagramme en barres par surface (brushing & linking, séance 3 et TD 3).
// Fait en Vega-Lite, comme au TD 3. Données : data/atp_matches.csv

const srCtx = {
  BIN: 2,                 // largeur des cases, en points de %
  X: [36, 94],            // points gagnés au service (%) ; les rares valeurs hors cadre vont dans la case du bord
  Y: [6, 70],             // points gagnés au retour (%)
  MIN_SVPT: 20,           // un joueur avec moins de 20 points de service : match écarté
  SIZE: 330,              // côté de chaque histogramme, en pixels
  SURFACES: ["Hard", "Clay", "Grass"],   // moquette laissée de côté, comme dans les autres onglets
  NAMES: { Hard: "Dur", Clay: "Terre battue", Grass: "Gazon" },
  // mêmes couleurs de surface que l'onglet Services : la couleur suit la surface partout sur le site
  COLORS: { Hard: "#5d7594", Clay: "#b5785c", Grass: "#6f8f63" },
};

function initServiceRetour() {
  d3.csv("data/atp_matches.csv").then(function (matches) {
    const cells = srPrepare(matches);
    vegaEmbed("#sr-chart", srSpec(cells), {
      actions: false,
      renderer: "svg",
      formatLocale: { decimal: ",", thousands: " ", grouping: [3], currency: ["", " €"] },
    }).catch(console.log);
  });
}

// Une ligne par case de l'histogramme : surface × résultat × case (service, retour) -> nombre de joueurs-matchs.
// Le regroupement est fait ici plutôt que dans Vega-Lite : 7 000 cases au lieu de 190 000 lignes,
// la sélection reste fluide.
function srPrepare(matches) {
  const ctx = srCtx;
  const binOf = (v, lim) => Math.max(lim[0], Math.min(lim[1] - ctx.BIN, Math.floor(v / ctx.BIN) * ctx.BIN));
  const counts = new Map();
  function add(surface, result, serve, ret) {
    const sx = binOf(serve, ctx.X), ry = binOf(ret, ctx.Y);
    const key = [surface, result, sx, ry].join("|");
    if (!counts.has(key)) counts.set(key, { surface: surface, result: result, sx: sx, ry: ry, n: 0 });
    counts.get(key).n += 1;
  }
  matches.forEach(function (m) {
    if (!ctx.SURFACES.includes(m.surface)) return;
    const wsv = +m.w_svpt, lsv = +m.l_svpt;
    if (!(wsv >= ctx.MIN_SVPT && lsv >= ctx.MIN_SVPT)) return;
    const wServe = 100 * (+m.w_1st_won + +m.w_2nd_won) / wsv;   // % de points gagnés au service
    const lServe = 100 * (+m.l_1st_won + +m.l_2nd_won) / lsv;
    // au retour, on gagne les points de service que l'adversaire perd
    add(m.surface, "Vainqueurs", wServe, 100 - lServe);
    add(m.surface, "Perdants", lServe, 100 - wServe);
  });
  return Array.from(counts.values()).map(d => Object.assign(d, { sx2: d.sx + ctx.BIN, ry2: d.ry + ctx.BIN }));
}

// Un histogramme 2D (TD 3 : rect + comptes), avec la diagonale « service + retour = 100 % »
function srHeatmap(result, viewName, showYAxis) {
  const ctx = srCtx;
  const diag = [{ x: ctx.X[0], y: 100 - ctx.X[0] }, { x: ctx.X[1], y: 100 - ctx.X[1] }];
  return {
    width: ctx.SIZE,
    height: ctx.SIZE,
    title: { text: result, anchor: "start", fontSize: 13 },
    layer: [
      {
        name: viewName,
        data: { name: "cells" },
        transform: [
          { filter: `datum.result === '${result}'` },
          { filter: { param: "surf" } },          // clic sur une barre : une seule surface
        ],
        mark: { type: "rect" },
        encoding: {
          x: {
            field: "sx", type: "quantitative", bin: { binned: true, step: ctx.BIN },
            scale: { domain: ctx.X, nice: false },
            axis: { title: "Points gagnés au service", labelExpr: "datum.value + ' %'", values: [40, 50, 60, 70, 80, 90] },
          },
          x2: { field: "sx2" },
          y: {
            field: "ry", type: "quantitative", bin: { binned: true, step: ctx.BIN },
            scale: { domain: ctx.Y, nice: false },
            axis: showYAxis
              ? { title: "Points gagnés au retour", labelExpr: "datum.value + ' %'", values: [10, 20, 30, 40, 50, 60, 70] }
              : { title: null, labels: false, values: [10, 20, 30, 40, 50, 60, 70] },
          },
          y2: { field: "ry2" },
          // comptes très inégaux d'une case à l'autre : échelle log, luminance monotone (séance 2, TD 6)
          color: {
            aggregate: "sum", field: "n", type: "quantitative",
            scale: { type: "log", scheme: "blues", domain: [1, 2000] },
            legend: showYAxis ? null : { title: "Joueurs-matchs", orient: "right", gradientLength: 160 },
          },
          tooltip: [
            { field: "sx", type: "quantitative", title: "Service de (%)" },
            { field: "ry", type: "quantitative", title: "Retour de (%)" },
            { aggregate: "sum", field: "n", type: "quantitative", title: "Joueurs-matchs", format: "," },
          ],
        },
      },
      {
        data: { values: diag },
        mark: { type: "line", color: "#222", strokeDash: [5, 4], strokeWidth: 1.2 },
        encoding: { x: { field: "x", type: "quantitative" }, y: { field: "y", type: "quantitative" } },
      },
      // libellé de la diagonale, deux fois : un contour blanc dessous pour rester lisible sur les cases foncées
      srDiagLabel({ stroke: "#fff", strokeWidth: 3, strokeOpacity: 0.85 }),
      srDiagLabel({ color: "#222" }),
    ],
  };
}

function srDiagLabel(style) {
  const ctx = srCtx;
  return {
    data: { values: [{ x: ctx.X[0] + 1.5, y: 100 - ctx.X[0] - 0.5 }] },
    mark: Object.assign({ type: "text", align: "left", baseline: "bottom", angle: 42, fontSize: 11,
      text: "au-dessus : mieux servi que l'adversaire" }, style),
    encoding: { x: { field: "x", type: "quantitative" }, y: { field: "y", type: "quantitative" } },
  };
}

// Part des matchs gagnés dans la zone choisie, surface par surface, avec l'intervalle de Wilson à 95 %
function srBars() {
  const ctx = srCtx;
  const z = 1.96;
  const x = {
    field: "surface", type: "nominal", sort: ctx.SURFACES, title: null,
    axis: { labelExpr: `{Hard: 'Dur', Clay: 'Terre battue', Grass: 'Gazon'}[datum.value]`, labelAngle: 0 },
  };
  return {
    width: 210,
    height: ctx.SIZE,
    title: { text: "Matchs gagnés dans la zone", anchor: "start", fontSize: 13, offset: 14 },
    data: { name: "cells" },
    transform: [
      { filter: { param: "brush" } },
      { calculate: "datum.result === 'Vainqueurs' ? datum.n : 0", as: "w" },
      { aggregate: [{ op: "sum", field: "n", as: "n" }, { op: "sum", field: "w", as: "k" }], groupby: ["surface"] },
      { calculate: "datum.k / datum.n", as: "p" },
      { calculate: "{Hard: 'Dur', Clay: 'Terre battue', Grass: 'Gazon'}[datum.surface]", as: "label" },
      // intervalle de Wilson : reste juste pour de petits effectifs et près de 0 ou 100 %
      { calculate: `(datum.p + ${z * z}/(2*datum.n) - ${z}*sqrt(datum.p*(1-datum.p)/datum.n + ${z * z}/(4*datum.n*datum.n))) / (1 + ${z * z}/datum.n)`, as: "lo" },
      { calculate: `(datum.p + ${z * z}/(2*datum.n) + ${z}*sqrt(datum.p*(1-datum.p)/datum.n + ${z * z}/(4*datum.n*datum.n))) / (1 + ${z * z}/datum.n)`, as: "hi" },
    ],
    encoding: { x: x },
    layer: [
      {
        params: [{ name: "surf", select: { type: "point", fields: ["surface"] } }],
        mark: { type: "bar", width: { band: 0.62 }, cursor: "pointer" },
        encoding: {
          y: {
            field: "p", type: "quantitative", scale: { domain: [0, 1] },   // barres : l'axe part de 0 (séance 4)
            axis: { title: "Part des matchs gagnés", format: ".0%", labelExpr: "format(datum.value * 100, 'd') + ' %'", tickCount: 5 },
          },
          color: {
            condition: {
              param: "surf", field: "surface", type: "nominal", legend: null,
              scale: { domain: ctx.SURFACES, range: ctx.SURFACES.map(s => ctx.COLORS[s]) },
            },
            value: "#d6d6d6",
          },
          tooltip: [
            { field: "label", type: "nominal", title: "Surface" },
            { field: "p", type: "quantitative", title: "Matchs gagnés", format: ".1%" },
            { field: "lo", type: "quantitative", title: "IC 95 % de", format: ".1%" },
            { field: "hi", type: "quantitative", title: "IC 95 % à", format: ".1%" },
            { field: "n", type: "quantitative", title: "Joueurs-matchs", format: "," },
          ],
        },
      },
      {
        mark: { type: "errorbar", ticks: { width: 8 }, color: "#222" },
        encoding: { y: { field: "lo", type: "quantitative", title: "Part des matchs gagnés" }, y2: { field: "hi" } },
      },
      {
        // effectif écrit au pied de chaque barre (séance 4 : toujours donner n)
        mark: { type: "text", baseline: "bottom", dy: -5, fontSize: 10.5 },
        encoding: {
          y: { datum: 0 },
          text: { field: "n", type: "quantitative", format: "," },
          color: { condition: { param: "surf", value: "#ffffff" }, value: "#222222" },
        },
      },
      {
        mark: { type: "rule", color: "#6e6e6e", strokeDash: [2, 3] },
        encoding: { y: { datum: 0.5 } },
      },
    ],
  };
}

function srSpec(cells) {
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v6.json",
    datasets: { cells: cells },
    // la même sélection rectangulaire dans les deux histogrammes : en tracer une efface l'autre
    params: [{ name: "brush", select: { type: "interval", encodings: ["x", "y"] }, views: ["srWin", "srLose"] }],
    hconcat: [srHeatmap("Vainqueurs", "srWin", true), srHeatmap("Perdants", "srLose", false), srBars()],
    spacing: 28,
    resolve: { scale: { color: "independent" } },
    config: {
      font: "Helvetica Neue, Helvetica, Arial, sans-serif",
      view: { stroke: "#d6d6d6" },
      axis: {
        labelColor: "#6e6e6e", titleColor: "#6e6e6e", titleFontWeight: "normal", titleFontSize: 12,
        domainColor: "#d6d6d6", tickColor: "#d6d6d6", gridColor: "#ececec",
      },
      legend: { labelColor: "#6e6e6e", titleColor: "#6e6e6e", titleFontWeight: "normal" },
      title: { color: "#222222" },
    },
  };
}
