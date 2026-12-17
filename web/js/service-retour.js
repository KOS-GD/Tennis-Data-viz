// Onglet « Service et retour » : histogramme 2D (points gagnés au service × au retour), lié à un
// diagramme en barres par surface placé dessous (brushing & linking, séance 3 et TD 3). Fait en D3.
// On montre les vainqueurs ; un clic passe aux perdants. Dans un match, le perdant (s', r') est le
// symétrique du vainqueur (s, r) par rapport à la diagonale : s' = 100 - r et r' = 100 - s.
// La transition le montre : chaque case glisse tout droit vers sa case symétrique, en traversant
// la diagonale ; arrivée, elle est déjà à sa place dans la matrice des perdants (même couleur).
// Données : data/atp_matches.csv

const srCtx = {
  BIN: 2,                 // largeur des cases, en points de %
  X: [30, 94],            // points gagnés au service (%) ; les rares valeurs hors cadre vont dans la case du bord
  Y: [6, 70],             // points gagnés au retour (%) ; cadre symétrique : X = 100 - Y
  MIN_SVPT: 20,           // un joueur avec moins de 20 points de service : match écarté
  SIZE: 330,              // côté de l'histogramme, en pixels
  BAR_H: 32,              // épaisseur d'une barre
  BAR_STEP: 55,           // une ligne par surface : les trois barres en haut, sur la moitié de la hauteur de l'histogramme
  BARS_X: 190,            // décalage des barres, à droite de l'histogramme et de sa légende
  BARS_W: 110,            // longueur maximale d'une barre (100 %)
  MARGIN: { left: 80, top: 34, bottom: 46 },
  DURATION: 600,
  SURFACES: ["Hard", "Clay", "Grass"],   // moquette laissée de côté, comme dans les autres onglets
  NAMES: { Hard: "Dur", Clay: "Terre battue", Grass: "Gazon" },
  // mêmes couleurs de surface que l'onglet Services : la couleur suit la surface partout sur le site
  COLORS: { Hard: "#5d7594", Clay: "#b5785c", Grass: "#6f8f63" },
  RESULTS: ["Vainqueurs", "Perdants"],
  result: "Vainqueurs",   // matrice affichée
  surface: null,          // surface choisie en cliquant sur une barre (null : toutes)
  zone: null,             // zone choisie à la souris, en % : [[s0, r0], [s1, r1]] (null : tout)
  busy: false,            // vrai pendant l'animation
};

// comptes très inégaux d'une case à l'autre : échelle log, luminance monotone (séance 2, TD 6)
srCtx.color = d3.scaleSequentialLog(d3.interpolateBlues).domain([1, 2000]).clamp(true);
srCtx.x = d3.scaleLinear().domain(srCtx.X).range([0, srCtx.SIZE]);
srCtx.y = d3.scaleLinear().domain(srCtx.Y).range([srCtx.SIZE, 0]);
srCtx.fr = d3.formatLocale({ decimal: ",", thousands: " ", grouping: [3], currency: ["", " €"] });

function initServiceRetour() {
  d3.csv("data/atp_matches.csv").then(function (matches) {
    srCtx.cells = srPrepare(matches);
    srDrawControls();
    srDrawFrame();
    srDrawCells(srCtx.result, 1);
    srDrawBars();
    srUpdateBars(0);
  });
}

// Une case par couple (service, retour), avec le nombre de joueurs-matchs par résultat et par surface.
function srPrepare(matches) {
  const ctx = srCtx;
  const binOf = (v, lim) => Math.max(lim[0], Math.min(lim[1] - ctx.BIN, Math.floor(v / ctx.BIN) * ctx.BIN));
  const cells = new Map();
  function add(surface, result, sx, ry) {
    const key = sx + "|" + ry;
    if (!cells.has(key)) {
      const c = { key: key, sx: sx, ry: ry };
      ctx.RESULTS.forEach(r => { c[r] = { Hard: 0, Clay: 0, Grass: 0 }; });
      cells.set(key, c);
    }
    cells.get(key)[result][surface] += 1;
  }
  matches.forEach(function (m) {
    if (!ctx.SURFACES.includes(m.surface)) return;
    const wsv = +m.w_svpt, lsv = +m.l_svpt;
    if (!(wsv >= ctx.MIN_SVPT && lsv >= ctx.MIN_SVPT)) return;
    const wServe = 100 * (+m.w_1st_won + +m.w_2nd_won) / wsv;   // % de points gagnés au service
    const lServe = 100 * (+m.l_1st_won + +m.l_2nd_won) / lsv;
    // au retour, on gagne les points de service que l'adversaire perd
    const sx = binOf(wServe, ctx.X), ry = binOf(100 - lServe, ctx.Y);
    add(m.surface, "Vainqueurs", sx, ry);
    // le perdant est dans la case symétrique par rapport à la diagonale : service 100 - r, retour 100 - s
    // (seules les valeurs pile sur un bord de case changeraient de case si on les rangeait à part)
    add(m.surface, "Perdants", 100 - ry - ctx.BIN, 100 - sx - ctx.BIN);
  });
  return Array.from(cells.values());
}

