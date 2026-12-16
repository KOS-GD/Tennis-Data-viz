// Onglet « Évolution du style de jeu », deux vues :
// 1. la part des points joués au filet, décennie par décennie (ci-dessous) ;
// 2. le service saison par saison, en bandes de couleur ou en courbes (bas du fichier).
// Un point = un joueur dans un match noté ; violon + boîte à moustaches + points dispersés (TD 4).
// Données : data/charting_net_points.csv, data/charting_overview.csv et data/charting_matches.csv

const evCtx = {
  W: 1100,
  H: 470,
  MARGIN: { left: 56, right: 16, top: 12, bottom: 50 },
  DECADES: [1970, 1980, 1990, 2000, 2010, 2020],
  Y_MAX: 80,              // en %, les rares valeurs au-dessus sont posées sur le bord
  MIN_POINTS: 40,         // matchs trop courts écartés
  MIN_VIOLIN: 2,          // il faut au moins 2 matchs pour tracer un violon
  MAX_SELECTED: 3,
  DURATION: 700,
  SURFACES: ["All", "Hard", "Clay", "Grass"],
  NAMES: { All: "Toutes", Hard: "Dur", Clay: "Terre battue", Grass: "Gazon" },
  // Joueurs proposés, rangés par époque, chacun avec une couleur fixe
  // (palette catégorielle vérifiée pour le daltonisme : la couleur suit le joueur, pas son rang)
  PLAYERS: [
    { name: "Ivan Lendl", color: "#e34948" },
    { name: "Stefan Edberg", color: "#2a78d6" },
    { name: "Pete Sampras", color: "#eb6834" },
    { name: "Andre Agassi", color: "#6250d6" },
    { name: "Roger Federer", color: "#1baf7a" },
    { name: "Rafael Nadal", color: "#e87ba4" },
    { name: "Novak Djokovic", color: "#008300" },
    { name: "Carlos Alcaraz", color: "#eda100" },
  ],
  surface: "All",
  selected: ["Stefan Edberg", "Pete Sampras", "Roger Federer"],
};

function initEvolution() {
  evDrawModes();   // bascule « filet par décennie » / « service saison par saison » (bas du fichier)
  Promise.all([
    d3.csv("data/charting_net_points.csv", d3.autoType),
    d3.csv("data/charting_overview.csv", d3.autoType),
    d3.csv("data/charting_matches.csv", d3.autoType),
  ]).then(function (data) {
    evPrepare(data[0], data[1], data[2]);
    evCtx.PLAYERS = evCtx.PLAYERS.filter(p => evCtx.rows.some(d => d.name === p.name));
    evCtx.color = new Map(evCtx.PLAYERS.map(p => [p.name, p.color]));
    evDrawControls();
    evDrawAxes();
    evUpdate(true);
  });
}

// Une ligne par joueur et par match : part des points joués au filet.
function evPrepare(net, overview, matches) {
  const byId = {};
  matches.forEach(m => { byId[m.match_id] = m; });
  const points = {};   // clé "match_id|w" ou "match_id|l" -> points joués
  overview.filter(d => d.row === "Total").forEach(function (d) {
    points[d.match_id + "|" + d.player] = d.serve_pts + d.return_pts;
  });
  const random = d3.randomLcg(7);   // dispersion fixe : les points ne bougent pas quand on filtre
  evCtx.rows = [];
  net.filter(d => d.row === "NetPoints").forEach(function (d) {
    const m = byId[d.match_id];
    const pts = points[d.match_id + "|" + d.player];
    if (!m || !pts || pts < evCtx.MIN_POINTS) return;
    const year = m.date.getFullYear();
    const decade = Math.floor(year / 10) * 10;
    if (decade < evCtx.DECADES[0]) return;
    evCtx.rows.push({
      id: evCtx.rows.length,
      name: m[d.player + "_name"],
      year: year,
      decade: decade,
      surface: m.surface,
      points: pts,
      net: d.net_pts,
      pct: 100 * d.net_pts / pts,
      jitter: random() - 0.5,
    });
  });
}

function evDrawControls() {
  // Filtre surface (requête dynamique, séance 3)
  d3.select("#ev-surface").selectAll("button").data(evCtx.SURFACES).enter().append("button")
    .text(d => evCtx.NAMES[d])
    .classed("on", d => d === evCtx.surface)
    .on("click", function (event, d) {
      evCtx.surface = d;
      d3.selectAll("#ev-surface button").classed("on", s => s === d);
      evUpdate(true);
    });
  // Joueurs mis en avant : 3 au plus, le plus ancien choisi sort quand on en ajoute un 4e
  d3.select("#ev-players").selectAll("button").data(evCtx.PLAYERS).enter().append("button")
    .html(d => `<span class="ev-dot"></span>${d.name}`)
    .on("click", function (event, d) {
      const s = evCtx.selected;
      if (s.includes(d.name)) s.splice(s.indexOf(d.name), 1);
      else { s.push(d.name); if (s.length > evCtx.MAX_SELECTED) s.shift(); }
      evUpdate(false);
    });
}

