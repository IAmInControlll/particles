import { createGame } from "../creations/voidrunner/index.js";

createGame(document.getElementById("gl")).catch((e) => {
  console.error(e);
  const el = document.getElementById("err");
  el.style.display = "flex";
  el.textContent = String(e && e.message ? e.message : e);
});
