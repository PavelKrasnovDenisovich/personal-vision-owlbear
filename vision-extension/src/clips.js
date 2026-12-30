export const clips = {
  steps: ["Шаги", "footsteps.wav"],
  cry: ["Лёгкий крик", "cry.mp3"],
  crash: ["Грохот падения", "crash.mp3"],
  clang: ["Металлический удар", "clang.mp3"],
};
export function clipUrl(clip) {
  return Object.hasOwn(clips, clip || "steps") ? "./" + clips[clip || "steps"][1] : clip;
}