function evDrawAxes() {
  const m = evCtx.MARGIN;
  evCtx.iw = evCtx.W - m.left - m.right;
  evCtx.ih = evCtx.H - m.top - m.bottom;
  evCtx.x = d3.scaleBand().domain(evCtx.DECADES).range([0, evCtx.iw]).paddingInner(0.18).paddingOuter(0.06);
  evCtx.y = d3.scaleLinear().domain([0, evCtx.Y_MAX]).range([evCtx.ih, 0]);
  evCtx.bw = evCtx.x.bandwidth();

  const svg = d3.select("#ev-chart").append("svg").attr("viewBox", `0 0 ${evCtx.W} ${evCtx.H}`);
  const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
  g.append("g").attr("class", "ev-grid")
    .call(d3.axisLeft(evCtx.y).ticks(8).tickSize(-evCtx.iw).tickFormat(""));
  g.append("g").attr("class", "ev-axis")
    .call(d3.axisLeft(evCtx.y).ticks(8).tickFormat(d => d + " %"));
  g.append("g").attr("class", "ev-axis ev-xaxis").attr("transform", `translate(0,${evCtx.ih})`)
    .call(d3.axisBottom(evCtx.x).tickSize(0).tickPadding(8).tickFormat(d => "Années " + d));
  g.append("text").attr("class", "ev-label").attr("transform", "rotate(-90)")
    .attr("x", -evCtx.ih / 2).attr("y", -42).attr("text-anchor", "middle")
    .text("Part des points joués au filet");

  evCtx.gViolin = g.append("g");
  evCtx.gDots = g.append("g");
  evCtx.gBox = g.append("g");
  evCtx.gSelected = g.append("g");
  evCtx.gCount = g.append("g");
}

// Densité par noyau d'Epanechnikov (TD 4)
function evKde(values) {
  const bw = 4;
  const K = u => (Math.abs(u /= bw) <= 1 ? 0.75 * (1 - u * u) / bw : 0);
  return d3.range(0, evCtx.Y_MAX + 0.5, 1).map(t => [t, d3.mean(values, v => K(t - v))]);
}

// Chaque violon à sa propre largeur maximale : on compare des formes, l'effectif est écrit dessous
function evViolinPath(dens) {
  const w = d3.scaleLinear().domain([0, d3.max(dens, d => d[1])]).range([0, evCtx.bw / 2]);
  return d3.area().curve(d3.curveBasis)
    .y(d => evCtx.y(d[0])).x0(d => -w(d[1])).x1(d => w(d[1]))(dens);
}

function evBox(values) {
  const v = values.slice().sort(d3.ascending);
  const q1 = d3.quantile(v, 0.25), q2 = d3.quantile(v, 0.5), q3 = d3.quantile(v, 0.75);
  const iqr = q3 - q1;
  return {
    q1: q1, q2: q2, q3: q3,
    lo: d3.min(v.filter(e => e >= q1 - 1.5 * iqr)),
    hi: d3.max(v.filter(e => e <= q3 + 1.5 * iqr)),
  };
}

