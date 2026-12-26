import { desktopInvoke } from '../desktop.js';
import { version } from '../../package.json';
import logo from '../../src-tauri/icons/128x128.png';
import { $, button, element, task } from './common.js';

import { mountUpdates, once } from '../forge-ui-v1/updates.js';
export function setupUpdates(environment = window) {
  return once(environment, () => initializeUpdates(environment));
}
async function initializeUpdates(environment) {
  const invoke = desktopInvoke(environment);
  const events = environment.__TAURI__?.event;
  const info = await invoke?.('plot_update_info').catch(() => null) ?? { version, enabled: false };
  const settings = $('settings-dialog');
  const checkButton = $('check-updates');
  const about = element('dialog', 'plot-update-dialog');
  about.id = 'about-plotforge';
  about.innerHTML = '<h1>PlotForge</h1><p data-version></p><p>A visual story planner for organizing projects, canvases, and media.</p><details><summary>License and source code</summary><p>Copyright © 2026 wdk08. PlotForge is free software under GPLv3, without warranty. Part of ForgeStudios. Corresponding source is available with official releases.</p><button type="button" data-license>Read License</button><pre hidden></pre></details>';
  const mark = element('img');
  Object.assign(mark, { src: logo, alt: '', width: 64, height: 64 });
  about.prepend(mark);
  about.querySelector('[data-version]').textContent = `Version ${info.version}`;
  about.querySelector('[data-license]').onclick = task(async () => {
    const text = about.querySelector('pre');
    text.textContent = (await import('../../LICENSE?raw')).default;
    text.hidden = false;
  });
  const notices=button('Third-party notices',task(async()=>{
    const response=await fetch(new URL('THIRD_PARTY_NOTICES.md',document.baseURI));
    if(!response.ok)throw new Error('Third-party notices are included with the production build.');
    const text=about.querySelector('pre');text.textContent=await response.text();text.hidden=false;about.querySelector('details').open=true;
  }),'quiet-button');
  about.querySelector('details').append(notices);
  const aboutActions = element('div', 'dialog-actions');
  aboutActions.append(button('Close', () => about.close(), 'quiet-button'));
  if (invoke) aboutActions.append(button('Check for Updates', () => { about.close(); checkButton.click(); }, 'primary-button'));
  about.append(aboutActions);
  document.body.append(about);
  $('about-app').onclick = () => { settings.close(); showAbout(); };
  function showAbout() {
    if (!document.querySelector('dialog[open]')) about.showModal();
  }
  if (!invoke || !events?.listen) return;

  return mountUpdates(environment, {
    name: 'PlotForge', logo, about,
    prepare: () => (environment.plotForgePrepareUpdate ?? environment.plotForgeBeforeClose)(),
    invoke: async (command, args) => {
      if (command === 'desktop_app_info') return { ...info, updatesConfigured: info.enabled };
      const result = await invoke(command.replace('desktop_', 'plot_'), args);
      return command === 'desktop_update_check' ? { update: result } : result;
    }
  });
}