// Nombre de joueurs-matchs d'une case, pour un résultat, sur la surface choisie (ou toutes)
function srCount(c, result, surface) {
  if (surface) return c[result][surface];
  return c[result].Hard + c[result].Clay + c[result].Grass;
}

// Bascule Vainqueurs / Perdants
function srDrawControls() {
  d3.select("#sr-result").selectAll("button").data(srCtx.RESULTS).enter().append("button")
    .text(d => d)
    .on("click", function (event, d) { if (d !== srCtx.result) srFlip(); });
  d3.selectAll("#sr-result button").classed("on", d => d === srCtx.result);
}

// Cadre de l'histogramme : axes, diagonale, légende, et la sélection à la souris
function srDrawFrame() {
  const ctx = srCtx, S = ctx.SIZE, M = ctx.MARGIN;
  ctx.W = M.left + S + ctx.BARS_X + ctx.BARS_W + 120;
  ctx.H = M.top + S + M.bottom;
  const svg = d3.select("#sr-chart").html("").append("svg")
    .attr("viewBox", `0 0 ${ctx.W} ${ctx.H}`);
  const g = svg.append("g").attr("id", "srHeat").attr("transform", `translate(${M.left},${M.top})`);

  // les cases qui sortent du cadre pendant l'animation sont coupées
  svg.append("clipPath").attr("id", "srClip").append("rect").attr("width", S).attr("height", S);
  g.append("rect").attr("class", "sr-frame").attr("width", S).attr("height", S);
  g.append("g").attr("id", "srCells").attr("clip-path", "url(#srClip)");

  g.append("g").attr("class", "sr-axis").attr("transform", `translate(0,${S})`)
    .call(d3.axisBottom(ctx.x).tickValues([30, 40, 50, 60, 70, 80, 90]).tickFormat(d => d + " %"));
  g.append("g").attr("class", "sr-axis")
    .call(d3.axisLeft(ctx.y).tickValues([10, 20, 30, 40, 50, 60, 70]).tickFormat(d => d + " %"));
  g.append("text").attr("class", "sr-label").attr("x", S / 2).attr("y", S + 38)
    .attr("text-anchor", "middle").text("Points gagnés au service");
  g.append("text").attr("class", "sr-label").attr("transform", `translate(-46,${S / 2}) rotate(-90)`)
    .attr("text-anchor", "middle").text("Points gagnés au retour");
  g.append("text").attr("id", "srTitle").attr("class", "sr-title").attr("y", -12).text(ctx.result);

  // diagonale « service + retour = 100 % » : l'axe de symétrie entre vainqueurs et perdants
  const x0 = ctx.X[0], x1 = ctx.X[1];
  g.append("line").attr("id", "srDiag").attr("class", "sr-diag")
    .attr("x1", ctx.x(x0)).attr("y1", ctx.y(100 - x0)).attr("x2", ctx.x(x1)).attr("y2", ctx.y(100 - x1))
    .attr("stroke-width", 1.2);
  const angle = Math.atan2(ctx.y(100 - x1) - ctx.y(100 - x0), ctx.x(x1) - ctx.x(x0)) * 180 / Math.PI;
  g.append("text").attr("class", "sr-diag-label")
    .attr("transform", `translate(${ctx.x(x0 + 4)},${ctx.y(100 - x0 - 3)}) rotate(${angle})`)
    .text("aussi bien servi que l'adversaire");   // service + retour = 100 : même % de points gagnés au service

  // sélection rectangulaire (TD 3) ; elle sert aussi à lire la case sous la souris
  ctx.brush = d3.brush().extent([[0, 0], [S, S]]).on("brush end", srBrushed);
  g.append("g").attr("class", "sr-brush").call(ctx.brush)
    .on("mousemove", srCellTooltip)
    .on("mouseleave", srHideTooltip);

  srDrawLegend(svg.append("g").attr("transform", `translate(${M.left + S + 22},${M.top + 10})`));
}

