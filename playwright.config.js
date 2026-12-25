const { defineConfig } = require('@playwright/test');
const { existsSync } = require('node:fs');

const baseURL = 'http://127.0.0.1:3199';
const channel = process.platform === 'win32' && existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
  ? 'msedge' : undefined;

module.exports = defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  testIgnore: '**/*.demo.spec.js',
  workers: 1,
  forbidOnly: true,
  timeout: 45000,
  use: { baseURL, channel, serviceWorkers: 'block', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 850 } } },
    { name: 'mobile', use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } }
  ],
  webServer: {
    command: 'node node_modules/next/dist/bin/next dev web -H 127.0.0.1 -p 3199',
    env: { NEXT_PUBLIC_API_URL: baseURL, BLOOMGUARD_E2E: '1', NEXT_PUBLIC_DEMO_MODE: '1' },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120000
  }
});
