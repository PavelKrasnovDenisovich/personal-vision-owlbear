import OBR from "@owlbear-rodeo/sdk";

const canvas = document.querySelector("#vision");
document.documentElement.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden";
document.body.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden;pointer-events:none";
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none;opacity:0";
const inlineExit = document.querySelector("#exit-preview-inline");
inlineExit.style.cssText = "position:fixed;top:14px;left:14px;z-index:2147483647;padding:12px 18px;border:2px solid #8be9e2;border-radius:999px;background:#10262a;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 20px #000a;pointer-events:auto";

OBR.onReady(() => {
  const session = new URLSearchParams(location.search).get("session");
  const exit = () => OBR.broadcast.sendMessage("ru.codex.personal-vision/command",
    { action: "exit", session }, { destination: "LOCAL" });
  inlineExit.hidden = false;
  inlineExit.addEventListener("click", exit);
  inlineExit.focus({ preventScroll: true });
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    exit();
  }, true);
  window.addEventListener("pagehide", exit, { once: true });
});
