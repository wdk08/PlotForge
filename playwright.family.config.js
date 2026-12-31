import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./tests/plot/browser',testMatch:'family.spec.js',workers:1,timeout:45000,use:{baseURL:'http://127.0.0.1:4173',viewport:{width:1440,height:950},screenshot:'only-on-failure'},projects:[{name:'chrome',use:{channel:'chrome'}},{name:'webkit',use:{browserName:'webkit'}}]});
