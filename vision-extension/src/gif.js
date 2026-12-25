import OBR, { buildImageUpload } from "@owlbear-rodeo/sdk";

export const GIF = "ru.codex.personal-vision/gif";
const SHOW = GIF + "/show";
const MODAL = GIF + "/screen";

export async function attachGif(tokenId, file) {
  const magic = await file.slice(0, 6).text();
  if (!["GIF87a", "GIF89a"].includes(magic)) throw Error("Выберите файл GIF.");
  const name = file.name.replace(/\.gif$/i, "");
  await OBR.assets.uploadImages([buildImageUpload(file).name(name).build()], "PROP");
  OBR.notification.show("Выберите загруженную анимацию в библиотеке, чтобы привязать её к токену.");
  const [asset] = await OBR.assets.downloadImages(false, name, "PROP");
  if (!asset) return;
  if (!/^https:\/\//i.test(asset.image.url)) throw Error("Библиотека не вернула общий адрес изображения.");
  const media = { url: asset.image.url, mime: asset.image.mime, name: asset.name };
  await OBR.scene.items.updateItems([tokenId], ([item]) => { if (item) item.metadata[GIF] = media; });
}

export async function showGif(tokenId) {
  const [item] = await OBR.scene.items.getItems([tokenId]);
  const media = item?.metadata?.[GIF];
  if (!media) throw Error("Сначала прикрепите GIF к токену.");
  await OBR.scene.setMetadata({ [SHOW]: { ...media, id: crypto.randomUUID(), until: Date.now() + 12000 } });
}

export function listenGif() {
  let current;
  let timer;
  let queue = Promise.resolve();
  function receive(metadata) {
    queue = queue.then(async () => {
      const show = metadata?.[SHOW];
      const id = show?.until > Date.now() && /^https:\/\//i.test(show.url) ? show.id : null;
      if (id === current) return;
      clearTimeout(timer);
      if (current) await OBR.modal.close(MODAL).catch(() => {});
      current = id;
      if (!id) return;
      const url = new URL("./gif.html", location.href);
      url.hash = new URLSearchParams({ url: show.url, mime: show.mime });
      await OBR.modal.open({ id: MODAL, url: url.href, fullScreen: true, hidePaper: true });
      timer = setTimeout(() => { if (current === id) receive({}); }, Math.max(0, show.until - Date.now()));
    }).catch(error => { current = null; console.warn("Показ GIF", error); });
  }
  OBR.scene.onMetadataChange(receive);
  const ready = active => active ? OBR.scene.getMetadata().then(receive).catch(console.warn) : receive({});
  OBR.scene.onReadyChange(ready);
  OBR.scene.isReady().then(ready);
}

export async function stopGif() {
  await OBR.scene.setMetadata({ [SHOW]: null });
}
