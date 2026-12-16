// Point d'entrée du site : onglets. Chaque vue a son fichier dans js/ et une fonction appelée ici.

function createViz() {
  initTabs();
  initServices();       // js/services.js (bas de l'onglet Joueurs)
  initJoueur();         // js/joueur.js
  initGlobe();          // js/globe.js
  initEvolution();      // js/evolution.js
  initServiceRetour();  // js/service-retour.js
}

// Onglets : un bouton par section, on affiche celle qui est choisie.
function initTabs() {
  d3.selectAll("#tabs button").on("click", function () {
    showTab(this.dataset.tab);
  });
  showTab("view-joueur");
}

function showTab(name) {
  d3.selectAll("#tabs button").classed("on", function () { return this.dataset.tab === name; });
  d3.selectAll(".tab").classed("on", function () { return this.id === name; });
}
