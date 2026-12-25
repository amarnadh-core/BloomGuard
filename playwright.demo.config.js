const config = require('./playwright.config');

module.exports = {
  ...config,
  testIgnore: [],
  testMatch: '**/*.demo.spec.js',
  timeout: 90000,
  use: { ...config.use, screenshot: 'off', trace: 'off' },
  webServer: {
    ...config.webServer,
    env: { ...config.webServer.env, NEXT_PUBLIC_API_URL: 'http://127.0.0.1:4199' }
  }
};