function evUpdate(animate) {
  const ctx = evCtx;
  const t = d3.transition().duration(animate ? ctx.DURATION : 0).ease(d3.easeExpInOut);
  const rows = ctx.rows.filter(d => ctx.surface === "All" || d.surface === ctx.surface);
  const byDecade = d3.group(rows, d => d.decade);
  const stats = ctx.DECADES.map(function (decade) {
    const v = (byDecade.get(decade) || []).map(d => d.pct);
    return {
      decade: decade,
      n: v.length,
      dens: v.length >= ctx.MIN_VIOLIN ? evKde(v) : null,
      box: v.length >= 5 ? evBox(v) : null,
    };
  });
  const cx = d => ctx.x(d.decade) + ctx.bw / 2 + d.jitter * ctx.bw * 0.82;
  const cy = d => ctx.y(Math.min(d.pct, ctx.Y_MAX));
  const isSelected = d => ctx.selected.includes(d.name);

  // Violons
  ctx.gViolin.selectAll("path").data(stats, d => d.decade).join("path")
    .attr("class", "ev-violin")
    .attr("transform", d => `translate(${ctx.x(d.decade) + ctx.bw / 2},0)`)
    .transition(t).attr("d", d => (d.dens ? evViolinPath(d.dens) : null));

  // Tous les matchs, en gris
  ctx.gDots.selectAll("circle").data(rows.filter(d => !isSelected(d)), d => d.id)
    .join("circle").attr("class", "ev-point").attr("r", 1.6)
    .attr("cx", cx).attr("cy", cy);

  // Boîtes à moustaches
  const half = ctx.bw * 0.065;
  const b = d => d.box || { q1: 0, q2: 0, q3: 0, lo: 0, hi: 0 };
  const box = ctx.gBox.selectAll("g").data(stats, d => d.decade)
    .join(function (enter) {
      const e = enter.append("g").attr("class", "ev-box");
      e.append("line").attr("class", "ev-whisker");
      e.append("rect").attr("x", -half).attr("width", 2 * half).attr("rx", 2);
      e.append("line").attr("class", "ev-median").attr("x1", -half).attr("x2", half);
      return e;
    })
    .attr("transform", d => `translate(${ctx.x(d.decade) + ctx.bw / 2},0)`)
    .style("display", d => (d.box ? null : "none"))
    .on("mouseenter", (event, d) => evShowTooltip(event,
      `<b>Années ${d.decade}</b> · ${ctx.NAMES[ctx.surface].toLowerCase()}<br>` +
      `Médiane ${d.box.q2.toFixed(1)} %<br>Quartiles ${d.box.q1.toFixed(1)} – ${d.box.q3.toFixed(1)} %` +
      `<br><span class="ev-muted">${d.n} joueurs-matchs</span>`))
    .on("mousemove", evMoveTooltip).on("mouseleave", evHideTooltip);
  box.select(".ev-whisker").transition(t)
    .attr("y1", d => ctx.y(b(d).lo)).attr("y2", d => ctx.y(Math.min(b(d).hi, ctx.Y_MAX)));
  box.select("rect").transition(t)
    .attr("y", d => ctx.y(b(d).q3)).attr("height", d => ctx.y(b(d).q1) - ctx.y(b(d).q3));
  box.select(".ev-median").transition(t)
    .attr("y1", d => ctx.y(b(d).q2)).attr("y2", d => ctx.y(b(d).q2));

  // Joueurs choisis, en couleur, au-dessus de tout
  ctx.gSelected.selectAll("circle").data(rows.filter(isSelected), d => d.id)
    .join(enter => enter.append("circle").attr("r", 0).call(e => e.transition(t).attr("r", 3.4)))
    .attr("class", "ev-chosen")
    .attr("cx", cx).attr("cy", cy)
    .attr("fill", d => ctx.color.get(d.name))
    .on("mouseenter", (event, d) => evShowTooltip(event,
      `<b>${d.name}</b> · ${d.year}, ${ctx.NAMES[d.surface].toLowerCase()}<br>` +
      `${d.pct.toFixed(1)} % des points au filet<br>` +
      `<span class="ev-muted">${d.net} points au filet sur ${d.points}</span>`))
    .on("mousemove", evMoveTooltip).on("mouseleave", evHideTooltip);

  // Effectif sous chaque décennie
  ctx.gCount.selectAll("text").data(stats, d => d.decade).join("text")
    .attr("class", "ev-count")
    .attr("x", d => ctx.x(d.decade) + ctx.bw / 2).attr("y", ctx.ih + 38)
    .attr("text-anchor", "middle").text(d => "n = " + d.n.toLocaleString("fr-FR"));

  // Boutons des joueurs : pastille colorée seulement si le joueur est choisi
  d3.selectAll("#ev-players button").classed("on", d => ctx.selected.includes(d.name))
    .select(".ev-dot").style("background", d => (ctx.selected.includes(d.name) ? ctx.color.get(d.name) : null));
}

function evShowTooltip(event, html) {
  d3.select("#ev-tooltip").html(html).attr("hidden", null);
  evMoveTooltip(event);
}
function evMoveTooltip(event) {
  const tip = d3.select("#ev-tooltip");
  const w = tip.node().offsetWidth;
  const x = event.clientX + 14 + w > window.innerWidth - 8 ? event.clientX - w - 14 : event.clientX + 14;
  tip.style("left", x + "px").style("top", (event.clientY + 14) + "px");
}
function evHideTooltip() {
  d3.select("#ev-tooltip").attr("hidden", true);
}

// ---------------------------------------------------------------------------------------------
// Deuxième vue de l'onglet : le service saison par saison, 1991–2025, pour chaque surface.
// Deux affichages reliés par une transition en étapes, comme au TD 5 :
//  - bandes de couleur : une case par saison, couleur = écart à la moyenne 1991–2025 de la même surface ;
//  - courbes : la valeur elle-même sur un axe commun, avec l'intervalle de confiance à 95 %.
// Sous le graphique, une vue d'ensemble avec un brush choisit la période affichée (overview+detail, séances 5 et 6).
// Données : data/atp_matches.csv
// ---------------------------------------------------------------------------------------------

