const glCtx = {
  W: 1160,
  H: 700,
  R: 340,
  MAP_X: 250,
  FADE: 0.35,
  MIN_N: 100,
  MAX_DIFF: 12,
  DIVERGING: ["#4a78b0", "#f2efe8", "#c0473c"],
  NO_DATA: "rgb(232,232,232)",
  PHOTO_R: 15,
  HOVER_SCALE: 2.2,
  COLLIDE: 24,
  YEARS: [1991, 2025],
  DURATION: 750,
  PLAY_STEP: 1400,
  ROTATE0: [20, -30],
  ANCHORS: {
    "032": [-58.4, -34.6], "036": [149.1, -35.3], "040": [16.4, 48.2], "056": [4.35, 50.85], "076": [-47.9, -15.8],
    "100": [23.3, 42.7], "124": [-75.7, 45.4], "152": [-70.7, -33.4], "191": [16.0, 45.8], "203": [14.4, 50.1],
    "208": [12.6, 55.7], "218": [-78.5, -0.2], "250": [2.35, 48.85], "276": [13.4, 52.5], "300": [23.7, 38.0],
    "380": [12.5, 41.9], "392": [139.7, 35.7], "528": [4.9, 52.4], "578": [10.75, 59.9], "616": [21.0, 52.2],
    "643": [37.6, 55.75], "688": [20.5, 44.8], "703": [17.1, 48.15], "710": [28.0, -26.2], "724": [-3.7, 40.4],
    "752": [18.1, 59.3], "756": [7.45, 46.95], "804": [30.5, 50.45], "826": [-0.1, 51.5], "840": [-77.0, 38.9],
  },
  ZOOM: [1, 8],
  year: 2025,
  timer: null,
};

const glFmt = d3.formatLocale({ decimal: ",", thousands: " ", grouping: [3], currency: ["", " €"] });
const glPct = v => `${glFmt.format(".1f")(v * 100)} %`;
const glPts = v => `${v > 0 ? "+" : v < 0 ? "−" : ""}${glFmt.format(".1f")(Math.abs(v))} %`;

function initGlobe() {
  Promise.all([
    d3.json("data/countries-110m.json"),
    d3.csv("data/country_surface.csv"),
    d3.csv("data/year_top10.csv"),
    d3.csv("data/player_photos.csv").catch(() => []),
  ]).then(function (data) {
    glPrepare(data[0], data[1], data[2], data[3]);
    glDrawControls();
    glDrawMap();
    glDrawLegend();
    glSetYear(glCtx.year, false);
  }).catch(function (error) { console.log(error); });
}

function glPrepare(world, surface, top10, photos) {
  const ctx = glCtx;
  ctx.countries = topojson.feature(world, world.objects.countries).features
    .filter(f => f.id !== "010");
  ctx.borders = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);
  ctx.stats = new Map();
  surface.forEach(function (d) {
    const cn = +d.clay_n, cw = +d.clay_w, hn = +d.hard_n, hw = +d.hard_w;
    if (!(cn > 0 && hn > 0)) return;
    const pc = cw / cn, ph = hw / hn, diff = 100 * (pc - ph);
    const se = 100 * Math.sqrt(pc * (1 - pc) / cn + ph * (1 - ph) / hn);
    const lo = diff - 1.96 * se, hi = diff + 1.96 * se;
    const few = cn < ctx.MIN_N || hn < ctx.MIN_N;
    ctx.stats.set(d.iso, {
      country: d.country, cn, hn, pc, ph, diff, lo, hi, few,
      unsure: !few && lo <= 0 && hi >= 0,
    });
  });
  const photoOf = new Map(photos.map(d => [d.player_id, d.photo]));
  ctx.top10 = d3.group(top10.map(d => ({
    id: +d.player_id, name: d.name, rank: +d.rank, iso: d.iso, year: +d.year,
    photo: photoOf.get(d.player_id) || null,
    anchor: ctx.ANCHORS[d.iso] || null,
  })).filter(d => d.anchor), d => d.year);
  ctx.positions = new Map();
  ctx.color = d3.scaleLinear().domain([-ctx.MAX_DIFF, 0, ctx.MAX_DIFF]).range(ctx.DIVERGING).clamp(true);
}

function glFill(iso) {
  const ctx = glCtx, s = ctx.stats.get(iso);
  if (!s || s.few) return ctx.NO_DATA;
  const c = ctx.color(s.diff);
  return s.unsure ? d3.interpolateRgb(ctx.DIVERGING[1], c)(ctx.FADE) : c;
}

