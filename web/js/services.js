// Bas de l'onglet « Joueurs » : où servent les joueurs comparés ? Un court par joueur.
// Un curseur choisit la surface (gazon, dur, terre battue ou toutes).
// Données : data/charting_serve_direction.csv et data/charting_matches.csv

const svCtx = {
  PX: 30,                // pixels par mètre
  W: 10.97,              // largeur du court (double)
  S: 8.23,               // largeur du simple
  SL: 6.4,               // ligne de service, depuis le filet
  DEPTH: 8.5,            // profondeur de court dessinée sous le filet
  MARGIN: 1,             // bord autour du court
  DURATION: 900,
  SURFACES: ["Grass", "Hard", "Clay", "All"],
  NAMES: { Grass: "Gazon", Hard: "Dur", Clay: "Terre battue", All: "Toutes" },
  COURT: { Grass: "#6f8f63", Hard: "#5d7594", Clay: "#b5785c", All: "#8c8c88" },
  ZONES: ["ad_wide", "ad_middle", "ad_t", "deuce_t", "deuce_middle", "deuce_wide"],
  surface: "All",
  players: [],           // joueurs choisis dans l'onglet : [{ name, color }]
};

// Écart à la moyenne du circuit (en points) : échelle divergente, neutre à 0 (séance 2, TD 5)
svCtx.color = d3.scaleLinear().domain([-10, 0, 10])
  .range(["#4a78b0", "#f2efe8", "#c0473c"]).clamp(true);

function initServices() {
  svDrawSlider();
  svDrawLegend();
  Promise.all([
    d3.csv("data/charting_serve_direction.csv", d3.autoType),
    d3.csv("data/charting_matches.csv", d3.autoType),
  ]).then(function (data) {
    svPrepare(data[0], data[1]);
    svDraw();
  });
}

// Appelée par joueur.js à chaque changement de sélection
function svSetPlayers(players) {
  svCtx.players = players;
  if (svCtx.counts) svDraw();
}

// Services bons par zone : pour chaque joueur et surface, et pour tout le circuit.
function svPrepare(dir, matches) {
  const byId = {};
  matches.forEach(m => { byId[m.match_id] = m; });
  svCtx.counts = {};   // clé "joueur|surface" ou "tous|surface" (surface "All" : toutes)
  dir.filter(d => d.row === "Total").forEach(function (d) {
    const m = byId[d.match_id];
    const name = m[d.player + "_name"];
    [name + "|" + m.surface, "tous|" + m.surface, name + "|All", "tous|All"].forEach(function (key) {
      if (!svCtx.counts[key]) svCtx.counts[key] = { ad_wide: 0, ad_middle: 0, ad_t: 0, deuce_t: 0, deuce_middle: 0, deuce_wide: 0 };
      svCtx.ZONES.forEach(z => { svCtx.counts[key][z] += d[z]; });
    });
  });
}

// Part de chaque zone dans son carré de service (égalité ou avantage)
function svShares(c) {
  const ad = c.ad_wide + c.ad_middle + c.ad_t;
  const deuce = c.deuce_t + c.deuce_middle + c.deuce_wide;
  const res = {};
  svCtx.ZONES.forEach(z => { res[z] = c[z] / (z.startsWith("ad") ? ad : deuce); });
  return res;
}

// x d'une zone : les six zones côte à côte, carré avantage à gauche, carré égalité à droite
function svZoneX(i) {
  return (svCtx.MARGIN + (svCtx.W - svCtx.S) / 2 + i * svCtx.S / 6) * svCtx.PX;
}

// Curseur : 4 positions, les noms des surfaces dessous (cliquables)
function svDrawSlider() {
  const box = d3.select("#sv-surface");
  box.append("input").attr("type", "range").attr("min", 0).attr("max", 3).attr("step", 1)
    .property("value", svCtx.SURFACES.indexOf(svCtx.surface))
    .on("input", function () { svSetSurface(svCtx.SURFACES[+this.value]); });
  box.append("div").attr("class", "sv-ticks").selectAll("span").data(svCtx.SURFACES).enter()
    .append("span").text(s => svCtx.NAMES[s])
    .on("click", (e, s) => svSetSurface(s));
}

function svSetSurface(s) {
  svCtx.surface = s;
  d3.select("#sv-surface input").property("value", svCtx.SURFACES.indexOf(s));
  d3.selectAll("#sv-surface .sv-ticks span").classed("on", d => d === s);
  if (svCtx.counts) svDraw();
}

// Un court (svg) par joueur
function svDraw() {
  const w = (svCtx.W + 2 * svCtx.MARGIN) * svCtx.PX;
  const h = (svCtx.DEPTH + svCtx.MARGIN) * svCtx.PX;
  const t = d3.transition().duration(svCtx.DURATION);
  d3.selectAll("#sv-surface .sv-ticks span").classed("on", d => d === svCtx.surface);

  d3.select("#sv-courts").selectAll("svg").data(svCtx.players, d => d.name)
    .join(
      enter => enter.append("svg").attr("viewBox", `0 0 ${w} ${h + 88}`)
        .style("opacity", 0)
        .each(function () { svDrawCourt(d3.select(this), w, h); })
        .call(e => e.transition(t).style("opacity", 1)),
      update => update,
      exit => exit.transition().duration(300).style("opacity", 0).remove()
    )
    .each(function (d) { svUpdateCourt(d3.select(this), d, t); });
}

