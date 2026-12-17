// Tout le code de la vue est dans une fonction anonyme : ses variables (ctx, state...) ne gênent pas
// les scripts des autres onglets. Seule initJoueur() est exposée, appelée par createViz() (main.js).
(() => {
  // Onglet « Joueurs » : fiche d'un joueur, ou comparaison de deux ou trois joueurs, dans les mêmes vues.
  //  - cartes d'identité (elles servent de légende : couleur + forme de chaque joueur) ;
  //  - profil sur sept critères, en radar ou en barres alignées, face au joueur médian ;
  //  - frise de carrière : classement mois par mois, titres cumulés, victoires / défaites par saison,
  //    sur un même axe du temps (années, ou âge pour comparer des joueurs d'époques différentes) ;
  //  - adversaires les plus affrontés de chaque joueur (diagrammes « papillon »).
  // Données : web/data/atp_matches.csv, player_rankings.csv et player_photos.csv (prepare_data.py).
  //
  // Choix (détaillés dans report/notes.md) :
  // - 3 joueurs au plus ; chacun garde sa couleur et sa forme tant qu'il reste sélectionné (séance 2).
  // - Profil : axes du plus faible au meilleur des joueurs d'au moins MIN_MATCHES matchs ; comptes additionnés
  //   puis divisés ; intervalle de Wilson à 95 % (séance 4) ; valeur absente = pas de marque, jamais 0 ;
  //   peu de données : signalé dans l'infobulle (l'intervalle, plus large, le montre aussi).
  // - Frise : small multiples sur le même axe du temps (séance 3), temps -> espace (séance 5),
  //   étiquetage direct au bout des courbes plutôt qu'une légende (séance 4).
  // - Titres = finales gagnées (hors Coupe Davis) ; les finales gagnées par abandon ou forfait ne sont
  //   pas dans les données, le total peut donc être un peu sous-estimé.

  const ctx = {
    MIN_MATCHES: 200,          // groupe de référence du profil (bornes des axes, médiane)
    MIN_SHOW: 50,              // on peut afficher tout joueur d'au moins 50 matchs (même seuil que les photos)
    MAX_PLAYERS: 3,
    DEFAULT_NAMES: ["Roger Federer", "Rafael Nadal"],

    // minN : en dessous, valeur peu fiable (marqueur creux) ; minYear : minimum par saison dans la courbe au survol
    AXES: [
      { key: "hard",   label: "Dur",              title: "Victoires sur dur",          unit: "matchs",          minN: 20,  minYear: 5 },
      { key: "clay",   label: "Terre",            title: "Victoires sur terre battue", unit: "matchs",          minN: 20,  minYear: 5 },
      { key: "grass",  label: "Gazon",            title: "Victoires sur gazon",        unit: "matchs",          minN: 20,  minYear: 5 },
      { key: "serve",  label: "Service",          title: "Points gagnés au service",   unit: "points",          minN: 500, minYear: 200 },
      { key: "return", label: "Retour",           title: "Points gagnés au retour",    unit: "points",          minN: 500, minYear: 200 },
      { key: "bp",     label: "Balles de break",  title: "Balles de break sauvées",    unit: "balles de break", minN: 50,  minYear: 10 },
      { key: "top10",  label: "Contre le top 10", title: "Victoires contre un top 10", unit: "matchs",          minN: 20,  minYear: 3 },
    ],
    SURFACE_KEY: { Hard: "hard", Clay: "clay", Grass: "grass" },
    HAND: { R: "droitier", L: "gaucher" },
    MODES: [["radar", "Radar"], ["dots", "Barres alignées"]],
    X_MODES: [["date", "Années"], ["age", "Âge"]],

    // Une couleur ET une forme par joueur (palette catégorielle testée pour le daltonisme, séance 2)
    COLORS: ["#2a78d6", "#eb6834", "#1baf7a"],
    SYMBOLS: [d3.symbolCircle, d3.symbolSquare, d3.symbolTriangle],
    SYMBOL_CHARS: ["●", "■", "▲"],

    // Titres marqués sur l'escalier : Grand Chelem = triangle, Masters 1000 = petit point (forme + taille) ;
    // la couleur reste celle du joueur
    LEVELS: [
      { key: "slam",    label: "Grand Chelem", symbol: d3.symbolTriangle, size: 60 },
      { key: "masters", label: "Masters 1000", symbol: d3.symbolCircle,   size: 20 },
    ],
    LEVEL_KEY: { "Grand Chelem": "slam", "Masters 1000": "masters" },   // tout le reste : « other »

    // Profil (coordonnées du viewBox) : hauteur fixe, largeur ajustée à la colonne (fitProfile)
    W: 640, H: 500, PX_H: 390,
    RADAR: { cx: 320, cy: 258, R: 205, r0: 26 },   // aussi grand que la hauteur le permet (libellés compris)
    DOTS: { x0: 200, x1: 610, y0: 62, dy: 63 },

    // Frise de carrière, toute la largeur de l'onglet (y de début et de fin de chaque panneau)
    TL: { W: 1160, H: 694, left: 56, right: 120, rank: [24, 160], titles: [214, 344], bars: [404, 664] },   // un axe des années sous chaque graphique
    GAP_MONTHS: 4,      // repli sans player_rankings.csv : plus de 4 mois sans match, la courbe s'interrompt
    LABEL_GAP: 12,      // écart minimal entre deux étiquettes de fin de courbe

    // Adversaires : les N plus affrontés de chaque joueur
    RIV: { W: 380, N: 8, top: 34, row: 22, name: 112, mid: 250, half: 100 },

    // Animations (TD 5) : étapes successives, easeExpInOut, délai par élément
    STAGE: 600, T_FADE: 250, T_MOVE: 650, T_STAGGER: 45, T_BAR: 12,
  };

  const state = { mode: "radar", xMode: "date", selected: [] };   // selected : [{ id, slot }]

  const fr = d3.formatLocale({ decimal: ",", thousands: " ", grouping: [3], currency: ["", " €"] });
  const fmtInt = fr.format(",d");
  const pct = v => `${fr.format(".1f")(v * 100)} %`;   // espace insécable : « % » ne passe pas seul à la ligne
  const initials = name => name.split(" ").map(w => w[0]).join("").slice(0, 3);
  const rankText = r => (r === 1 ? "1er" : `${r}e`);
  const fmtDate = d3.timeFormat("%d/%m/%Y");
  const YEAR_MS = 365.25 * 864e5;
  const shortName = name => {   // « Alejandro Davidovich Fokina » -> « A. Davidovich Fokina »
    const w = name.split(" ");
    return w.length > 1 ? `${w[0][0]}. ${w.slice(1).join(" ")}` : name;
  };
  const color = d => ctx.COLORS[d.slot];

  function initJoueur() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      ctx.STAGE = 0; ctx.T_FADE = 0; ctx.T_MOVE = 0; ctx.T_STAGGER = 0; ctx.T_BAR = 0;
    }
    // Saison = 4 premiers caractères de tourney_id, lue avant d3.autoType, qui prend certains identifiants
    // (« 1991-33 ») pour des dates. d3.autoType transforme la colonne date (AAAA-MM-JJ) en objet Date.
    const parseRow = row => {
      const season = +row.tourney_id.slice(0, 4);
      return Object.assign(d3.autoType(row), { season });
    };
    // Photos et classements mensuels : facultatifs, l'onglet marche sans (classement lu alors dans les matchs).
    const photos = d3.csv("data/player_photos.csv").catch(() => []);
    const rankings = d3.csv("data/player_rankings.csv").catch(() => []);
    Promise.all([d3.csv("data/atp_matches.csv", parseRow), photos, rankings]).then(([rows, ph, rk]) => {
      ctx.photos = new Map(ph.map(d => [+d.player_id, d]));
      ctx.rankSeries = d3.group(rk.map(d => {
        const [y, m] = d.month.split("-").map(Number);
        return { id: +d.player_id, k: y * 12 + m - 1, date: new Date(y, m - 1, 15), rank: +d.rank };
      }), d => d.id);
      prepareData(rows);
      initControls();
      fitProfile();
      drawGrids();
      placeLegend();
      let resizeTimer;
      window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(redrawProfile, 150);
      });
      initTimeline();
      ctx.DEFAULT_NAMES.map(n => ctx.byName.get(n)).filter(Boolean).forEach(p => addPlayer(p.id, false));
      update();
    }).catch(console.log);
  }

  // ---------------------------------------------------------------------------
  // Données
  // ---------------------------------------------------------------------------

  // Intervalle de score de Wilson à 95 % pour une proportion k / n.
  function wilson(k, n) {
    if (!n) return null;
    const z = 1.96, p = k / n, d = 1 + z * z / n;
    const c = (p + z * z / (2 * n)) / d, m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [Math.max(0, c - m), Math.min(1, c + m)];
  }

  // Une passe sur les matchs (triés par date) : tout ce que l'onglet affiche, par joueur.
  function prepareData(rows) {
    const players = new Map();
    const get = (id, name) => {
      let p = players.get(id);
      if (!p) {
        p = { id, name, matches: 0, wins: 0, first: Infinity, last: -Infinity, stats: {}, years: {},
              opponents: new Map(), seasons: new Map(), ranks: [], titles: [], births: [],
              age: null, ht: null, hand: null, ioc: null };
        for (const a of ctx.AXES) { p.stats[a.key] = { k: 0, n: 0 }; p.years[a.key] = new Map(); }
        players.set(id, p);
      }
      return p;
    };
    const add = (p, key, year, k, n) => {
      const s = p.stats[key]; s.k += k; s.n += n;
      let y = p.years[key].get(year);
      if (!y) p.years[key].set(year, (y = { k: 0, n: 0 }));
      y.k += k; y.n += n;
    };

    for (const r of rows) {
      const year = r.season;
      for (const [me, op, won] of [["w", "l", 1], ["l", "w", 0]]) {
        const p = get(r[`${me}_id`], r[`${me}_name`]);
        p.matches += 1;
        p.wins += won;
        p.first = Math.min(p.first, year);
        p.last = Math.max(p.last, year);

        // Identité : dernière valeur connue (les matchs sont dans l'ordre chronologique).
        const age = r[`${me}_age`];
        if (age != null) { p.age = age; p.births.push(r.date - age * YEAR_MS); }
        if (r[`${me}_ht`] != null) p.ht = r[`${me}_ht`];
        if (r[`${me}_hand`]) p.hand = r[`${me}_hand`];
        if (r[`${me}_ioc`]) p.ioc = r[`${me}_ioc`];

        // Classement au moment du match (repli si player_rankings.csv manque).
        const rank = r[`${me}_rank`];
        if (rank != null) p.ranks.push({ date: r.date, rank });

        // Bilan de la saison.
        let s = p.seasons.get(year);
        if (!s) p.seasons.set(year, (s = { year, w: 0, l: 0 }));
        if (won) s.w += 1; else s.l += 1;

        // Bilan contre chaque adversaire.
        const oid = r[`${op}_id`];
        let o = p.opponents.get(oid);
        if (!o) p.opponents.set(oid, (o = { id: oid, name: r[`${op}_name`], w: 0, l: 0 }));
        if (won) o.w += 1; else o.l += 1;

        // Titres : finales gagnées, hors Coupe Davis (rencontres par équipes).
        if (won && r.round === "F" && r.level !== "Coupe Davis") {
          p.titles.push({ date: r.date, season: year, name: r.tournament, level: r.level,
                          key: ctx.LEVEL_KEY[r.level] || "other", rank, opp: r[`${op}_name`], score: r.score });
        }

        if (ctx.SURFACE_KEY[r.surface]) add(p, ctx.SURFACE_KEY[r.surface], year, won, 1);

        const oppRank = r[`${op}_rank`];
        if (oppRank != null && oppRank <= 10) add(p, "top10", year, won, 1);

        const svpt = r[`${me}_svpt`], w1 = r[`${me}_1st_won`], w2 = r[`${me}_2nd_won`];
        if (svpt > 0 && w1 != null && w2 != null) add(p, "serve", year, w1 + w2, svpt);

        // Points gagnés au retour = points de service de l'adversaire qu'il a perdus.
        const osv = r[`${op}_svpt`], o1 = r[`${op}_1st_won`], o2 = r[`${op}_2nd_won`];
        if (osv > 0 && o1 != null && o2 != null) add(p, "return", year, osv - o1 - o2, osv);

        const faced = r[`${me}_bp_faced`], saved = r[`${me}_bp_saved`];
        if (faced > 0 && saved != null) add(p, "bp", year, saved, faced);
      }
    }

    for (const p of players.values()) {
      p.val = {};
      for (const a of ctx.AXES) {
        const { k, n } = p.stats[a.key];
        p.val[a.key] = n > 0 ? { v: k / n, k, n, ci: wilson(k, n), low: n < a.minN } : null;
      }
      // Date de naissance estimée (âge au match, au dixième d'année près) : sert à l'axe « âge »
      p.birth = p.births.length ? new Date(d3.median(p.births)) : null;
      delete p.births;
    }

    ctx.players = players;
    ctx.pool = [...players.values()].filter(p => p.matches >= ctx.MIN_MATCHES);
    // Joueurs qu'on peut afficher : plus large que le groupe de référence (un joueur récent, comme
    // Jack Draper, 10e en 2025 avec 164 matchs, a sa fiche ; ses intervalles de confiance sont plus larges)
    ctx.shown = [...players.values()].filter(p => p.matches >= ctx.MIN_SHOW);
    ctx.byName = new Map(ctx.shown.map(p => [p.name, p]));
    ctx.poolIds = new Set(ctx.shown.map(p => p.id));

    // Bornes de chaque axe du profil : du plus faible au meilleur du groupe (valeurs fiables seulement).
    ctx.dom = {};
    for (const a of ctx.AXES) {
      const vals = ctx.pool.map(p => p.val[a.key]).filter(d => d && !d.low).map(d => d.v);
      ctx.dom[a.key] = { min: d3.min(vals), max: d3.max(vals), median: d3.median(vals) };
    }
  }

  // Classement mensuel (player_rankings.csv : meilleur classement ATP publié dans le mois), daté du 15.
  // Coupure seulement si un mois manque (joueur non classé). Sans ce fichier : meilleur rang du mois lu
  // dans les matchs, coupure après GAP_MONTHS mois sans match.
  function monthlyRanks(p) {
    if (p.monthly) return p.monthly;
    let series = ctx.rankSeries.get(p.id), maxGap = 1;
    if (!series) {
      maxGap = ctx.GAP_MONTHS;
      series = d3.rollups(p.ranks, v => d3.min(v, d => d.rank), d => d.date.getFullYear() * 12 + d.date.getMonth())
        .sort((a, b) => a[0] - b[0])
        .map(([k, rank]) => ({ k, rank, date: new Date(Math.floor(k / 12), k % 12, 15) }));
    }
    const pts = [];
    series.forEach((d, i) => {
      if (i && d.k - series[i - 1].k > maxGap) pts.push({ rank: null, date: null });
      pts.push(d);
    });
    return (p.monthly = pts);
  }

  // Les adversaires les plus affrontés ; à égalité, celui contre qui il a le plus gagné d'abord.
  function rivals(p) {
    return [...p.opponents.values()]
      .sort((a, b) => d3.descending(a.w + a.l, b.w + b.l) || d3.descending(a.w, b.w))
      .slice(0, ctx.RIV.N);
  }

  // Position 0–1 sur un axe du profil (bornée : une valeur peu fiable peut sortir du groupe).
  function norm(key, v) {
    const { min, max } = ctx.dom[key];
    return Math.max(0, Math.min(1, (v - min) / (max - min)));
  }

  // ---------------------------------------------------------------------------
  // Sélection : recherche, ajout, retrait, bascules
  // ---------------------------------------------------------------------------

  function initControls() {
    d3.select("#jo-list").selectAll("option")
      .data(ctx.shown.slice().sort((a, b) => d3.ascending(a.name, b.name)))
      .join("option")
      .attr("value", d => d.name);

    // Ajout dès qu'un nom de la liste est choisi, ou avec Entrée.
    const input = d3.select("#jo-input");
    const tryAdd = () => {
      const name = input.property("value").trim();
      const p = ctx.byName.get(name);
      if (p) { addPlayer(p.id); input.property("value", ""); }
      else if (name) message("Joueur introuvable dans la liste.");
    };
    input.on("change", tryAdd)
      .on("keydown", e => { if (e.key === "Enter") tryAdd(); })
      .on("input", () => message(""));

    d3.select("#jo-mode").selectAll("button").data(ctx.MODES).join("button")
      .text(d => d[1])
      .classed("on", d => d[0] === state.mode)
      .on("click", (e, d) => setMode(d[0]));
    d3.select("#jo-xmode").selectAll("button").data(ctx.X_MODES).join("button")
      .text(d => d[1])
      .classed("on", d => d[0] === state.xMode)
      .on("click", (e, d) => setXMode(d[0]));
  }

  function message(text) { d3.select("#jo-message").text(text); }

  function addPlayer(id, redraw = true) {
    message("");
    if (state.selected.some(s => s.id === id)) return;
    if (state.selected.length >= ctx.MAX_PLAYERS) {
      message(`${ctx.MAX_PLAYERS} joueurs au maximum : retirez-en un d'abord.`);
      return;
    }
    // Un joueur prend le premier emplacement de couleur libre et le garde.
    const used = new Set(state.selected.map(s => s.slot));
    state.selected.push({ id, slot: ctx.COLORS.findIndex((_, i) => !used.has(i)) });
    if (redraw) update();
  }

  function removePlayer(id) {
    state.selected = state.selected.filter(s => s.id !== id);
    message("");
    update();
  }

  // Tout ce qui dépend de la sélection
  function update() {
    hideTooltip();
    const sel = state.selected.map(s => ({ ...s, p: ctx.players.get(s.id) }));
    drawCards(sel);
    drawProfile(sel);
    drawTimeline(sel, "draw");
    drawRivals(sel);
    svSetPlayers(sel.map(s => ({ name: s.p.name, color: color(s) })));   // courts de service (services.js)
  }

  // ---------------------------------------------------------------------------
  // Cartes d'identité : une par joueur ; elles servent de légende (couleur + forme) pour tout l'onglet
  // ---------------------------------------------------------------------------

  function drawCards(sel) {
    d3.select("#jo-empty").attr("hidden", sel.length ? true : null);
    d3.select("#jo-cards").selectAll("div.card").data(sel, d => d.id)
      .join(enter => {
        const c = enter.append("div").attr("class", "card");
        c.append("div").attr("class", "photo").attr("role", "img");
        const who = c.append("div").attr("class", "who");
        who.append("div").attr("class", "name");
        who.append("p").attr("class", "facts");
        c.append("button").attr("type", "button").attr("class", "remove").text("×");
        return c;
      })
      .style("border-left-color", color)
      .each(function (d) {
        const card = d3.select(this), p = d.p;
        // Photo de Wikimedia Commons (auteur et licence au survol) ; sinon les initiales.
        const box = card.select(".photo").attr("aria-label", `Photo de ${p.name}`);
        const ph = ctx.photos.get(p.id);
        if (box.attr("data-id") !== String(p.id)) {
          box.attr("data-id", p.id).text("");
          if (ph) {
            box.append("img")
              .attr("src", ph.photo).attr("alt", p.name)
              .attr("title", `Photo : ${ph.author || "auteur inconnu"} (${ph.licence}), Wikimedia Commons`)
              .on("error", () => box.text(initials(p.name)));   // photo absente du dossier
          } else {
            box.text(initials(p.name));
          }
        }
        card.select(".name").html("")
          .call(n => n.append("span").attr("class", "symbol").style("color", color(d)).text(ctx.SYMBOL_CHARS[d.slot]))
          .call(n => n.append("span").text(p.name));
        card.select(".facts").text([p.ioc, ctx.HAND[p.hand]].filter(Boolean).join(" · "));
        card.select(".remove").attr("aria-label", `Retirer ${p.name}`).on("click", () => removePlayer(p.id));
      });
  }

  // ---------------------------------------------------------------------------
  // Profil sur sept critères : radar ou barres alignées (une couleur et une forme par joueur)
  // ---------------------------------------------------------------------------

  const angle = i => (i * 2 * Math.PI) / ctx.AXES.length;
  const radius = t => ctx.RADAR.r0 + t * (ctx.RADAR.R - ctx.RADAR.r0);
  const radarXY = (i, t) => [
    ctx.RADAR.cx + radius(t) * Math.sin(angle(i)),
    ctx.RADAR.cy - radius(t) * Math.cos(angle(i)),
  ];
  const xDots = d3.scaleLinear().domain([0, 1]).range([ctx.DOTS.x0, ctx.DOTS.x1]);
  const rowY = i => ctx.DOTS.y0 + i * ctx.DOTS.dy;
  // Décalage vertical des joueurs sur une même ligne (mode barres), pour que les intervalles ne se recouvrent pas.
  const offset = d => (state.selected.findIndex(s => s.id === d.id) - (state.selected.length - 1) / 2) * 9;

  function markXY(d, mode) {
    const t = norm(d.axis.key, ctx.players.get(d.id).val[d.axis.key].v);
    return mode === "radar" ? radarXY(d.i, t) : [xDots(t), rowY(d.i) + offset(d)];
  }

  function drawGrids() {
    const svg = d3.select("#jo-chart").html("").append("svg")
      .attr("viewBox", `0 0 ${ctx.W} ${ctx.H}`)
      .attr("role", "img")
      .attr("aria-label", "Profil des joueurs sélectionnés sur sept critères");

    ctx.gRadar = svg.append("g");
    ctx.gDots = svg.append("g").attr("opacity", 0).attr("pointer-events", "none");
    ctx.gPolys = svg.append("g");
    ctx.gCIs = svg.append("g").attr("opacity", 0).attr("pointer-events", "none");
    ctx.gMarks = svg.append("g");

    // Radar : trois anneaux (min, milieu, max du groupe), rayons, libellés, joueur médian.
    const ring = t => ctx.AXES.map((_, i) => radarXY(i, t));
    ctx.gRadar.selectAll("polygon.ring").data([0, 0.5, 1]).join("polygon")
      .attr("class", "ring")
      .attr("points", t => ring(t).join(" "));
    ctx.gRadar.selectAll("line.spoke").data(ctx.AXES).join("line")
      .attr("class", "spoke")
      .attr("x1", (_, i) => radarXY(i, 0)[0]).attr("y1", (_, i) => radarXY(i, 0)[1])
      .attr("x2", (_, i) => radarXY(i, 1)[0]).attr("y2", (_, i) => radarXY(i, 1)[1]);
    ctx.gRadar.append("polygon")
      .attr("class", "median")
      .attr("points", ctx.AXES.map((a, i) => radarXY(i, norm(a.key, ctx.dom[a.key].median))).join(" "));

    const labels = ctx.gRadar.selectAll("g.axis-label").data(ctx.AXES).join("g")
      .attr("class", "axis-label")
      .attr("transform", (_, i) => {
        const [x, y] = radarXY(i, 1);
        return `translate(${x + Math.sin(angle(i)) * 18},${y - Math.cos(angle(i)) * 18})`;
      })
      .attr("text-anchor", (_, i) => {
        const s = Math.sin(angle(i));
        return Math.abs(s) < 0.2 ? "middle" : s > 0 ? "start" : "end";
      });
    const below = i => Math.cos(angle(i)) < -0.5;   // libellés du bas : texte sous le point
    labels.append("text").attr("class", "label").attr("dy", (_, i) => below(i) ? "0.8em" : "-0.2em")
      .text(a => a.label);
    labels.append("text").attr("class", "range").attr("dy", (_, i) => below(i) ? "2em" : "1em")
      .text(a => `${pct(ctx.dom[a.key].min)} – ${pct(ctx.dom[a.key].max)}`);

    // Barres alignées : une ligne par critère, graduée en % réels (min, médiane, max du groupe).
    const rows = ctx.gDots.selectAll("g.row").data(ctx.AXES).join("g")
      .attr("class", "row")
      .attr("transform", (_, i) => `translate(0,${rowY(i)})`);
    rows.append("line").attr("class", "track").attr("x1", ctx.DOTS.x0).attr("x2", ctx.DOTS.x1);
    rows.append("text").attr("class", "label").attr("x", ctx.DOTS.x0 - 14).attr("dy", "0.32em")
      .attr("text-anchor", "end").text(a => a.title);
    rows.selectAll("g.tick")
      .data(a => [
        { t: 0, v: ctx.dom[a.key].min, median: false },
        { t: norm(a.key, ctx.dom[a.key].median), v: ctx.dom[a.key].median, median: true },
        { t: 1, v: ctx.dom[a.key].max, median: false },
      ])
      .join("g")
      .attr("class", "tick")
      .classed("median-tick", d => d.median)
      .attr("transform", d => `translate(${xDots(d.t)},0)`)
      .call(g => g.append("line").attr("y1", -7).attr("y2", 7))
      .call(g => g.append("text").attr("y", 26).attr("text-anchor", "middle").text(d => pct(d.v)));
  }

  function drawProfile(sel) {
    // Polygones du radar : remplis seulement si tous les axes existent, sinon contour interrompu.
    ctx.gPolys.selectAll("path").data(sel, d => d.id).join("path")
      .attr("class", "poly")
      .attr("fill", color).attr("stroke", color)
      .classed("partial", d => ctx.AXES.some(a => !d.p.val[a.key]))
      .attr("d", d => {
        const pts = ctx.AXES.map((a, i) => (d.p.val[a.key] ? radarXY(i, norm(a.key, d.p.val[a.key].v)) : null));
        if (pts.every(Boolean)) return `M${pts.join("L")}Z`;
        return pts.map((pt, i) => {
          const next = pts[(i + 1) % pts.length];
          return pt && next ? `M${pt}L${next}` : "";
        }).join("");
      });

    // Un marqueur par joueur et par axe disponible : le même élément dans les deux modes.
    const marks = sel.flatMap(s => ctx.AXES.map((axis, i) => ({ key: `${s.id}-${axis.key}`, id: s.id, slot: s.slot, axis, i }))
      .filter(d => ctx.players.get(d.id).val[d.axis.key]));

    // Intervalles de confiance (mode barres).
    ctx.gCIs.selectAll("g.ci").data(marks, d => d.key).join(enter => {
        const g = enter.append("g").attr("class", "ci");
        g.append("line").attr("class", "ci-line");
        g.append("line").attr("class", "cap lo").attr("y1", -4).attr("y2", 4);
        g.append("line").attr("class", "cap hi").attr("y1", -4).attr("y2", 4);
        return g;
      })
      .attr("stroke", color)
      .attr("transform", d => `translate(0,${rowY(d.i) + offset(d)})`)
      .each(function (d) {
        const [lo, hi] = ctx.players.get(d.id).val[d.axis.key].ci.map(v => xDots(norm(d.axis.key, v)));
        const g = d3.select(this);
        g.select(".ci-line").attr("x1", lo).attr("x2", hi);
        g.select(".lo").attr("x1", lo).attr("x2", lo);
        g.select(".hi").attr("x1", hi).attr("x2", hi);
      });

    ctx.gMarks.selectAll("g.mark").data(marks, d => d.key).join(enter => {
        const g = enter.append("g").attr("class", "mark");
        g.append("circle").attr("class", "hit").attr("r", 12);
        g.append("path").attr("class", "symbol");
        return g;
      })
      .attr("transform", d => `translate(${markXY(d, state.mode)})`)
      .on("pointerenter", showMarkTooltip)
      .on("pointermove", moveTooltip)
      .on("pointerleave", hideTooltip)
      .select("path.symbol")
      .attr("d", d => d3.symbol(ctx.SYMBOLS[d.slot], 70)())
      .attr("stroke", color)
      .attr("fill", color);
  }

  // Bascule radar ↔ barres alignées, en trois étapes (séance 5) :
  // 1. la grille de départ s'efface, 2. les marqueurs glissent, 3. la nouvelle grille apparaît.
  // Légende du profil alignée à gauche sur le libellé « contre un top 10 » (le plus à gauche dans les deux modes)
  // Le viewBox prend les proportions de la colonne : les barres vont des cartes jusqu'au bord droit,
  // le radar (rond) reste centré à la taille que permet la hauteur.
  function fitProfile() {
    const w = document.getElementById("jo-chart").clientWidth;
    ctx.W = w ? Math.max(640, Math.round(ctx.H * w / ctx.PX_H)) : 640;
    ctx.RADAR.cx = ctx.W / 2;
    ctx.DOTS.x0 = 160;                 // les libellés des barres partent du bord gauche
    ctx.DOTS.x1 = ctx.W - 30;          // place pour la graduation du maximum
    xDots.range([ctx.DOTS.x0, ctx.DOTS.x1]);
  }

  // Après un redimensionnement : on redessine le profil dans le mode en cours, sans animation
  function redrawProfile() {
    if (!ctx.gRadar) return;
    fitProfile();
    drawGrids();
    const dots = state.mode === "dots";
    [ctx.gRadar, ctx.gPolys].forEach(g => g.attr("opacity", dots ? 0 : 1).attr("pointer-events", dots ? "none" : null));
    ctx.gDots.attr("opacity", dots ? 1 : 0).attr("pointer-events", dots ? null : "none");
    ctx.gCIs.attr("opacity", dots ? 1 : 0);
    drawProfile(state.selected.map(s => ({ ...s, p: ctx.players.get(s.id) })));
    placeLegend();
  }

  function placeLegend() {
    const g = state.mode === "dots" ? ctx.gDots.selectAll("g.row") : ctx.gRadar.selectAll("g.axis-label");
    const label = g.filter(a => a.key === "top10").select("text.label").node();
    const chart = document.getElementById("jo-chart");
    if (!label || !chart) return;
    const left = label.getBoundingClientRect().left - chart.getBoundingClientRect().left;
    d3.select("#view-joueur .layout .legend").style("margin-left", `${Math.max(0, Math.round(left)) + 12}px`);
  }

  function setMode(mode) {
    if (mode === state.mode) return;
    state.mode = mode;
    d3.select("#jo-mode").selectAll("button").classed("on", d => d[0] === mode);
    d3.select("#jo-key-ci").attr("hidden", mode === "dots" ? null : true);
    placeLegend();
    hideTooltip();

    const toDots = mode === "dots";
    const out = toDots ? [ctx.gRadar, ctx.gPolys] : [ctx.gDots, ctx.gCIs];
    const into = toDots ? [ctx.gDots, ctx.gCIs] : [ctx.gRadar, ctx.gPolys];
    const moveEnd = ctx.T_FADE + ctx.T_MOVE + ctx.T_STAGGER * ctx.AXES.length;

    out.forEach(g => g.attr("pointer-events", "none")
      .transition("mode").duration(ctx.T_FADE).attr("opacity", 0));
    ctx.gMarks.selectAll("g.mark")
      .transition("mode").delay(d => ctx.T_FADE + d.i * ctx.T_STAGGER).duration(ctx.T_MOVE).ease(d3.easeCubicInOut)
      .attr("transform", d => `translate(${markXY(d, mode)})`);
    into.forEach(g => g.attr("pointer-events", g === ctx.gCIs ? "none" : null)
      .transition("mode").delay(moveEnd).duration(ctx.T_FADE).attr("opacity", 1));
  }

  // ---------------------------------------------------------------------------
  // Frise de carrière, trois panneaux sur le même axe du temps (small multiples, séance 3 ;
  // temps -> espace, séance 5). Style des TD : axes D3 par défaut, police sans-serif 10 px (TD 5),
  // lignes de repère #DDD et titres d'axe tournés (TD 2), étapes successives avec easeExpInOut (TD 5).
  //  1. classement mois par mois, courbe lissée, une par joueur ;
  //  2. titres cumulés, ligne en escalier par joueur (séance 5 ; cumul du TD 3), Grands Chelems en triangles ;
  //  3. victoires (en haut) et défaites (en bas) par saison, une rangée par joueur, mêmes échelles.
  // Axe du temps en années, ou en âge pour comparer des joueurs d'époques différentes.
  // ---------------------------------------------------------------------------

  function initTimeline() {
    const T = ctx.TL;
    const svg = d3.select("#jo-timeline").append("svg")
      .attr("viewBox", `0 0 ${T.W} ${T.H}`)
      .attr("role", "img")
      .attr("aria-label", "Classement, titres et bilan par saison des joueurs sélectionnés");

    // Un <g> pour le fond (repères, axes, libellés), puis un par série (TD 2)
    const bkg = svg.append("g").attr("id", "jo-tl-bkg");
    const tl = ctx.tl = {
      refs: bkg.append("g").attr("class", "tl-refs"),
      yRank: bkg.append("g").attr("transform", `translate(${T.left},0)`),
      yTitles: bkg.append("g").attr("transform", `translate(${T.left},0)`),
      // un axe des années sous chacun des trois graphiques
      // même écart entre la fin de l'axe vertical et l'axe des années que sous les victoires / défaites (8)
      xAxes: [[T.rank, 8], [T.titles, 8], [T.bars, 4]].map(([r, gap]) => bkg.append("g").attr("transform", `translate(0,${r[1] + gap})`)),
      rows: svg.append("g").attr("id", "jo-tl-bars"),
      ranks: svg.append("g").attr("id", "jo-tl-ranks"),
      best: svg.append("g").attr("id", "jo-tl-best"),
      steps: svg.append("g").attr("id", "jo-tl-steps"),
      marks: svg.append("g").attr("id", "jo-tl-titles"),
      labels: svg.append("g").attr("id", "jo-tl-labels"),
    };
    tl.x = d3.scaleTime().range([T.left, T.W - T.right]);       // axe « années »
    tl.xa = d3.scaleLinear().range([T.left, T.W - T.right]);    // axe « âge »
    tl.yR = d3.scaleLog().range([T.rank[0], T.rank[1]]);       // 1er en haut
    tl.yT = d3.scaleLinear().range([T.titles[1], T.titles[0]]);

    // Titres d'axe tournés, comme au TD 2
    [["Classement", T.rank], ["Titres", T.titles], ["Victoires / défaites", T.bars]].forEach(([label, r]) => {
      bkg.append("text").attr("class", "axisLb")
        .attr("transform", `rotate(-90) translate(-${(r[0] + r[1]) / 2},11)`)
        .text(label);
    });

    // Légendes sous leur graphique, premier symbole centré sur l'axe des ordonnées ;
    // la forme dit ce qui est marqué, la couleur reste celle du joueur
    const legend = (y, items) => {
      const g = bkg.append("g").attr("transform", `translate(${T.left},${y})`);
      let x = 0;
      items.forEach(it => {
        g.append("path").attr("transform", `translate(${x},0)`).attr("fill", "#444").attr("d", d3.symbol(it.symbol, it.size)());
        const t = g.append("text").attr("class", "tl-keytxt").attr("x", x + 9).attr("dy", "0.35em").text(it.label);
        x += 9 + t.node().getComputedTextLength() + 18;
      });
    };
    legend(T.rank[1] + 34, [{ symbol: d3.symbolStar, size: 60, label: "Meilleur classement" }]);
    legend(T.titles[1] + 34, ctx.LEVELS);
  }

  // Position horizontale d'une date pour un joueur : la date elle-même, ou son âge à cette date.
  function xOf(p, date) {
    const tl = ctx.tl;
    return state.xMode === "age" && p.birth ? tl.xa((date - p.birth) / YEAR_MS) : tl.x(date);
  }

  // Écarte verticalement des étiquettes trop proches (étiquetage direct, séance 4).
  function spread(labels, top, bottom) {
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + ctx.LABEL_GAP);
    const over = labels.length ? labels[labels.length - 1].y - bottom : 0;
    if (over > 0) labels.forEach(d => { d.y = Math.max(top, d.y - over); });
    return labels;
  }

  // how = « draw » (sélection changée : on redessine en étapes) ou « move » (axe changé : tout glisse)
  function drawTimeline(sel, how) {
    const T = ctx.TL, tl = ctx.tl, D = ctx.STAGE;
    d3.select("#jo-career").attr("hidden", sel.length ? null : true);
    if (!sel.length) return;
    const ageMode = state.xMode === "age" && sel.every(d => d.p.birth);

    // --- Échelles -------------------------------------------------------------
    tl.x.domain([new Date(d3.min(sel, d => d.p.first), 0, 1), new Date(d3.max(sel, d => d.p.last) + 1, 0, 1)]);
    if (ageMode) {
      const ages = sel.flatMap(d => [new Date(d.p.first, 0, 1), new Date(d.p.last + 1, 0, 1)]
        .map(date => (date - d.p.birth) / YEAR_MS));
      tl.xa.domain([Math.floor(d3.min(ages)), Math.ceil(d3.max(ages))]);
    }
    const series = sel.map(d => ({ ...d, ranks: monthlyRanks(d.p) }));
    const worst = d3.max(series, s => d3.max(s.ranks, d => d.rank)) || 10;
    const bottom = Math.pow(10, Math.ceil(Math.log10(Math.max(10, worst))));
    tl.yR.domain([1, bottom]);
    tl.yT.domain([0, Math.max(5, d3.max(sel, d => d.p.titles.length))]).nice();

    // --- Axes et repères (TD 5 : axes D3 par défaut) ----------------------------
    const t1 = d3.transition("tl-axes").duration(D).ease(d3.easeExpInOut);
    if (ageMode) {
      const span = tl.xa.domain()[1] - tl.xa.domain()[0];
      const axis = d3.axisBottom(tl.xa).ticks(span / (span > 25 ? 5 : span > 12 ? 2 : 1)).tickFormat(a => `${a} ans`);
      tl.xAxes.forEach(g => g.transition(t1).call(axis));
    } else {
      const span = tl.x.domain()[1].getFullYear() - tl.x.domain()[0].getFullYear();
      const axis = d3.axisBottom(tl.x).ticks(d3.timeYear.every(span > 25 ? 5 : span > 12 ? 2 : 1));
      tl.xAxes.forEach(g => g.transition(t1).call(axis));
    }
    const rankTicks = [1, 10, 100, 1000, 10000].filter(v => v <= bottom);
    tl.yRank.transition(t1).call(d3.axisLeft(tl.yR).tickValues(rankTicks).tickFormat(rankText));
    tl.yTitles.transition(t1).call(d3.axisLeft(tl.yT).ticks(4));
    // repères gris clair aux rangs 1, 10, 100... (comme les lignes 1 Msun / 1 MJup du TD 2)
    tl.refs.selectAll("line").data(rankTicks).join("line")
      .attr("x1", T.left).attr("x2", T.W - T.right)
      .transition(t1).attr("y1", d => tl.yR(d)).attr("y2", d => tl.yR(d));

    // Chemins : tracés de gauche à droite (sélection changée) ou déplacés (axe changé)
    const setPath = (sel, delay) => {
      if (how === "move") sel.transition("tl-move").duration(D).ease(d3.easeExpInOut).attr("d", d => d.path);
      else sel.each(function (d) { drawAlong(d3.select(this), d.path, delay, D); });
    };

    // --- 1. Classement --------------------------------------------------------------
    const rankLine = p => d3.line().defined(d => d.rank != null).curve(d3.curveMonotoneX)
      .x(d => xOf(p, d.date)).y(d => tl.yR(d.rank));
    tl.ranks.selectAll("path").data(series.map(s => ({ ...s, path: rankLine(s.p)(s.ranks) })), d => d.id)
      .join("path").attr("class", "tl-line").attr("stroke", color)
      .call(setPath, D);

    // Meilleur classement : une étoile la première fois qu'il est atteint, le rang écrit au-dessus
    const bests = series.map(s => {
      const known = s.ranks.filter(d => d.rank != null);
      if (!known.length) return null;
      const r = d3.min(known, d => d.rank);
      return { ...s, best: known.find(d => d.rank === r) };
    }).filter(Boolean);
    const bestAt = d => `translate(${xOf(d.p, d.best.date)},${tl.yR(d.best.rank)})`;
    const stars = tl.best.selectAll("g.tl-best").data(bests, d => d.id)
      .join(enter => {
        const g = enter.append("g").attr("class", "tl-best");
        g.append("path").attr("d", d3.symbol(d3.symbolStar, 90)());
        g.append("text").attr("class", "tl-best-lb").attr("y", -9);
        return g;
      });
    stars.select("path").attr("fill", color);
    stars.select("text").attr("fill", color).text(d => rankText(d.best.rank));
    if (how === "move") {
      stars.transition("tl-move").duration(D).ease(d3.easeExpInOut).attr("transform", bestAt);
    } else {
      stars.attr("transform", bestAt).attr("opacity", 0)
        .transition("tl-best").delay(2 * D).duration(D / 2).attr("opacity", 1);
    }

    // --- 2. Titres cumulés en escalier ------------------------------------------------
    const stepLine = p => d3.line().curve(d3.curveStepAfter).x(d => xOf(p, d.date)).y(d => tl.yT(d.n));
    const steps = sel.map(s => {
      const pts = [{ date: new Date(s.p.first, 0, 1), n: 0 }]
        .concat(s.p.titles.map((d, i) => ({ date: d.date, n: i + 1 })))
        .concat([{ date: new Date(s.p.last + 1, 0, 1), n: s.p.titles.length }]);
      return { ...s, path: stepLine(s.p)(pts) };
    });
    tl.steps.selectAll("path").data(steps, d => d.id)
      .join("path").attr("class", "tl-line").attr("stroke", color)
      .call(setPath, 2 * D);

    // Grands Chelems (triangles) et Masters 1000 (petits points) marqués sur leur marche
    const shape = Object.fromEntries(ctx.LEVELS.map(l => [l.key, d3.symbol(l.symbol, l.size)()]));
    const at = d => `translate(${xOf(d.p, d.date)},${tl.yT(d.n)})`;
    const marks = sel.flatMap(s => s.p.titles.map((d, i) => ({ ...d, n: i + 1, id: s.id, slot: s.slot, p: s.p }))
      .filter(d => d.key !== "other"));
    const m = tl.marks.selectAll("path").data(marks, d => `${d.id}-${+d.date}-${d.name}`)
      .join("path")
      .attr("class", "tl-title")
      .attr("d", d => shape[d.key])
      .attr("fill", color)
      .on("pointerenter", (e, d) => showTip(e, titleTip(d)))
      .on("pointermove", moveTooltip)
      .on("pointerleave", hideTooltip);
    if (how === "move") {
      m.transition("tl-move").duration(D).ease(d3.easeExpInOut).attr("transform", at);
    } else {
      m.attr("transform", at).attr("opacity", 0)
        .transition("tl-marks").delay(d => 2 * D + (xOf(d.p, d.date) - T.left) / (T.W - T.left - T.right) * D)
        .duration(D / 4).attr("opacity", 1);
    }

    // Étiquettes au bout des courbes (étiquetage direct, séance 4) : nom au bout du classement,
    // nombre de titres au bout de l'escalier
    const endX = s => xOf(s.p, new Date(s.p.last + 1, 0, 1)) + 6;
    const rankEnds = spread(series.map(s => {
      const known = s.ranks.filter(d => d.rank != null);
      const last = known[known.length - 1];
      return { ...s, kind: "rank", x: last ? xOf(s.p, last.date) + 6 : T.left, y: last ? tl.yR(last.rank) : T.rank[0],
               text: shortName(s.p.name) };
    }), T.rank[0], T.rank[1]);
    const titleEnds = spread(sel.map(s => ({ ...s, kind: "titles", x: endX(s), y: tl.yT(s.p.titles.length),
      text: `${fmtInt(s.p.titles.length)} titre${s.p.titles.length > 1 ? "s" : ""}` })), T.titles[0], T.titles[1]);
    tl.labels.selectAll("text").data(rankEnds.concat(titleEnds), d => d.kind + d.id)
      .join("text")
      .attr("class", "tl-end")
      .attr("fill", color)
      .attr("dy", "0.35em")
      .text(d => d.text)
      .call(t => { if (how !== "move") t.attr("x", d => d.x).attr("y", d => d.y).attr("opacity", 0); })
      .transition("tl-labels").delay(how === "move" ? 0 : 3 * D).duration(D / 2).ease(d3.easeExpInOut)
      .attr("x", d => d.x).attr("y", d => d.y).attr("opacity", 1);

    // --- 3. Victoires / défaites par saison : une rangée par joueur, mêmes échelles (small multiples)
    const n = sel.length, rowH = (T.bars[1] - T.bars[0]) / n;
    // même nombre de pixels par match en haut (victoires) et en bas (défaites) ; chaque côté va jusqu'à son
    // maximum, pour ne pas laisser de place vide sous la ligne 0 (il y a bien moins de défaites que de victoires)
    const maxW = d3.max(sel, s => d3.max([...s.p.seasons.values()], d => d.w)) || 1;
    const maxL = d3.max(sel, s => d3.max([...s.p.seasons.values()], d => d.l)) || 1;
    const yB = d3.scaleLinear().domain([-maxL, maxW]).range([rowH - 4, 4]);
    const rows = tl.rows.selectAll("g.tl-row").data(sel, d => d.id)
      .join(enter => {
        const g = enter.append("g").attr("class", "tl-row");
        g.append("g").attr("class", "tl-yaxis").attr("transform", `translate(${T.left},0)`);
        g.append("line").attr("class", "tl-zero");
        g.append("g").attr("class", "tl-bars");
        g.append("text").attr("class", "tl-rowname").attr("x", T.left + 6).attr("y", 10);
        return g;
      })
      .attr("transform", (d, i) => `translate(0,${T.bars[0] + i * rowH})`);
    rows.select(".tl-rowname").attr("fill", color).text(d => n > 1 ? shortName(d.p.name) : "");
    // une seule rangée : graduations en haut et en bas ; plusieurs : en haut seulement (sinon elles se touchent)
    rows.select(".tl-yaxis").call(d3.axisLeft(yB).tickValues(n > 1 ? [0, maxW] : [-maxL, 0, maxW])
      .tickFormat(v => Math.abs(v)).tickSize(3));
    rows.select(".tl-zero").attr("x1", T.left).attr("x2", T.W - T.right).attr("y1", yB(0)).attr("y2", yB(0));
    rows.each(function (s) {
      const seasons = d3.range(s.p.first, s.p.last + 1).map(y => s.p.seasons.get(y) || { year: y, w: 0, l: 0 });
      const bars = seasons.flatMap(d => [{ ...d, side: "w" }, { ...d, side: "l" }]);
      const x0 = d => xOf(s.p, new Date(d.year, 0, 1)), x1 = d => xOf(s.p, new Date(d.year + 1, 0, 1));
      const bx = d => x0(d) + (x1(d) - x0(d)) * 0.14, bw = d => Math.max(1.5, (x1(d) - x0(d)) * 0.72);
      const r = d3.select(this).select(".tl-bars").selectAll("rect").data(bars, d => d.year + d.side)
        .join("rect")
        .attr("class", d => (d.side === "w" ? "tl-win" : "tl-loss"))
        .attr("fill", d => (d.side === "w" ? color(s) : null))
        .on("pointerenter", (e, d) => showTip(e, seasonTip(s.p, d)))
        .on("pointermove", moveTooltip)
        .on("pointerleave", hideTooltip);
      const yTop = d => (d.side === "w" ? yB(d.w) : yB(0));
      const h = d => (d.side === "w" ? yB(0) - yB(d.w) : yB(-d.l) - yB(0));
      if (how === "move") {
        r.transition("tl-move").duration(D).ease(d3.easeExpInOut)
          .attr("x", bx).attr("width", bw).attr("y", yTop).attr("height", h);
      } else {
        // les barres poussent depuis la ligne zéro, une saison après l'autre (TD 4, TD 5)
        r.attr("x", bx).attr("width", bw).attr("y", yB(0)).attr("height", 0)
          .transition("tl-bars").duration(D / 2).ease(d3.easeExpInOut)
          .delay((d, i) => 3 * D + Math.floor(i / 2) * ctx.T_BAR)
          .attr("y", yTop).attr("height", h);
      }
    });
  }

  // Trace un chemin de gauche à droite (pointillé qui se déroule), après un délai.
  function drawAlong(path, d, delay, duration) {
    path.interrupt("tl-move").interrupt().attr("d", d);
    const len = path.node().getTotalLength() || 0;
    path.attr("stroke-dasharray", `${len} ${len}`).attr("stroke-dashoffset", len)
      .transition().delay(delay).duration(duration).ease(d3.easeCubicInOut)
      .attr("stroke-dashoffset", 0)
      .on("end", function () { d3.select(this).attr("stroke-dasharray", null); });
  }

  // Bascule années ↔ âge : les axes et toutes les marques glissent à leur nouvelle place (séance 5)
  function setXMode(mode) {
    if (mode === state.xMode) return;
    state.xMode = mode;
    d3.select("#jo-xmode").selectAll("button").classed("on", d => d[0] === mode);
    hideTooltip();
    const sel = state.selected.map(s => ({ ...s, p: ctx.players.get(s.id) }));
    drawTimeline(sel, "move");
  }

  function seasonTip(p, d) {
    const n = d.w + d.l;
    const head = `<b>${p.name} · ${d.year}</b>`;
    if (!n) return `${head}<br><span class="faint">aucun match</span>`;
    return `${head}<br>${fmtInt(d.w)} victoires, ${fmtInt(d.l)} défaites
      <div class="big">${pct(d.w / n)}</div>
      <span class="faint">de victoires</span>`;
  }

  function titleTip(d) {
    return `<b>${d.name}</b><br>${d.season}`;
  }

  // ---------------------------------------------------------------------------
  // Adversaires les plus affrontés : un diagramme « papillon » par joueur (small multiples).
  // Défaites à gauche, victoires à droite : longueurs alignées sur une base commune (séance 2).
  // Un adversaire qui fait partie de la sélection est écrit dans sa couleur (face-à-face).
  // Clic sur un nom : l'ajoute à la comparaison.
  // ---------------------------------------------------------------------------

  function drawRivals(sel) {
    const R = ctx.RIV;
    const t = d3.transition("rv").duration(ctx.STAGE).ease(d3.easeExpInOut);
    const slotOf = new Map(state.selected.map(s => [s.id, s.slot]));
    const y0 = (R.row - 14) / 2;

    d3.select("#jo-rivals").selectAll("svg.rv").data(sel, d => d.id)
      .join(enter => {
        const svg = enter.append("svg").attr("class", "rv").attr("role", "img");
        svg.append("text").attr("class", "rv-title").attr("x", R.mid).attr("y", 11).attr("text-anchor", "middle");
        svg.append("text").attr("class", "rv-head").attr("x", R.mid - 6).attr("y", 26).attr("text-anchor", "end").text("défaites");
        svg.append("text").attr("class", "rv-head").attr("x", R.mid + 6).attr("y", 26).text("victoires");
        svg.append("g").attr("class", "rv-rows");
        svg.append("line").attr("class", "rv-mid").attr("x1", R.mid).attr("x2", R.mid).attr("y1", 30);
        return svg;
      })
      .each(function (s) {
        const svg = d3.select(this);
        const list = rivals(s.p);
        const H = R.top + list.length * R.row;
        svg.attr("viewBox", `0 0 ${R.W} ${H}`)
          .attr("aria-label", `Bilan de ${s.p.name} contre ses adversaires les plus affrontés`);
        svg.select(".rv-title").attr("fill", color(s)).text(`${ctx.SYMBOL_CHARS[s.slot]} ${s.p.name}`);
        svg.select(".rv-mid").attr("y2", H);
        const x = d3.scaleLinear().domain([0, d3.max(list, d => Math.max(d.w, d.l)) || 1]).range([0, R.half]);

        const rows = svg.select(".rv-rows").selectAll("g.rv-row").data(list, d => d.id)
          .join(enter => {
            const g = enter.append("g").attr("class", "rv-row").attr("opacity", 0)
              .attr("transform", (d, i) => `translate(0,${R.top + i * R.row})`);
            g.append("rect").attr("class", "rv-hit").attr("width", R.W).attr("height", R.row);
            g.append("text").attr("class", "rv-name").attr("x", R.name).attr("y", R.row / 2).attr("dy", "0.35em")
              .attr("text-anchor", "end");
            g.append("rect").attr("class", "rv-loss").attr("x", R.mid).attr("y", y0).attr("height", 14).attr("width", 0);
            g.append("rect").attr("class", "rv-win").attr("x", R.mid).attr("y", y0).attr("height", 14).attr("width", 0);
            g.append("text").attr("class", "rv-count lo").attr("y", R.row / 2).attr("dy", "0.35em").attr("text-anchor", "end");
            g.append("text").attr("class", "rv-count hi").attr("y", R.row / 2).attr("dy", "0.35em");
            return g;
          })
          .classed("link", d => ctx.poolIds.has(d.id))
          .on("click", (e, d) => { if (ctx.poolIds.has(d.id)) addPlayer(d.id); });

        // Face-à-face : un adversaire sélectionné est écrit dans sa couleur
        rows.select(".rv-name").text(d => shortName(d.name))
          .classed("chosen", d => slotOf.has(d.id))
          .style("fill", d => (slotOf.has(d.id) ? ctx.COLORS[slotOf.get(d.id)] : null));
        rows.select(".rv-win").attr("fill", color(s));
        rows.transition(t).attr("opacity", 1).attr("transform", (d, i) => `translate(0,${R.top + i * R.row})`);
        rows.select(".rv-loss").transition(t).attr("x", d => R.mid - x(d.l)).attr("width", d => x(d.l));
        rows.select(".rv-win").transition(t).attr("width", d => x(d.w));
        rows.select(".lo").text(d => d.l).transition(t).attr("x", d => R.mid - x(d.l) - 3);
        rows.select(".hi").text(d => d.w).transition(t).attr("x", d => R.mid + x(d.w) + 3);
      });
  }

  // ---------------------------------------------------------------------------
  // Infobulles
  // ---------------------------------------------------------------------------

  function showTip(e, html) {
    d3.select("#jo-tooltip").attr("hidden", null).html(html);
    moveTooltip(e);
  }

  // Survol d'une marque du profil : le nom du joueur, le critère et la valeur, rien d'autre
  function showMarkTooltip(e, d) {
    const p = ctx.players.get(d.id), a = d.axis, o = p.val[a.key];
    showTip(e, `<b>${p.name}</b><br>${a.title}<div class="big">${pct(o.v)}</div>`);
  }


  function moveTooltip(e) {
    const tip = document.getElementById("jo-tooltip"), pad = 14;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + tip.offsetWidth > window.innerWidth - 8) x = e.clientX - tip.offsetWidth - pad;
    if (y + tip.offsetHeight > window.innerHeight - 8) y = e.clientY - tip.offsetHeight - pad;
    d3.select(tip).style("left", `${x}px`).style("top", `${y}px`);
  }

  function hideTooltip() { d3.select("#jo-tooltip").attr("hidden", true); }

  // Depuis un autre onglet (la carte) : ajouter un joueur à la sélection et ouvrir l'onglet Joueurs
  window.addJoueur = id => {
    if (!ctx.poolIds) return;
    if (!ctx.poolIds.has(id)) { showTab("view-joueur"); message(`Moins de ${ctx.MIN_SHOW} matchs : pas de fiche.`); return; }
    addPlayer(id);
    showTab("view-joueur");
  };

  window.initJoueur = initJoueur;
})();