function srDrawLegend(g) {
  const h = 160;
  const scale = d3.scaleLog().domain(srCtx.color.domain()).range([h, 0]);
  const grad = g.append("defs").append("linearGradient").attr("id", "srGrad")
    .attr("x1", 0).attr("y1", 1).attr("x2", 0).attr("y2", 0);
  d3.range(0, 1.01, 0.1).forEach(function (t) {
    grad.append("stop").attr("offset", t).attr("stop-color", srCtx.color(scale.invert(h * (1 - t))));
  });
  g.append("text").attr("class", "sr-label").attr("y", -8).text("Joueurs-matchs");
  g.append("rect").attr("width", 12).attr("height", h).attr("fill", "url(#srGrad)");
  g.append("g").attr("class", "sr-axis").attr("transform", "translate(12,0)")
    .call(d3.axisRight(scale).tickValues([1, 10, 100, 1000]).tickFormat(srCtx.fr.format(",")));
}

// Position d'une case (en %) -> rectangle en pixels
function srRect(sel, sx, ry) {
  const ctx = srCtx;
  sel.attr("x", d => ctx.x(sx(d))).attr("y", d => ctx.y(ry(d) + ctx.BIN))
    .attr("width", d => ctx.x(sx(d) + ctx.BIN) - ctx.x(sx(d)))
    .attr("height", d => ctx.y(ry(d)) - ctx.y(ry(d) + ctx.BIN));
}

// Dessine un calque de cases pour un résultat (les cases vides restent transparentes)
function srDrawCells(result, opacity) {
  const ctx = srCtx;
  const layer = d3.select("#srCells").append("g").attr("class", "sr-layer").datum(result);
  layer.selectAll("rect").data(ctx.cells, d => d.key).enter().append("rect")
    .call(srRect, d => d.sx, d => d.ry)
    .attr("fill", d => ctx.color(Math.max(1, srCount(d, result, ctx.surface))))
    .attr("opacity", d => (srCount(d, result, ctx.surface) > 0 ? opacity : 0));
  return layer;
}

// Après un clic sur une barre : les couleurs changent en douceur
function srUpdateCells() {
  const ctx = srCtx;
  d3.select("#srCells").selectAll(".sr-layer rect")
    .transition().duration(ctx.DURATION)
    .attr("fill", d => ctx.color(Math.max(1, srCount(d, ctx.result, ctx.surface))))
    .attr("opacity", d => (srCount(d, ctx.result, ctx.surface) > 0 ? 1 : 0));
}

// Passage vainqueurs <-> perdants, en étapes enchaînées (TD 5) :
// 1. la diagonale s'épaissit : c'est l'axe de symétrie ;
// 2. chaque case glisse tout droit vers sa case symétrique (s, r) -> (100 - r, 100 - s), les cases
//    proches de la diagonale d'abord ; elle y arrive avec la bonne couleur, car elle porte les mêmes matchs ;
// 3. la diagonale reprend son épaisseur.
// Le cadre est symétrique par rapport à la diagonale (service 30–94 %, retour 6–70 %) : aucune case n'en sort.
function srFlip() {
  const ctx = srCtx, B = ctx.BIN;
  if (ctx.busy) return;
  ctx.busy = true;
  srHideTooltip();
  const next = ctx.result === "Vainqueurs" ? "Perdants" : "Vainqueurs";
  const dist = d => Math.abs(d.sx + d.ry + B - 100);   // éloignement de la case à la diagonale

  d3.selectAll("#sr-result button").classed("on", d => d === next);
  d3.select("#srTitle").transition().duration(ctx.DURATION).attr("opacity", 0)
    .transition().duration(ctx.DURATION).text(next).attr("opacity", 1);

  d3.select("#srDiag").transition().duration(ctx.DURATION / 2).attr("stroke-width", 3)
    .end()
    .then(function () {
      ctx.result = next;
      srSwitchBars();   // les barres basculent en même temps que les cases
      return d3.selectAll("#srCells rect")
        .transition()
        .duration(2 * ctx.DURATION)
        .delay(d => dist(d) * 10)
        .ease(d3.easeCubicInOut)
        .call(srRect, d => 100 - d.ry - B, d => 100 - d.sx - B)
        .end();
    })
    .then(function () {
      // chaque rectangle est maintenant sur la case symétrique : on le rattache à cette case
      // (même position, même couleur : rien ne bouge à l'écran)
      d3.selectAll("#srCells rect")
        .call(srRect, d => d.sx, d => d.ry)
        .attr("fill", d => ctx.color(Math.max(1, srCount(d, next, ctx.surface))))
        .attr("opacity", d => (srCount(d, next, ctx.surface) > 0 ? 1 : 0));
      return d3.select("#srDiag").transition().duration(ctx.DURATION / 2).attr("stroke-width", 1.2).end();
    })
    .then(function () { ctx.busy = false; })
    .catch(function () { ctx.busy = false; });
}

