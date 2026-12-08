import { defineConfig } from '@playwright/test';
export default defineConfig({
 testDir: './tests/plot/emulator', workers: 1, timeout: 90000,
 use: { baseURL: 'http://127.0.0.1:4177', channel: 'chrome', viewport: {width:1440,height:1000}, screenshot:'only-on-failure' },
 webServer: { command:'npm run dev:browser -- --port 4177', url:'http://127.0.0.1:4177', env:{VITE_FORGE_MODE:'emulator',VITE_FORGE_EMULATOR_OFFSET:'6000'} },
});