function svDrawCourt(svg, w, h) {
  const zw = svCtx.S / 6 * svCtx.PX, zh = svCtx.SL * svCtx.PX;
  const top = svCtx.MARGIN * svCtx.PX;
  svg.append("text").attr("class", "sv-title").attr("x", w / 2).attr("y", 16).attr("text-anchor", "middle");
  const g = svg.append("g").attr("transform", "translate(0,26)");
  g.append("rect").attr("class", "ground").attr("width", w).attr("height", h)
    .attr("fill", svCtx.COURT[svCtx.surface]);

  // Six zones, colorées selon l'écart à la moyenne
  g.selectAll("rect.zone").data(svCtx.ZONES).enter().append("rect")
    .attr("class", "zone")
    .attr("x", (d, j) => svZoneX(j)).attr("y", top)
    .attr("width", zw).attr("height", zh)
    .attr("fill", svCtx.color(0));

  // Lignes du court
  const x0 = svCtx.MARGIN * svCtx.PX, x1 = w - x0;
  const xs0 = svZoneX(0), xs1 = svZoneX(6), xc = svZoneX(3);
  const lines = [
    [x0, top, x0, h], [x1, top, x1, h], [xs0, top, xs0, h], [xs1, top, xs1, h],
    [xs0, top + zh, xs1, top + zh], [xc, top, xc, top + zh],
  ];
  g.selectAll("line.court").data(lines).enter().append("line")
    .attr("x1", d => d[0]).attr("y1", d => d[1]).attr("x2", d => d[2]).attr("y2", d => d[3])
    .attr("stroke", "white").attr("stroke-width", 2);
  // Filet
  g.append("line").attr("x1", 0).attr("x2", w).attr("y1", top).attr("y2", top)
    .attr("stroke", "#222").attr("stroke-width", 4);

  // Pourcentage de chaque zone, sous le court
  g.selectAll("text.sv-pct").data(svCtx.ZONES).enter().append("text")
    .attr("class", "sv-pct").attr("text-anchor", "middle")
    .attr("x", (d, j) => svZoneX(j) + zw / 2).attr("y", h + 20);
  // Nom de chaque zone, puis de chaque carré
  g.selectAll("text.sv-zone").data(["large", "corps", "T", "T", "corps", "large"]).enter().append("text")
    .attr("class", "sv-small").attr("text-anchor", "middle")
    .attr("x", (d, j) => svZoneX(j) + zw / 2).attr("y", h + 36).text(d => d);
  g.append("text").attr("class", "sv-box").attr("x", svZoneX(1.5)).attr("y", h + 56)
    .attr("text-anchor", "middle").text("à gauche (avantage)");
  g.append("text").attr("class", "sv-box").attr("x", svZoneX(4.5)).attr("y", h + 56)
    .attr("text-anchor", "middle").text("à droite (égalité)");
}

function svUpdateCourt(svg, d, t) {
  const s = svCtx.surface;
  const c = svCtx.counts[d.name + "|" + s];
  const avg = svShares(svCtx.counts["tous|" + s]);
  const p = c ? svShares(c) : null;

  svg.select(".sv-title").attr("fill", d.color).text(d.name);
  svg.select("rect.ground").transition(t).attr("fill", svCtx.COURT[s]);
  svg.selectAll("rect.zone").transition(t)
    .attr("fill", z => (p ? svCtx.color((p[z] - avg[z]) * 100) : "#ddd"));
  svg.selectAll("text.sv-pct").text(z => (p ? d3.format(".0%")(p[z]) : "–"));
}

// Légende de l'échelle de couleur : un dégradé fait à la main, comme au TD 5
function svDrawLegend() {
  const w = 180, h = 10, m = 24;
  const svg = d3.select("#sv-legend").append("svg").attr("width", w + 2 * m).attr("height", 46);
  svg.append("defs").append("linearGradient").attr("id", "sv-gradient")
    .selectAll("stop").data(svCtx.color.domain()).enter().append("stop")
    .attr("offset", (d, i) => i / 2).attr("stop-color", d => svCtx.color(d));
  svg.append("text").attr("x", m + w / 2).attr("y", 10).attr("text-anchor", "middle")
    .text("Écart à la moyenne du circuit (points de %)");
  const g = svg.append("g").attr("transform", `translate(${m},16)`);
  g.append("rect").attr("width", w).attr("height", h).attr("fill", "url(#sv-gradient)");
  // L'échelle est bornée : au-delà de 10 points d'écart, la couleur ne change plus
  const x = d3.scaleLinear().domain([-10, 10]).range([0, w]);
  g.append("g").attr("transform", `translate(0,${h})`)
    .call(d3.axisBottom(x).tickValues([-10, 0, 10]).tickSize(4)
      .tickFormat(d => (d < 0 ? "≤ −10" : d > 0 ? "≥ +10" : "0")));
}