function glDrawControls() {
  const ctx = glCtx;
  d3.select("#gl-show").on("change", function () {
    d3.select("#gl-players").style("display", this.checked ? null : "none");
  });
  d3.select("#gl-zoom-in").on("click", () => glZoomBy(1.6));
  d3.select("#gl-zoom-out").on("click", () => glZoomBy(1 / 1.6));
  d3.select("#gl-reset").on("click", glReset);
  d3.select("#gl-year").attr("min", ctx.YEARS[0]).attr("max", ctx.YEARS[1]).property("value", ctx.year)
    .on("input", function () { glStop(); glSetYear(+this.value, true); });
  d3.select("#gl-play").on("click", function () {
    if (ctx.timer) { glStop(); return; }
    if (ctx.year >= ctx.YEARS[1]) glSetYear(ctx.YEARS[0], true);
    d3.select(this).text("❚❚").attr("title", "Pause").attr("aria-label", "Pause");
    ctx.timer = d3.interval(function () {
      if (ctx.year >= ctx.YEARS[1]) { glStop(); return; }
      glSetYear(ctx.year + 1, true);
    }, ctx.PLAY_STEP);
  });
}

function glStop() {
  if (glCtx.timer) { glCtx.timer.stop(); glCtx.timer = null; }
  d3.select("#gl-play").text("▶").attr("title", "Lecture").attr("aria-label", "Lecture");
}

function glDrawMap() {
  const ctx = glCtx;
  ctx.proj = d3.geoOrthographic().scale(ctx.R).translate([ctx.W - ctx.R - 10, ctx.H / 2])
    .rotate(ctx.ROTATE0).precision(0.3);
  ctx.path = d3.geoPath().projection(ctx.proj);
  const svg = d3.select("#gl-map").append("svg").attr("viewBox", `0 0 ${ctx.W} ${ctx.H}`)
    .attr("role", "img").attr("aria-label", "Globe : écart de victoires terre battue - dur par pays, top 10 de l'année");
  svg.append("pattern").attr("id", "gl-hatch").attr("width", 5).attr("height", 5)
    .attr("patternUnits", "userSpaceOnUse").attr("patternTransform", "rotate(45)")
    .append("line").attr("y2", 5).attr("stroke", "#555").attr("stroke-width", 1);
  svg.append("clipPath").attr("id", "gl-round").attr("clipPathUnits", "objectBoundingBox")
    .append("circle").attr("cx", 0.5).attr("cy", 0.5).attr("r", 0.5);
  ctx.gMap = svg.append("g").attr("id", "gl-mapG");
  ctx.sphere = ctx.gMap.append("path").datum({ type: "Sphere" }).attr("class", "gl-sphere");
  ctx.graticule = ctx.gMap.append("path").datum(d3.geoGraticule10()).attr("class", "gl-graticule");
  ctx.areas = ctx.gMap.append("g").attr("id", "gl-countries").selectAll("path")
    .data(ctx.countries).enter().append("path")
    .attr("class", "gl-country")
    .attr("fill", d => glFill(d.id))
    .on("mouseenter", (event, d) => glShowTooltip(event, glCountryTip(d)))
    .on("mousemove", glMoveTooltip).on("mouseleave", glHideTooltip);
  ctx.hatches = ctx.gMap.append("g").attr("id", "gl-hatches").selectAll("path")
    .data(ctx.countries.filter(d => ctx.stats.has(d.id) && ctx.stats.get(d.id).unsure))
    .enter().append("path").attr("class", "gl-hatch").attr("fill", "url(#gl-hatch)");
  ctx.border = ctx.gMap.append("path").datum(ctx.borders).attr("class", "gl-border");
  ctx.outline = ctx.gMap.append("path").datum({ type: "Sphere" }).attr("class", "gl-outline");
  ctx.gPlayers = svg.append("g").attr("id", "gl-players");
  svg.call(d3.drag().on("start", glStartDrag).on("drag", glDragging));
  ctx.zoom = d3.zoom().scaleExtent(ctx.ZOOM)
    .filter(event => event.type === "wheel" || event.type === "dblclick")
    .on("zoom", glZoomed);
  ctx.k = 1;
  svg.call(ctx.zoom);
  ctx.svg = svg;
  glRender();
}

function glStartDrag(event) {
  glCtx.drag = { x: event.x, y: event.y, rotate: glCtx.proj.rotate() };
}

function glDragging(event) {
  const ctx = glCtx;
  const k = 75 / ctx.proj.scale();
  const r = ctx.drag.rotate;
  const lambda = r[0] + (event.x - ctx.drag.x) * k;
  const phi = Math.max(-70, Math.min(70, r[1] - (event.y - ctx.drag.y) * k));
  ctx.proj.rotate([lambda, phi, 0]);
  glRender();
}

