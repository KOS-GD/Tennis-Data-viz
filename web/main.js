function createViz() {
  initTabs();
  initServices();
  initJoueur();
  initGlobe();
  initEvolution();
  initServiceRetour();
}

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
