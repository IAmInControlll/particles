import { createGame } from "../creations/voidrunner/index.js";

function fail(e) {
  console.error(e);
  const el = document.getElementById("err");
  el.style.display = "flex";
  el.textContent = `Voidrunner couldn't start. ${e?.message || e} Reload the page to try again.`;
}
addEventListener("unhandledrejection", (e) => fail(e.reason));
createGame(document.getElementById("gl")).catch(fail);