const evbCtx = {
  W: 1100,
  H: 330,
  OV_H: 70,
  MARGIN: { left: 96, right: 104, top: 16, bottom: 28 },
  SEASONS: [1991, 2025],      // 2026 retirée : saison commencée, pas encore de gazon
  REF: [1991, 2025],          // période de référence des bandes : toute la période (moyenne de la surface)
  SURFACES: ["Hard", "Clay", "Grass"],
  NAMES: { Hard: "Dur", Clay: "Terre battue", Grass: "Gazon" },
  // mêmes couleurs que l'onglet Services : la couleur suit la surface sur tout le site
  COLORS: { Hard: "#5d7594", Clay: "#b5785c", Grass: "#6f8f63" },
  // échelle divergente de l'onglet Services : bleu = moins, neutre = pareil, rouge = plus (séance 2, TD 5)
  DIVERGING: ["#4a78b0", "#f2efe8", "#c0473c"],
  BAND_H: 64,
  BAND_GAP: 18,
  R: 3.5,                     // rayon des points en mode courbes
  MIN_MATCHES: 1,             // une saison sans aucun match (pas de valeur) reste vide
  EXCLUDED: ["Grass|2020"],   // valeur aberrante (2 matchs sur gazon en 2020) : trou dans la courbe, case hachurée
  SCALE_MIN: 50,              // saisons prises en compte pour fixer les échelles
  INDICATORS: [
    { key: "gap", name: "Avance du vainqueur au service", unit: " pts",
      desc: "Points gagnés au service : vainqueur moins perdant." },
    { key: "serve", name: "Points gagnés au service", unit: " %",
      desc: "Part des points gagnés par le serveur." },
    { key: "ace", name: "Aces par point de service", unit: " %",
      desc: "Aces pour 100 points de service." },
  ],
  indicator: "gap",
  display: "bands",
  loaded: false,
  busy: false,               // pas de nouveau clic pendant une transition en étapes
};

// Bascule entre les deux vues de l'onglet
function evDrawModes() {
  const modes = [
    { key: "net", name: "Le filet par décennie", title: "Le jeu au filet, décennie par décennie" },
    { key: "serve", name: "Le service saison par saison", title: "Le service, saison par saison" },
  ];
  d3.select("#ev-mode").selectAll("button").data(modes).enter().append("button")
    .text(d => d.name)
    .classed("on", d => d.key === "net")
    .on("click", function (event, d) {
      d3.selectAll("#ev-mode button").classed("on", m => m.key === d.key);
      d3.select("#ev-title").text(d.title);
      d3.select("#ev-net").attr("hidden", d.key === "net" ? null : true);
      d3.select("#ev-serve").attr("hidden", d.key === "serve" ? null : true);
      if (d.key === "serve" && !evbCtx.loaded) evbInit();
    });
}

function evbInit() {
  evbCtx.loaded = true;
  d3.csv("data/atp_matches.csv").then(function (matches) {
    evbPrepare(matches);
    evbDrawControls();
    evbDrawChart();
    evbDrawOverview();
    evbUpdate(false);
  });
}

// Comptes bruts additionnés par surface et par saison, puis divisés (on additionne avant de diviser)
function evbPrepare(matches) {
  const ctx = evbCtx;
  const sums = new Map();
  const empty = () => ({ n: 0, wsv: 0, wwon: 0, lsv: 0, lwon: 0, ace: 0 });
  matches.forEach(function (m) {
    const season = +m.tourney_id.slice(0, 4);   // saison lue avant toute conversion (voir le README)
    if (season < ctx.SEASONS[0] || season > ctx.SEASONS[1] || !ctx.SURFACES.includes(m.surface)) return;
    if (!(+m.w_svpt > 0 && +m.l_svpt > 0)) return;
    const key = m.surface + "|" + season;
    if (!sums.has(key)) sums.set(key, empty());
    const s = sums.get(key);
    s.n += 1;
    s.wsv += +m.w_svpt; s.wwon += +m.w_1st_won + +m.w_2nd_won;
    s.lsv += +m.l_svpt; s.lwon += +m.l_1st_won + +m.l_2nd_won;
    s.ace += +m.w_ace + +m.l_ace;
  });

  ctx.seasons = d3.range(ctx.SEASONS[0], ctx.SEASONS[1] + 1);
  ctx.cells = {};
  ctx.INDICATORS.forEach(function (ind) {
    const cells = [];
    ctx.SURFACES.forEach(function (surface) {
      // référence : toutes les saisons de la même surface, additionnées (moyenne pondérée par les points)
      const ref = empty();
      d3.range(ctx.REF[0], ctx.REF[1] + 1).forEach(function (season) {
        const s = sums.get(surface + "|" + season);
        if (ctx.EXCLUDED.includes(surface + "|" + season)) return;   // pas dans la moyenne
        if (s) Object.keys(ref).forEach(k => { ref[k] += s[k]; });
      });
      const refValue = evbStat(ind.key, ref).v;
      ctx.seasons.forEach(function (season) {
        const s = sums.get(surface + "|" + season);
        if (!s) return;
        const st = evbStat(ind.key, s);
        const out = ctx.EXCLUDED.includes(surface + "|" + season);
        // une saison écartée est traitée comme une saison sans valeur (low), avec en plus out pour l'infobulle
        cells.push({ key: surface + "|" + season, surface: surface, season: season, n: s.n, out: out, low: out || s.n < ctx.MIN_MATCHES,
                     v: st.v, lo: st.lo, hi: st.hi, diff: st.v - refValue });
      });
    });
    ctx.cells[ind.key] = cells;
  });
}

