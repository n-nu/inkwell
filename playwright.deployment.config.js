import { defineConfig, devices } from '@playwright/test';

const frontend = process.env.DEPLOYMENT_FRONTEND_URL || 'https://inkwell-client-lapp.onrender.com';
const api = process.env.DEPLOYMENT_API_URL || 'https://inkwell-staging-evh1.onrender.com';

// Keep this verification suite confined to the explicitly identified staging deployment.
if (new URL(frontend).origin !== 'https://inkwell-client-lapp.onrender.com'
    || new URL(api).origin !== 'https://inkwell-staging-evh1.onrender.com') {
  throw new Error('Deployment tests are restricted to the approved staging frontend and API origins.');
}

export default defineConfig({
  testDir: './e2e',
  testMatch: 'deployment.spec.js',
  timeout: 210_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  outputDir: 'test-results/deployment',
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/deployment-results.json' }],
    ['html', { outputFolder: 'playwright-report/deployment', open: 'never' }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: new URL(frontend).origin,
    actionTimeout: 20_000,
    navigationTimeout: 90_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