function glZoomed(event) {
  const ctx = glCtx, k = event.transform.k;
  const src = event.sourceEvent;
  if (src && k > ctx.k) {
    const ll = ctx.proj.invert(d3.pointer(src, ctx.svg.node()));
    if (ll && isFinite(ll[0]) && isFinite(ll[1])) {
      const r = ctx.proj.rotate(), f = 1 - ctx.k / k;
      const dLambda = ((-ll[0] - r[0] + 540) % 360) - 180;
      const phi = Math.max(-70, Math.min(70, r[1] + (-ll[1] - r[1]) * f));
      ctx.proj.rotate([r[0] + dLambda * f, phi, 0]);
    }
  }
  ctx.k = k;
  ctx.proj.scale(ctx.R * k);
  glRender();
}

function glZoomBy(f) {
  glCtx.svg.transition().duration(500).call(glCtx.zoom.scaleBy, f);
}
function glReset() {
  const ctx = glCtx, r0 = ctx.proj.rotate();
  ctx.svg.transition().duration(750).ease(d3.easeCubicInOut)
    .tween("rotate", () => t => { ctx.proj.rotate(d3.interpolate(r0, ctx.ROTATE0)(t)); glRender(); })
    .call(ctx.zoom.transform, d3.zoomIdentity);
}

function glRender() {
  const ctx = glCtx;
  ctx.sphere.attr("d", ctx.path);
  ctx.graticule.attr("d", ctx.path);
  ctx.areas.attr("d", ctx.path);
  ctx.hatches.attr("d", ctx.path);
  ctx.border.attr("d", ctx.path);
  ctx.outline.attr("d", ctx.path);
  glPlacePlayers(false);
}

function glSetYear(year, animate) {
  const ctx = glCtx;
  ctx.year = year;
  d3.select("#gl-year").property("value", year);
  d3.select("#gl-year-label").text(year);
  glPlacePlayers(animate);
}

function glVisible(lonlat) {
  const ctx = glCtx;
  const r = ctx.proj.rotate();
  return d3.geoDistance(lonlat, [-r[0], -r[1]]) < Math.PI / 2 - 0.05;
}

function glPlacePlayers(animate) {
  const ctx = glCtx;
  const players = (ctx.top10.get(ctx.year) || []).map(d => {
    const [ax, ay] = ctx.proj(d.anchor) || [0, 0];
    return { ...d, ax, ay, visible: glVisible(d.anchor) };
  });
  const nodes = players.filter(d => d.visible);
  nodes.forEach(function (d) {
    const prev = ctx.positions.get(d.id), a = d.rank * 2.4;
    d.x = prev ? prev[0] : d.ax + 8 * Math.cos(a);
    d.y = prev ? prev[1] : d.ay + 8 * Math.sin(a);
  });
  const sim = d3.forceSimulation(nodes)
    .force("x", d3.forceX(d => d.ax).strength(0.2))
    .force("y", d3.forceY(d => d.ay).strength(0.2))
    .force("collide", d3.forceCollide(ctx.COLLIDE))
    .stop();
  for (let i = 0; i < 80; i++) sim.tick();
  nodes.forEach(d => ctx.positions.set(d.id, [d.x, d.y]));
  const D = animate ? ctx.DURATION : 0;
  const R = ctx.PHOTO_R;
  const g = ctx.gPlayers.selectAll("g.gl-player").data(nodes, d => d.id)
    .join(enter => {
      const e = enter.append("g").attr("class", "gl-player").attr("opacity", 0)
        .property("__new", true)
        .attr("transform", d => `translate(${d.x},${d.y})`);
      const inner = e.append("g").attr("class", "gl-inner");
      inner.append("circle").attr("class", "gl-frame").attr("r", R + 1.5);
      inner.each(function (d) {
        const s = d3.select(this);
        if (d.photo) {
          s.append("image").attr("href", d.photo).attr("x", -R).attr("y", -R).attr("width", 2 * R).attr("height", 2 * R)
            .attr("preserveAspectRatio", "xMidYMin slice").attr("clip-path", "url(#gl-round)")
            .on("error", function () { d3.select(this).remove(); });
        }
        s.append("text").attr("class", "gl-initials").attr("dy", "0.35em").attr("text-anchor", "middle")
          .text(d.photo ? "" : d.name.split(" ").map(w => w[0]).join("").slice(0, 3));
      });
      inner.append("circle").attr("class", "gl-badge").attr("cx", R * 0.8).attr("cy", -R * 0.8).attr("r", 7);
      inner.append("text").attr("class", "gl-rank").attr("x", R * 0.8).attr("y", -R * 0.8).attr("dy", "0.35em")
        .attr("text-anchor", "middle");
      e.append("text").attr("class", "gl-name").attr("y", R + 11).attr("text-anchor", "middle");
      return e;
    }, update => update, exit => exit.transition("gl-year").duration(D / 3).attr("opacity", 0).remove())
    .on("mouseenter", function (event, d) {
      d3.select(this).raise().select(".gl-inner").transition("hover").duration(200).ease(d3.easeCubicOut)
        .attr("transform", `scale(${ctx.HOVER_SCALE})`);
      d3.select(this).select(".gl-name").transition("hover").duration(200).attr("y", R * ctx.HOVER_SCALE + 11);
      glShowTooltip(event, glPlayerTip(d));
    })
    .on("mousemove", glMoveTooltip)
    .on("mouseleave", function () {
      d3.select(this).select(".gl-inner").transition("hover").duration(200).attr("transform", "scale(1)");
      d3.select(this).select(".gl-name").transition("hover").duration(200).attr("y", R + 11);
      glHideTooltip();
    })
    .on("click", (event, d) => { if (window.addJoueur) window.addJoueur(d.id); });
  g.select(".gl-rank").text(d => d.rank);
  g.select(".gl-name").text(d => d.name.split(" ").slice(-1)[0]);
  g.transition("gl-year").ease(d3.easeExpInOut)
    .delay(function () { return this.__new ? D * 0.9 : D / 3; })
    .duration(function () { return this.__new ? D / 3 : D * 0.6; })
    .attr("opacity", 1).attr("transform", d => `translate(${d.x},${d.y})`)
    .on("end", function () { this.__new = false; });
}

