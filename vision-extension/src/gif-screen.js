import OBR from "@owlbear-rodeo/sdk";
import { stopGif } from "./gif.js";
OBR.onReady(async () => {
  if (await OBR.player.getRole() !== "GM") return;
  const close = document.querySelector("button");
  close.hidden = false;
  close.onclick = stopGif;
  window.addEventListener("keydown", event => { if (event.key === "Escape") stopGif(); });
});

const params = new URLSearchParams(location.hash.slice(1));
const url = params.get("url");
if (/^https:\/\//i.test(url)) {
  const video = params.get("mime")?.startsWith("video/");
  const element = document.createElement(video ? "video" : "img");
  if (video) { element.muted = true; element.autoplay = true; element.loop = true; element.playsInline = true; }
  element.onerror = () => document.querySelector("main").textContent = "Не удалось загрузить анимацию";
  element.src = url;
  document.querySelector("main").append(element);
}
