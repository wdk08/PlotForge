// Runs only on a fresh hosted release runner, after native verification.
// A separate fixture app exercises the production plugin against the signed
// candidate. The fixture has no editor, network transport, or signing secrets.
import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const { GITHUB_ACTIONS, RUNNER_ENVIRONMENT, GITHUB_REPOSITORY, RUNNER_TEMP } = process.env;
const config = JSON.parse(await readFile('src-tauri/tauri.conf.json'));
const name = config.productName, win = process.platform === 'win32';
assert.ok(GITHUB_ACTIONS === 'true' && RUNNER_ENVIRONMENT === 'github-hosted' && RUNNER_TEMP);
assert.ok(['PlotForge','ScribeForge'].includes(name) && GITHUB_REPOSITORY === 'wdk08/'+name);
assert.ok(win || process.platform === 'darwin');
assert.ok(config.plugins.updater.requireSignedVersion && config.plugins.updater.pubkey);
const target = process.argv[2];
const platform = {'x86_64-pc-windows-msvc':'windows-x86_64','aarch64-apple-darwin':'darwin-aarch64','x86_64-apple-darwin':'darwin-x86_64'}[target];
assert.equal(platform,win ? 'windows-x86_64' : process.arch === 'arm64' ? 'darwin-aarch64' : 'darwin-x86_64');
const bundle = resolve('src-tauri/target',target,'release/bundle',win?'nsis':'macos');
const files = (await readdir(bundle)).filter(f=>f.endsWith(win?'-setup.exe':'.app.tar.gz'));
assert.equal(files.length,1);
const payload = join(bundle,files[0]);
const signature = (await readFile(payload+'.sig','utf8')).trim();
const root = await realpath(await mkdtemp(join(RUNNER_TEMP,'forge-proof-')));
const fixture = join(root,'src-tauri');
await cp('src-tauri',fixture,{recursive:true,filter:path=>!['target','gen'].includes(basename(path))});
// The PlotForge library embeds these files even in the fixture binary.
if (name==='PlotForge') await cp('js/forge',join(root,'js/forge'),{recursive:true});
await cp('LICENSE',join(root,'LICENSE'));
await mkdir(join(root,'page'));
await writeFile(join(root,'page/index.html'),'<title>Isolated updater fixture</title>');
// Only the scratch fixture is versioned below the candidate.
const fixtureConfig = {...config, version:'0.0.1', build:{frontendDist:'../page'},
  bundle:{...config.bundle,createUpdaterArtifacts:false,macOS:{signingIdentity:'-'}}};
await writeFile(join(fixture,'tauri.conf.json'),JSON.stringify(fixtureConfig));
for (const file of ['Cargo.toml','Cargo.lock']) {
  const path=join(fixture,file),source=await readFile(path,'utf8');
  const identity=`name = "${name.toLowerCase()}"\nversion = "${config.version}"`;
  assert.ok(source.includes(identity),'Fixture Cargo identity must match the candidate.');
  await writeFile(path,source.replace(identity,`name = "${name.toLowerCase()}"\nversion = "0.0.1"`));
}
await writeFile(join(root,'manifest.json'),JSON.stringify({version:config.version,
  platforms:{[platform]:{url:'https://example.invalid/'+files[0],signature}}}));
await writeFile(join(fixture,'src/main.rs'),`
use tauri_plugin_updater::UpdaterExt;
fn main() {
    tauri::Builder::default().plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let updater = app.updater_builder().build()?;
            let metadata = std::fs::read(std::env::var("FIXTURE_MANIFEST")?)?;
            let update = updater.restore_update(serde_json::from_slice(&metadata)?)?.ok_or("Not newer")?;
            let bytes = std::fs::read(std::env::var("FIXTURE_PAYLOAD")?)?;
            update.verify(&bytes)?;
            std::thread::spawn(move || {
                update.install(bytes).expect("Installed update");
                handle.restart();
            });
            Ok(())
        }).run(tauri::generate_context!()).expect("Fixture launch");
}
`);
const env = {...process.env,CARGO_TARGET_DIR:join(root,'target')};
for (const key of Object.keys(env)) if (/^(TAURI_SIGNING_|APPLE_|GH_TOKEN|GITHUB_TOKEN)/.test(key)) delete env[key];
execFileSync(process.execPath,[resolve('node_modules/@tauri-apps/cli/tauri.js'),'build','--target',target,'--bundles',win?'nsis':'app'],{cwd:root,env,stdio:'inherit'});
const output = join(root,'target',target,'release/bundle');
const installed = join(root,win?'installed':name+'.app');
const binary = join(installed,win?name.toLowerCase()+'.exe':'Contents/MacOS/'+name.toLowerCase());
const ps = script => execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',env:{...env,PROOF_BINARY:binary,PROOF_NAME:name}}).trim();
if (win) {
  assert.equal(ps("Test-Path ('HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/'+$env:PROOF_NAME)"),'False');
  const installers = (await readdir(join(output,'nsis'))).filter(f=>f.endsWith('-setup.exe'));
  assert.equal(installers.length,1);
  execFileSync(join(output,'nsis',installers[0]),['/S','/NS','/D='+installed],{timeout:120000});
} else await cp(join(output,'macos',name+'.app'),installed,{recursive:true});
const child = spawn(binary,[],{env:{...env,FIXTURE_MANIFEST:join(root,'manifest.json'),FIXTURE_PAYLOAD:payload},stdio:'inherit'});
const deadline = Date.now()+180000;
let restarted;
while (Date.now()<deadline) {
  await wait(1000);
  try {
    if (win) {
      const result = ps("Get-Process -Name $env:PROOF_NAME -ErrorAction SilentlyContinue | Where-Object Path -eq $env:PROOF_BINARY | ForEach-Object { [string]$_.Id+' '+$_.MainModule.FileVersionInfo.ProductVersion }");
      const [pid,version] = result.split(' ');
      if (Number(pid)!==child.pid && version===config.version) restarted=Number(pid);
    } else {
      const version = execFileSync('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',join(installed,'Contents/Info.plist')],{encoding:'utf8'}).trim();
      const row = execFileSync('ps',['-axo','pid=,comm='],{encoding:'utf8'}).split('\n').find(line=>line.trim().endsWith(' '+binary));
      if (version===config.version && row && Number(row.trim().split(/\s/)[0])!==child.pid) restarted=Number(row.trim().split(/\s/)[0]);
    }
  } catch { /* installer may be replacing files */ }
  if (restarted) break;
}
assert.ok(restarted,'No restarted candidate at the isolated install path');
await wait(2000);
process.kill(restarted,0);
console.log(name,config.version,platform,'installed and relaunched in disposable runner');