function glDrawLegend() {
  const ctx = glCtx;
  const H = 150, W = 14, x0 = 24, y0 = 74, K = 1.4;
  const g = d3.select("#gl-map svg").append("g").attr("id", "gl-legend").attr("transform", `translate(${x0},${y0}) scale(${K})`);
  g.append("rect").attr("class", "gl-legend-bg").attr("x", -14).attr("y", -96).attr("width", 240).attr("height", H + 160);
  g.append("text").attr("class", "gl-legend-title").attr("y", -16).text("Surface préférentielle");
  const scale = d3.scaleLinear().domain([ctx.MAX_DIFF, -ctx.MAX_DIFF]).range([0, H]);
  g.selectAll("line").data(d3.range(0, H + 1)).enter().append("line")
    .attr("x1", 0).attr("x2", W).attr("y1", d => d).attr("y2", d => d)
    .attr("stroke-width", 1.5)
    .attr("stroke", d => ctx.color(scale.invert(d)));
  g.append("g").attr("transform", `translate(${W},0)`)
    .call(d3.axisRight(scale).tickValues([-ctx.MAX_DIFF, -6, 0, 6, ctx.MAX_DIFF])
      .tickFormat(v => (v === ctx.MAX_DIFF ? "≥ +12 %" : v === -ctx.MAX_DIFF ? "≤ −12 %" : glPts(v).replace(",0", ""))));
  const k = g.append("g").attr("transform", `translate(0,${H + 24})`);
  const swatch = (y, fill, hatch) => {
    k.append("rect").attr("y", y).attr("width", W).attr("height", W).attr("fill", fill).attr("stroke", "#999");
    if (hatch) k.append("rect").attr("y", y).attr("width", W).attr("height", W).attr("fill", "url(#gl-hatch)");
  };
  const note = (y, text) => k.append("text").attr("class", "gl-legend-note").attr("x", W + 6).attr("y", y).text(text);
  swatch(0, ctx.DIVERGING[1], true);
  note(11, "écart non significatif");
  swatch(22, ctx.NO_DATA, false);
  note(33, "pas assez de données");
}

function glCountryTip(f) {
  const s = glCtx.stats.get(f.id);
  if (!s || s.few) return `<b>${s ? s.country : f.properties.name}</b><br><span class="faint">pas assez de données</span>`;
  return `<b>${s.country}</b><div class="big">${glPts(s.diff)}</div>`;
}

function glPlayerTip(d) {
  const s = glCtx.stats.get(d.iso);
  return `<b>${d.name}</b><br>${d.rank === 1 ? "1er" : d.rank + "e"}${s ? `<br>${s.country}` : ""}`;
}

function glShowTooltip(event, html) {
  d3.select("#gl-tooltip").html(html).attr("hidden", null);
  glMoveTooltip(event);
}
function glMoveTooltip(event) {
  const tip = document.getElementById("gl-tooltip"), pad = 14;
  let x = event.clientX + pad, y = event.clientY + pad;
  if (x + tip.offsetWidth > window.innerWidth - 8) x = event.clientX - tip.offsetWidth - pad;
  if (y + tip.offsetHeight > window.innerHeight - 8) y = event.clientY - tip.offsetHeight - pad;
  d3.select(tip).style("left", x + "px").style("top", y + "px");
}
function glHideTooltip() {
  d3.select("#gl-tooltip").attr("hidden", true);
}