// Sélection à la souris : on garde la zone en %, les barres suivent
function srBrushed(event) {
  const ctx = srCtx, s = event.selection;
  ctx.zone = s ? [[ctx.x.invert(s[0][0]), ctx.y.invert(s[1][1])], [ctx.x.invert(s[1][0]), ctx.y.invert(s[0][1])]] : null;
  srUpdateBars(event.type === "end" ? srCtx.DURATION / 2 : 0);
}

// Part des matchs gagnés (ou perdus, selon la matrice affichée) dans la zone, surface par surface, avec l'intervalle de Wilson à 95 %
// (il reste juste pour de petits effectifs et près de 0 ou 100 %)
function srBarData() {
  const ctx = srCtx, z = 1.96, h = ctx.BIN / 2;
  const inZone = c => !ctx.zone || (c.sx + h >= ctx.zone[0][0] && c.sx + h <= ctx.zone[1][0] &&
                                    c.ry + h >= ctx.zone[0][1] && c.ry + h <= ctx.zone[1][1]);
  const cells = ctx.cells.filter(inZone);
  return ctx.SURFACES.map(function (s) {
    const k = d3.sum(cells, c => c[ctx.result][s]);
    const n = d3.sum(cells, c => c.Vainqueurs[s] + c.Perdants[s]);
    const p = n > 0 ? k / n : 0;
    const mid = (p + z * z / (2 * n)) / (1 + z * z / n);
    const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n);
    return { surface: s, n: n, p: p, lo: n > 0 ? mid - half : 0, hi: n > 0 ? mid + half : 0 };
  });
}

// Diagramme en barres à droite de l'histogramme, comme en PC 3 (nuage + barres liés par la sélection) et
// construit comme en PC 4 : un <g> par surface, translaté, avec son libellé et sa valeur.
function srDrawBars() {
  const ctx = srCtx;
  const n = ctx.SURFACES.length;
  const top = ctx.MARGIN.top;   // le haut des barres au niveau du haut de l'histogramme
  ctx.bx = d3.scaleLinear().domain([0, 1]).range([0, ctx.BARS_W]);   // barres : la longueur part de 0 (séance 4)
  const svg = d3.select("#sr-chart svg");
  const barsG = svg.append("g").attr("id", "srBars").attr("transform", `translate(${ctx.MARGIN.left + ctx.SIZE + ctx.BARS_X},${top})`);

  // Même style que les barres d'adversaires de l'onglet Joueurs : titre au-dessus, trait vertical à 0,
  // nom à gauche, valeur au bout de la barre, pas d'axe
  barsG.append("text").attr("id", "srBarsTitle").attr("x", 0).attr("y", -12);
  barsG.append("line").attr("class", "sr-bars-zero").attr("y1", -6).attr("y2", n * ctx.BAR_STEP);

  // un <g> par surface
  const surfG = barsG.selectAll("g.sr-bar").data(srBarData(), d => d.surface).enter().append("g")
    .attr("class", "sr-bar")
    .attr("transform", (d, i) => `translate(0,${i * ctx.BAR_STEP})`)
    .on("click", function (event, d) {
      if (ctx.busy) return;
      ctx.surface = ctx.surface === d.surface ? null : d.surface;   // second clic : toutes les surfaces
      srUpdateCells();
      srUpdateBars(ctx.DURATION / 2);
    });
  // libellé
  surfG.append("text").attr("class", "sr-bar-name")
    .attr("x", -6).attr("y", ctx.BAR_STEP / 2).attr("dy", "0.35em")
    .style("text-anchor", "end")
    .text(d => ctx.NAMES[d.surface]);
  // barre, avec une infobulle <title> comme en PC
  surfG.append("rect").attr("y", (ctx.BAR_STEP - ctx.BAR_H) / 2).attr("height", ctx.BAR_H).attr("width", 0)
    .append("title");
  // valeur au bout de la barre
  surfG.append("text").attr("class", "sr-counter")
    .attr("y", ctx.BAR_STEP / 2).attr("dy", "0.35em");
}

