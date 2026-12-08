import { createRepository } from '../plot/browser-store.js';
import { environmentKey } from './forge-config.js';
const stores = new Map();
export function cloudStore(uid) {
  if (!/^[\w-]{1,128}$/.test(uid ?? '')) throw new Error('Invalid account.');
  const key = `plotforge.forge.${environmentKey()}.${uid}`;
  if (!stores.has(key)) stores.set(key, createRepository(undefined, key));
  return stores.get(key);
}
