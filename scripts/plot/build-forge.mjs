import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
await mkdir('src-tauri/forge-sdk',{recursive:true});
await build({entryPoints:['js/forge/sdk.js'],bundle:true,format:'esm',minify:true,target:'es2022',outfile:'src-tauri/forge-sdk/sdk.mjs',legalComments:'linked'});
