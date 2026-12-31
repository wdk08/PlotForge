// The sync worker can safely update an open editor without importing its UI.
let opened, flush = async () => {}, apply = async () => {}, lock = async () => () => {};
export function setOpenDocument(id, save, accept = async () => {}, pause = async () => () => {}) { opened = id; flush = save; apply = accept; lock = pause; }
export const flushOpenDocument = async id => { if (id === opened) await flush(); };
export const applyOpenDocument = async (id, record) => { if (id === opened) await apply(record); };
export const lockOpenDocument = async id => id === opened ? lock() : () => {};
