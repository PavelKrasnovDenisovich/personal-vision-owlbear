import OBR from "@owlbear-rodeo/sdk";

const EXTENSION_ID = "ru.codex.party-book";
const modalId = `${EXTENSION_ID}/presentation-modal`;
const params = new URLSearchParams(location.search);
const imageUrl = params.get("image") || "";
const root = document.querySelector("#presentation");

document.documentElement.style.cssText = "width:100%;height:100%;background:#000;color:#fff;font:14px system-ui,sans-serif";
document.body.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden";
root.style.cssText = "position:relative;display:grid;width:100%;height:100%;place-items:center;overflow:hidden;background:#000";

const image = document.createElement("img");
image.alt = "";
image.src = imageUrl;
image.style.cssText = "display:block;width:100%;height:100%;min-width:0;min-height:0;object-fit:contain;object-position:center;animation:fade-in .3s ease-out both";
const close = document.createElement("button");
close.type = "button";
close.textContent = "×";
close.title = "Закрыть представление";
close.style.cssText = "position:absolute;top:8px;right:8px;z-index:3;width:30px;height:30px;border:1px solid #ffffff55;border-radius:50%;background:#111d;color:#fff;font-size:21px;line-height:1;cursor:pointer";
root.append(image, close);

const style = document.createElement("style");
style.textContent = "@keyframes fade-in{from{opacity:0}to{opacity:1}}";
document.head.append(style);

OBR.onReady(() => {
  const closePresentation = () => OBR.modal.close(modalId).catch(() => {});
  close.addEventListener("click", closePresentation);
  image.addEventListener("error", () => {
    const error = document.createElement("div");
    error.textContent = "GIF не удалось загрузить";
    error.style.cssText = "position:absolute;inset:0;display:grid;place-items:center;color:#fff;font:14px system-ui,sans-serif";
    root.append(error);
    image.style.display = "none";
  }, { once: true });
  window.setTimeout(closePresentation, 10000);
});