// Valeur et intervalle de confiance à 95 %, en points de %.
// Les intervalles supposent les points indépendants : ils sont un peu trop étroits (limite notée dans le rapport).
function evbStat(key, s) {
  const z = 1.96;
  if (key === "gap") {
    const p1 = s.wwon / s.wsv, p2 = s.lwon / s.lsv;
    const se = Math.sqrt(p1 * (1 - p1) / s.wsv + p2 * (1 - p2) / s.lsv);
    return { v: 100 * (p1 - p2), lo: 100 * (p1 - p2 - z * se), hi: 100 * (p1 - p2 + z * se) };
  }
  const k = key === "serve" ? s.wwon + s.lwon : s.ace;
  const n = s.wsv + s.lsv;
  const p = k / n;
  // intervalle de Wilson
  const c = (p + z * z / (2 * n)) / (1 + z * z / n);
  const h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n);
  return { v: 100 * p, lo: 100 * (c - h), hi: 100 * (c + h) };
}

function evbDrawControls() {
  const ctx = evbCtx;
  d3.select("#evb-indicator").selectAll("option").data(ctx.INDICATORS).enter().append("option")
    .attr("value", d => d.key).text(d => d.name);
  d3.select("#evb-indicator").on("change", function () {
    ctx.indicator = this.value;
    evbUpdate(true);
  });
  d3.select("#evb-display").selectAll("button")
    .data([{ key: "bands", name: "Bandes" }, { key: "curves", name: "Courbes" }])
    .enter().append("button")
    .text(d => d.name)
    .classed("on", d => d.key === ctx.display)
    .on("click", function (event, d) {
      if (ctx.busy || d.key === ctx.display) return;
      ctx.display = d.key;
      d3.selectAll("#evb-display button").classed("on", b => b.key === d.key);
      evbNote();
      if (d.key === "curves") evbToCurves(); else evbToBands();
    });
}

function evbDrawChart() {
  const ctx = evbCtx;
  const m = ctx.MARGIN;
  ctx.iw = ctx.W - m.left - m.right;
  ctx.ih = ctx.H - m.top - m.bottom;
  ctx.x = d3.scaleLinear().range([0, ctx.iw]);
  ctx.y = d3.scaleLinear().range([ctx.ih, 0]);
  ctx.color = d3.scaleLinear().range(ctx.DIVERGING).clamp(true);
  ctx.period = ctx.SEASONS.slice();
  evbSetX();
  const bandsTop = (ctx.ih - 3 * ctx.BAND_H - 2 * ctx.BAND_GAP) / 2;
  ctx.bandY = s => bandsTop + ctx.SURFACES.indexOf(s) * (ctx.BAND_H + ctx.BAND_GAP);

  const svg = d3.select("#evb-chart").append("svg").attr("viewBox", `0 0 ${ctx.W} ${ctx.H}`);
  // hachures pour les cases avec trop peu de matchs : une absence ne doit pas passer pour une valeur
  svg.append("pattern").attr("id", "evb-hatch").attr("width", 6).attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)")
    .call(p => p.append("rect").attr("width", 6).attr("height", 6).attr("fill", "#ffffff"))
    .call(p => p.append("line").attr("y2", 6).attr("stroke", "#c8c8c8").attr("stroke-width", 2));
  svg.append("clipPath").attr("id", "evb-clip").append("rect")
    .attr("x", 0).attr("y", -ctx.R - 1).attr("width", ctx.iw).attr("height", ctx.ih + 2 * ctx.R + 2);
  const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);

  // calque de fond : axe des y et grille, visibles seulement en mode courbes
  ctx.gY = g.append("g").attr("class", "evb-curves-only").attr("opacity", 0);
  ctx.gGrid = ctx.gY.append("g").attr("class", "ev-grid");
  ctx.gYAxis = ctx.gY.append("g").attr("class", "ev-axis");
  ctx.yLabel = ctx.gY.append("text").attr("class", "ev-label").attr("transform", "rotate(-90)")
    .attr("x", -ctx.ih / 2).attr("y", -48).attr("text-anchor", "middle");
  ctx.gXAxis = g.append("g").attr("class", "ev-axis evb-xaxis").attr("transform", `translate(0,${ctx.ih + 4})`);

  const plot = g.append("g").attr("clip-path", "url(#evb-clip)");
  ctx.gCI = plot.append("g").attr("class", "evb-curves-only").attr("opacity", 0);
  ctx.gLines = plot.append("g").attr("class", "evb-curves-only").attr("opacity", 0);
  ctx.gMarks = plot.append("g");
  ctx.gEnd = g.append("g").attr("class", "evb-curves-only").attr("opacity", 0);

  // libellés des bandes, à gauche (étiquetage direct plutôt qu'une légende, séance 4)
  ctx.gBandLabels = g.append("g").attr("class", "evb-bands-only");
  ctx.gBandLabels.selectAll("text").data(ctx.SURFACES).enter().append("text")
    .attr("class", "evb-bandlabel")
    .attr("x", -10).attr("y", s => ctx.bandY(s) + ctx.BAND_H / 2).attr("dy", "0.35em")
    .attr("text-anchor", "end").text(s => ctx.NAMES[s]);
}

