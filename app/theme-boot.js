// Applies your saved theme before the page draws, so it never flashes the wrong colours.
(function () {
  try {
    var t = JSON.parse(localStorage.getItem("le:theme") || "{}") || {};
    if (t.name && t.name !== "system") document.documentElement.setAttribute("data-theme", t.name);
    if (t.size && t.size !== "normal") document.documentElement.setAttribute("data-size", t.size);
  } catch (e) { /* storage blocked: use the default look */ }
})();
