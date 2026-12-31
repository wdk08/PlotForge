import { gzip, Gunzip } from 'fflate';
import { encodeProject, decodeProject } from '../plot/format.js';

export const limits = Object.freeze({ compressed: 10_000_000, expanded: 48_000_000, asset: 10_000_000, assets: 128, media: 40_000_000 });
export const sha256 = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const hashPattern = /^[a-f0-9]{64}$/;
const mimes = new Set(['image/png','image/jpeg','image/gif','image/webp','audio/mpeg','audio/wav','audio/mp4','audio/aac','audio/ogg','audio/flac','audio/aiff','audio/webm','video/mp4','video/quicktime','video/webm','video/ogg']);
const error = message => { throw new Error(message + ' Your full local project and PLF export are preserved.'); };
export function compress(bytes) {
  return new Promise((resolve, reject) => {
    let cancel, settled=false;
    const finish=(failure,data)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      globalThis.document?.removeEventListener('securitypolicyviolation',blocked);
      if(failure){cancel?.();reject(failure);}else resolve(data);
    };
    const blocked=event=>{
      if(event.blockedURI?.startsWith('blob')&&/worker|child|script/.test(event.effectiveDirective??event.violatedDirective??''))
        finish(Object.assign(new Error('Cloud compression was blocked by the desktop security policy. Update PlotForge and retry synchronization. Your local project is preserved.'),{code:'compression-worker-blocked'}));
    };
    const timer=setTimeout(()=>finish(Object.assign(new Error('Cloud compression timed out. Retry synchronization; your local project is preserved.'),{code:'compression-timeout'})),30000);
    globalThis.document?.addEventListener('securitypolicyviolation',blocked);
    try{cancel=gzip(bytes,{level:6,mtime:0},finish);}catch(error){finish(error);}
  });
}
export async function expand(bytes, expected) {
  if (!Number.isSafeInteger(expected) || expected < 8 || expected > limits.expanded || bytes.length > limits.compressed) error('Invalid cloud snapshot size.');
  let size = 0;
  const chunks = [], stream = new Gunzip(chunk => {
    size += chunk.length;
    if (size > expected) error('Gzip expansion exceeds the declared size.');
    chunks.push(chunk);
  });
  for (let offset = 0; offset < bytes.length; offset += 256) {
    stream.push(bytes.subarray(offset, offset + 256), offset + 256 >= bytes.length);
    if (offset % 65536 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (size !== expected) error('The cloud snapshot is incomplete.');
  const raw = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { raw.set(chunk, offset); offset += chunk.length; }
  return raw;
}
function prefixInfo(prefix) {
  if (prefix.length < 8 || ![80,76,70,0].every((value, i) => prefix[i] === value)) error('Invalid native PLF header.');
  const length = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength).getUint32(4, true);
  if (!length || length > 32 * 1024 * 1024 || length + 8 > prefix.length) error('Invalid native PLF manifest length.');
  const native = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(prefix.subarray(8, 8 + length)));
  if (!Array.isArray(native.assets)) error('Invalid native PLF asset table.');
  return { native, length: length + 8 };
}
export async function packProject(project, getAsset, previousExpandedHash) {
  const plf = await encodeProject(project, getAsset);
  const head = new Uint8Array(await plf.slice(0, 8).arrayBuffer());
  const prefixLength = 8 + new DataView(head.buffer).getUint32(4, true);
  const prefix = new Uint8Array(await plf.slice(0, prefixLength).arrayBuffer());
  const { native } = prefixInfo(prefix);
  const expandedBytes = prefix.length + native.assets.length * 32;
  if (expandedBytes > limits.expanded) error('This project exceeds the cloud snapshot limit.');
  const raw = new Uint8Array(expandedBytes); raw.set(prefix);
  const assets = new Map(), assetHashes = {}; let offset = prefixLength, digestOffset = prefixLength, mediaBytes = 0;
  for (const row of native.assets) {
    if (row.size > limits.asset) error('A media file exceeds the 10 MB cloud limit.');
    const bytes = new Uint8Array(await plf.slice(offset, offset + row.size).arrayBuffer());
    const hash = await sha256(bytes); assetHashes[row.id] = hash;
    raw.set(Uint8Array.from(hash.match(/../g), pair => parseInt(pair, 16)), digestOffset);
    if (!assets.has(hash)) {
      assets.set(hash, { hash, bytes, mime: row.type }); mediaBytes += bytes.length;
      if (assets.size > limits.assets || mediaBytes > limits.media) error('This project exceeds the cloud media limit.');
    }
    offset += row.size; digestOffset += 32;
  }
  const expandedHash = await sha256(raw);
  if (expandedHash === previousExpandedHash) return { unchanged: true, expandedHash, assetHashes };
  const bytes = await compress(raw);
  if (bytes.length > limits.compressed) error('The compressed project exceeds 10 MB.');
  return { bytes, hash: await sha256(bytes), assetHashes, expandedHash, expandedBytes, nativeBytes: plf.size, assets: [...assets.values()].sort((a,b) => a.hash.localeCompare(b.hash)) };
}
export function validateManifest(value) {
  if (!exact(value, ['format','version','snapshot','assets']) || value.format !== 'plotforge-cloud-manifest' || value.version !== 1 ||
      !exact(value.snapshot,['fileId','hash','bytes','expandedBytes']) || !Array.isArray(value.assets) || value.assets.length > limits.assets) error('Unsupported managed manifest.');
  for (const item of [value.snapshot,...value.assets]) {
    if (!/^[\w-]{1,128}$/.test(item.fileId ?? '') || !hashPattern.test(item.hash ?? '') || !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > limits.asset) error('Invalid cloud descriptor.');
  }
  if (!Number.isSafeInteger(value.snapshot.expandedBytes) || value.snapshot.expandedBytes < 8 || value.snapshot.expandedBytes > limits.expanded ||
      new Set(value.assets.map(item=>item.hash)).size !== value.assets.length || value.assets.reduce((n,item)=>n+item.bytes,0)>limits.media ||
      value.assets.some(item=>!exact(item,['fileId','hash','bytes','mime']) || !mimes.has(item.mime))) error('Invalid cloud asset limits.');
  return value;
}
export async function unpackProject(manifest, download) {
  validateManifest(manifest);
  async function verified(item) {
    const bytes = await download(item);
    if (!(bytes instanceof Uint8Array) || bytes.length !== item.bytes || await sha256(bytes) !== item.hash) error('Cloud file integrity failed.');
    return bytes;
  }
  const raw = await expand(await verified(manifest.snapshot), manifest.snapshot.expandedBytes);
  const { native, length } = prefixInfo(raw);
  if (raw.length !== length + native.assets.length * 32) error('Incorrect number of asset digests.');
  const descriptors = new Map(manifest.assets.map(item=>[item.hash,item])), blobs = new Map(), payloads = [], used = new Set();
  for (const [index, row] of native.assets.entries()) {
    const hash = [...raw.subarray(length + index*32,length + (index+1)*32)].map(n=>n.toString(16).padStart(2,'0')).join('');
    const descriptor = descriptors.get(hash);
    if (!descriptor || descriptor.bytes !== row.size) error('Missing or inconsistent media descriptor.');
    if (!blobs.has(hash)) {
      if(descriptor.mime !== row.type)error('The first native media row does not match its descriptor MIME.');
      blobs.set(hash, await verified(descriptor));
    }
    used.add(hash);payloads.push(blobs.get(hash));
  }
  if (used.size !== descriptors.size) error('Unreferenced managed media.');
  const plf = new Blob([raw.subarray(0,length),...payloads],{type:'application/x-plotforge'});
  const decoded = await decodeProject(plf);
  return { ...decoded, plf, expandedHash: await sha256(raw) };
}