// Domaine des x : la période choisie, une demi-saison de marge de chaque côté
function evbSetX() {
  evbCtx.x.domain([evbCtx.period[0] - 0.5, evbCtx.period[1] + 0.5]);
}

function evbDrawOverview() {
  const ctx = evbCtx;
  const m = ctx.MARGIN;
  ctx.ox = d3.scaleLinear().domain([ctx.SEASONS[0] - 0.5, ctx.SEASONS[1] + 0.5]).range([0, ctx.iw]);
  ctx.oy = d3.scaleLinear().range([ctx.OV_H - 22, 4]);
  const svg = d3.select("#evb-overview").append("svg").attr("viewBox", `0 0 ${ctx.W} ${ctx.OV_H}`);
  const g = svg.append("g").attr("transform", `translate(${m.left},0)`);
  g.append("rect").attr("class", "evb-ov-frame").attr("width", ctx.iw).attr("height", ctx.OV_H - 18);
  ctx.gOvLines = g.append("g");
  g.append("g").attr("class", "ev-axis evb-xaxis").attr("transform", `translate(0,${ctx.OV_H - 18})`)
    .call(d3.axisBottom(ctx.ox).tickValues(d3.range(1995, 2026, 5)).tickFormat(d3.format("d")).tickSize(3));
  g.append("text").attr("class", "ev-label").attr("x", -10).attr("y", (ctx.OV_H - 18) / 2).attr("dy", "0.35em")
    .attr("text-anchor", "end").text("Période");

  // brush : choisit la période affichée au-dessus ; arrondi à des saisons entières, 5 saisons au moins.
  // Sans sélection, toute la période est affichée.
  ctx.brush = d3.brushX().extent([[0, 0], [ctx.iw, ctx.OV_H - 18]])
    .on("end", function (event) {
      if (!event.sourceEvent) return;            // déplacement fait par le code : rien à faire
      let p = ctx.SEASONS.slice();
      const brushG = d3.select(this);
      if (event.selection) {
        p = event.selection.map(v => Math.round(ctx.ox.invert(v)));
        p = [Math.max(ctx.SEASONS[0], p[0]), Math.min(ctx.SEASONS[1], p[1])];
        if (p[1] - p[0] < 4) p = [Math.max(ctx.SEASONS[0], Math.min(p[0], ctx.SEASONS[1] - 4)), 0];
        if (p[1] - p[0] < 4) p[1] = p[0] + 4;
      }
      ctx.period = p;
      if (event.selection) brushG.transition().duration(300).call(ctx.brush.move, [ctx.ox(p[0] - 0.5), ctx.ox(p[1] + 0.5)]);
      evbSetX();
      evbLayout(d3.transition().duration(600).ease(d3.easeExpInOut));
    });
  ctx.gBrush = g.append("g").attr("class", "evb-brush").call(ctx.brush);
}

