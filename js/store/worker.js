/**
 * Ejecuta un trabajo de una en una, como mucho cada `gap` ms, y lo repite si hubo avisos
 * mientras trabajaba. Un goteo continuo de avisos no lo aplaza: el último estado siempre
 * acaba publicándose y nunca hay dos publicaciones cruzadas en el mismo dispositivo.
 */
export function createWorker({ job, can, onError, gap, delay = () => 0, retry = 30000 }) {
  let dirty = false;
  let running = false;
  let last = -Infinity;
  const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
  return async function kick() {
    dirty = true;
    if (running) return;
    running = true;
    while (dirty) {
      await sleep(Math.max(delay(), last + gap - Date.now()));
      dirty = false;
      if (!can()) continue;
      try {
        await job();
      } catch (e) {
        // Sin esta pausa, un rechazo de Firebase se repetiría sin fin.
        onError(e);
        await sleep(retry);
        dirty = true;
      }
      last = Date.now();
    }
    running = false;
  };
}