function srUpdateBars(duration) {
  const ctx = srCtx;
  const f = ctx.fr.format(".1%"), nf = ctx.fr.format(",");
  const word = ctx.result === "Vainqueurs" ? "gagnés" : "perdus";
  d3.select("#srBarsTitle").text(`Part des matchs ${word} dans la zone`);
  const surfG = d3.selectAll("#srBars g.sr-bar").data(srBarData(), d => d.surface);
  surfG.select("rect")
    .transition().duration(duration)
    .attr("width", d => ctx.bx(d.p))
    .attr("fill", d => (!ctx.surface || ctx.surface === d.surface ? ctx.COLORS[d.surface] : "lightgray"));
  surfG.select("title")
    .text(d => `${ctx.NAMES[d.surface]} : ${f(d.p)} de matchs ${word} (IC 95 % : ${f(d.lo)} à ${f(d.hi)}), ${nf(d.n)} joueurs-matchs`);
  surfG.select("text.sr-counter")
    .transition().duration(duration)
    .attr("x", d => ctx.bx(d.p) + 3)
    .text(d => (d.n > 0 ? `${Math.round(d.p * 100)} %` : "aucun match"));
}

// Bascule gagnés <-> perdus, en étapes enchaînées comme en PC 5 (fromColorStripsToLinePlots) :
// 1. les compteurs et le titre s'effacent ;
// 2. chaque barre prend sa nouvelle longueur, l'une après l'autre (délai progressif) ;
// 3. les compteurs et le titre réapparaissent avec les nouvelles valeurs.
function srSwitchBars() {
  const ctx = srCtx;
  d3.selectAll("#srBars text.sr-counter, #srBarsTitle")
    .transition("fondu").duration(ctx.DURATION / 2).attr("opacity", 0)
    .end()
    .then(function () {
      return d3.selectAll("#srBars g.sr-bar").data(srBarData(), d => d.surface)
        .select("rect")
        .transition().duration(ctx.DURATION).delay((d, i) => i * 150)
        .ease(d3.easeExpInOut)
        .attr("width", d => ctx.bx(d.p))
        .end();
    })
    .then(function () {
      srUpdateBars(0);   // titre, compteurs et infobulles prennent les nouvelles valeurs
      d3.selectAll("#srBars text.sr-counter, #srBarsTitle")
        .transition("fondu").duration(ctx.DURATION / 2).attr("opacity", 1);
    })
    .catch(function () {});
}

// Infobulle de l'histogramme : on retrouve la case sous la souris à partir de sa position
function srCellTooltip(event) {
  const ctx = srCtx;
  if (ctx.busy) return;
  const p = d3.pointer(event, d3.select("#srHeat").node());
  const sx = Math.floor(ctx.x.invert(p[0]) / ctx.BIN) * ctx.BIN;
  const ry = Math.floor(ctx.y.invert(p[1]) / ctx.BIN) * ctx.BIN;
  const c = ctx.cells.find(d => d.sx === sx && d.ry === ry);
  const n = c ? srCount(c, ctx.result, ctx.surface) : 0;
  srShowTooltip(event, `Service : ${sx} à ${sx + ctx.BIN} %<br>Retour : ${ry} à ${ry + ctx.BIN} %`
    + `<br>${ctx.result} : <b>${ctx.fr.format(",")(n)}</b>`);
}

function srShowTooltip(event, html) {
  d3.select("#sr-tooltip").html(html).attr("hidden", null);
  srMoveTooltip(event);
}
function srMoveTooltip(event) {
  const tip = d3.select("#sr-tooltip");
  const w = tip.node().offsetWidth;
  const x = event.clientX + 14 + w > window.innerWidth - 8 ? event.clientX - w - 14 : event.clientX + 14;
  tip.style("left", x + "px").style("top", (event.clientY + 14) + "px");
}
function srHideTooltip() {
  d3.select("#sr-tooltip").attr("hidden", true);
}