// Position d'une case en mode bandes, ou d'un point en mode courbes
function evbBandAttrs(sel) {
  const ctx = evbCtx;
  sel.attr("x", d => ctx.x(d.season - 0.5)).attr("width", d => ctx.x(d.season + 0.5) - ctx.x(d.season - 0.5))
    .attr("y", d => ctx.bandY(d.surface)).attr("height", ctx.BAND_H)
    .attr("rx", 0).attr("opacity", 1).attr("fill", d => (d.low ? "url(#evb-hatch)" : ctx.color(d.diff)));
}
function evbDotAttrs(sel) {
  const ctx = evbCtx;
  sel.attr("x", d => ctx.x(d.season) - ctx.R).attr("width", 2 * ctx.R)
    .attr("y", d => ctx.y(d.v) - ctx.R).attr("height", 2 * ctx.R)
    .attr("rx", ctx.R).attr("opacity", d => (d.low ? 0 : 1))
    .attr("fill", d => (d.low ? "url(#evb-hatch)" : ctx.COLORS[d.surface]));
}

function evbInd() {
  return evbCtx.INDICATORS.find(i => i.key === evbCtx.indicator);
}

// Changement de mesure (ou premier dessin) : échelles, marques, légende
function evbUpdate(animate) {
  const ctx = evbCtx;
  const ind = evbInd();
  const cells = ctx.cells[ind.key];
  // Échelles calculées sur les saisons d'au moins SCALE_MIN matchs (gazon 2020 n'en a que 2) ;
  // les autres sont dessinées normalement, ramenées au bord si elles dépassent.
  const ok = cells.filter(d => d.n >= ctx.SCALE_MIN);
  ctx.y.domain([d3.min(ok, d => d.lo), d3.max(ok, d => d.hi)]).nice().clamp(true);
  ctx.color.clamp(true);
  const maxDiff = d3.max(ok, d => Math.abs(d.diff));
  ctx.maxDiff = Math.ceil(maxDiff * 2) / 2;
  ctx.color.domain([-ctx.maxDiff, 0, ctx.maxDiff]);

  ctx.gMarks.selectAll("rect").data(cells, d => d.key)
    .join("rect").attr("class", "evb-mark")
    .on("mouseenter", (event, d) => evShowTooltip(event, evbTooltip(d)))
    .on("mousemove", evMoveTooltip).on("mouseleave", evHideTooltip);
  ctx.yLabel.text(ind.name + (ind.unit === " pts" ? " (points de %)" : " (%)"));

  // vue d'ensemble : la mesure choisie, une ligne par surface
  ctx.oy.domain(ctx.y.domain());
  ctx.gOvLines.selectAll("path").data(ctx.SURFACES).join("path")
    .attr("class", "evb-ov-line").attr("stroke", s => ctx.COLORS[s])
    .attr("d", s => d3.line().defined(d => !d.low).x(d => ctx.ox(d.season)).y(d => ctx.oy(d.v))(cells.filter(d => d.surface === s)));

  evbLegend();
  evbNote();
  evbLayout(d3.transition().duration(animate ? 700 : 0).ease(d3.easeExpInOut));
}

// Tout replacer pour l'affichage en cours (après un changement de mesure ou de période)
function evbLayout(t) {
  const ctx = evbCtx;
  const cells = ctx.cells[ctx.indicator];
  const ticks = ctx.x.ticks(Math.min(12, ctx.period[1] - ctx.period[0] + 1)).filter(Number.isInteger);
  ctx.gXAxis.transition(t).call(d3.axisBottom(ctx.x).tickValues(ticks).tickFormat(d3.format("d")).tickSize(3));
  const marks = ctx.gMarks.selectAll("rect").transition(t);
  if (ctx.display === "bands") marks.call(evbBandAttrs); else marks.call(evbDotAttrs);
  evbDrawCurves(t);
}

// Courbes, intervalles de confiance, axe des y et étiquettes de fin (dessinés même cachés, pour la transition)
function evbDrawCurves(t) {
  const ctx = evbCtx;
  const ind = evbInd();
  const cells = ctx.cells[ind.key];
  const bySurface = ctx.SURFACES.map(s => ({ surface: s, values: cells.filter(d => d.surface === s) }));
  const line = d3.line().defined(d => !d.low).x(d => ctx.x(d.season)).y(d => ctx.y(d.v));
  const area = d3.area().defined(d => !d.low).x(d => ctx.x(d.season)).y0(d => ctx.y(d.lo)).y1(d => ctx.y(d.hi));

  ctx.gGrid.transition(t).call(d3.axisLeft(ctx.y).ticks(6).tickSize(-ctx.iw).tickFormat(""));
  ctx.gYAxis.transition(t).call(d3.axisLeft(ctx.y).ticks(6).tickFormat(d => String(d).replace(".", ",") + ind.unit));
  ctx.gCI.selectAll("path").data(bySurface, d => d.surface).join("path")
    .attr("class", "evb-ci").attr("fill", d => ctx.COLORS[d.surface])
    .transition(t).attr("d", d => area(d.values));
  ctx.gLines.selectAll("path").data(bySurface, d => d.surface).join("path")
    .attr("class", "evb-line").attr("stroke", d => ctx.COLORS[d.surface])
    .transition(t).attr("d", d => line(d.values));

  // étiquette au bout de chaque courbe, écartées si elles se chevauchent
  const ends = bySurface.map(function (d) {
    const ok = d.values.filter(v => !v.low && v.season <= ctx.period[1]);
    const last = ok[ok.length - 1];
    return { surface: d.surface, y: ctx.y(last.v) };
  }).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
  ctx.gEnd.selectAll("text").data(ends, d => d.surface).join("text")
    .attr("class", "evb-endlabel").attr("fill", d => ctx.COLORS[d.surface]).attr("dy", "0.35em")
    .text(d => ctx.NAMES[d.surface])
    .transition(t).attr("x", ctx.iw + 10).attr("y", d => d.y);
}

