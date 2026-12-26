/** Aplica cambios con rutas «a.b.c» sobre una copia. Un valor null en un mapa borra la clave. */
export function applyPatch(doc, patch) {
  const out = structuredClone(doc);
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.split('.');
    const last = keys.pop();
    let target = out;
    for (const k of keys) target = target[k] ??= {};
    if (value === null && keys.length) delete target[last];
    else target[last] = value;
  }
  return out;
}