// Bandes -> courbes, en trois étapes : on retire la légende, les cases deviennent des points, les courbes apparaissent
function evbToCurves() {
  const ctx = evbCtx;
  ctx.busy = true;
  d3.selectAll("#view-evolution .evb-bands-only").transition().duration(400).style("opacity", 0).end()
    .then(() => ctx.gMarks.selectAll("rect").transition().duration(900).ease(d3.easeExpInOut)
      .delay(d => (d.season - ctx.period[0]) * 14).call(evbDotAttrs).end())
    .then(() => d3.selectAll("#view-evolution .evb-curves-only").transition().duration(500).attr("opacity", 1).end())
    .catch(() => {})
    .then(() => { ctx.busy = false; });
}

// Courbes -> bandes, les mêmes étapes à l'envers
function evbToBands() {
  const ctx = evbCtx;
  ctx.busy = true;
  d3.selectAll("#view-evolution .evb-curves-only").transition().duration(400).attr("opacity", 0).end()
    .then(() => ctx.gMarks.selectAll("rect").transition().duration(900).ease(d3.easeExpInOut)
      .delay(d => (d.season - ctx.period[0]) * 14).call(evbBandAttrs).end())
    .then(() => d3.selectAll("#view-evolution .evb-bands-only").transition().duration(500).style("opacity", 1).end())
    .catch(() => {})
    .then(() => { ctx.busy = false; });
}

// Légende en dégradé faite à la main (TD 5)
function evbLegend() {
  const ctx = evbCtx;
  const ind = evbInd();
  const w = 180;
  const div = d3.select("#evb-legend");
  div.selectAll("*").remove();
  const svg = div.append("svg").attr("width", w + 140).attr("height", 34);
  const grad = svg.append("defs").append("linearGradient").attr("id", "evb-grad");
  grad.selectAll("stop").data(ctx.color.domain()).enter().append("stop")
    .attr("offset", (d, i) => i / 2).attr("stop-color", d => ctx.color(d));
  svg.append("rect").attr("x", 0).attr("y", 2).attr("width", w).attr("height", 10).attr("fill", "url(#evb-grad)");
  const fmt = v => (v > 0 ? "+" : "") + String(v).replace(".", ",");
  svg.selectAll("text.tick").data(ctx.color.domain()).enter().append("text").attr("class", "evb-legend-text")
    .attr("x", (d, i) => i * w / 2).attr("y", 26)
    .attr("text-anchor", (d, i) => ["start", "middle", "end"][i]).text(d => fmt(d) + (d === 0 ? "" : " pts"));
  svg.append("text").attr("class", "evb-legend-text").attr("x", w + 8).attr("y", 11)
    .text(`écart à la moyenne ${ctx.REF[0]}–${ctx.REF[1]}`);
  div.style("opacity", ctx.display === "bands" ? 1 : 0);
  div.classed("evb-bands-only", true);
}

function evbNote() {
  const ctx = evbCtx;
  const ind = evbInd();
  const how = ctx.display === "bands"
    ? "Rouge : plus que la moyenne de la surface, bleu : moins."
    : "Bande claire : intervalle de confiance à 95 %.";
  d3.select("#evb-note").html(`${ind.desc} ${how} Glisser sur la vue d'ensemble pour choisir la période.`);
}

function evbTooltip(d) {
  const ind = evbInd();
  const f = v => v.toFixed(1).replace(".", ",");
  const head = `<b>${evbCtx.NAMES[d.surface]} · ${d.season}</b><br>`;
  if (d.out) return head + "Valeur écartée";
  if (d.low) return head + "Pas de valeur";
  return head + `${f(d.v)}${ind.unit}<br>` +
    `<span class="ev-muted">${d.diff > 0 ? "+" : ""}${f(d.diff)} pts / moyenne</span>`;
}
