import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const apiUrl = new URL(process.env.DEPLOYMENT_API_URL || 'https://inkwell-staging-evh1.onrender.com').origin;
const writesAllowed = process.env.DEPLOYMENT_ALLOW_WRITES === 'confirmed';
const writeSkipReason = 'Requires confirmed database isolation or explicit approval for shared-database writes.';

async function getWithColdStartRetry(request, url) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await request.get(url, { timeout: 90_000, maxRedirects: 0 });
      if (![502, 503, 504].includes(response.status()) || attempt === 1) return response;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
}

async function expectHealth(response) {
  expect(response.status(), 'Health endpoint must respond with HTTP 200').toBe(200);
  expect(await response.json()).toEqual({ status: 'ok', service: 'inkwell-api' });
}

test('A: frontend loads without fatal browser or API errors', async ({ page }, testInfo) => {
  const pageErrors = [];
  const consoleErrors = [];
  const apiFailures = [];
  const apiResponses = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('requestfailed', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      apiFailures.push(`${request.method()} ${new URL(request.url()).pathname}: ${request.failure()?.errorText}`);
    }
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith('/api/')) {
      apiResponses.push(`${response.status()} ${response.request().method()} ${url.pathname}`);
    }
  });
  try {
    const feedResponse = page.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/posts' && response.request().method() === 'GET'
    ));
    const navigation = await page.goto('/');
    expect(navigation?.status(), 'Frontend navigation must return HTTP 200').toBe(200);
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Feed', exact: true })).toBeVisible();
    await feedResponse;
    await expect(page.getByText('Loading posts...')).toBeHidden({ timeout: 90_000 });
    expect(pageErrors, 'Uncaught JavaScript errors').toEqual([]);
    expect(apiFailures, 'Failed API network requests').toEqual([]);
    expect(apiResponses.filter((entry) => Number(entry.slice(0, 3)) >= 400), 'Failed API responses').toEqual([]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    await testInfo.attach('browser-observations.json', {
      body: Buffer.from(JSON.stringify({ pageErrors, consoleErrors, apiFailures, apiResponses }, null, 2)),
      contentType: 'application/json',
    });
  }
});

test('B1: direct staging API health', async ({ request }) => {
  await expectHealth(await getWithColdStartRetry(request, `${apiUrl}/api/health`));
});

test('B2: frontend API health rewrite', async ({ request, baseURL }) => {
  await expectHealth(await getWithColdStartRetry(request, `${baseURL}/api/health`));
});

test('C: public posts endpoint reaches the database', async ({ request }) => {
  const response = await getWithColdStartRetry(request, `${apiUrl}/api/posts?page=1`);
  expect(response.status(), 'Posts endpoint must respond with HTTP 200').toBe(200);
  expect(response.headers()['content-type']).toContain('application/json');
  const body = await response.json();
  expect(body).toMatchObject({ posts: expect.any(Array), page: 1, hasMore: expect.any(Boolean) });
  for (const post of body.posts) {
    expect(post).toMatchObject({
      id: expect.any(String),
      authorId: expect.any(String),
      author: { id: expect.any(String), displayName: expect.any(String) },
      title: expect.any(String),
      body: expect.any(String),
      publishedAt: expect.any(String),
      createdAt: expect.any(String),
    });
  }
});

test('D prerequisite: registration interface is available', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    history.pushState(null, '', '/register');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: /register|sign up|create account/i }),
    'Registration must be available through the UI').toBeVisible();
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByLabel(/password/i)).toBeVisible();
});

test('I1: direct API rejects unauthenticated publishing', async ({ request }) => {
  const response = await request.post(`${apiUrl}/api/posts`, { data: {}, timeout: 90_000, maxRedirects: 0 });
  expect(response.status(), 'Publishing without a session must be rejected with HTTP 401').toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
});

test('I2: frontend API rejects unauthenticated publishing without redirecting', async ({ request, baseURL }) => {
  // An empty body cannot create a valid post, even if authorization is broken.
  const response = await request.post(`${baseURL}/api/posts`, { data: {}, timeout: 90_000, maxRedirects: 0 });
  expect(response.status(), 'Publishing without a session must be rejected with HTTP 401').toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
});

test('J0: direct login navigation preserves the application route', async ({ page }) => {
  await page.goto('/login');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Log In' })).toBeVisible();
});

test('J1: invalid credentials show a useful error', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Log In' }).click();
  await page.getByLabel('Email').fill(`e2e_test_${randomUUID()}@example.com`);
  await page.getByLabel('Password').fill('incorrect-e2e-password');
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('alert')).toContainText(/invalid email or password/i);
  await expect(page).toHaveURL(/\/login$/);
});

test('J2: missing registration fields are rejected', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    history.pushState(null, '', '/register');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: 'Feed', exact: true })).toHaveCount(0);
  const form = page.locator('main form');
  test.skip(await form.count() === 0, 'Registration form is unavailable; field validation cannot be exercised.');
  await form.getByRole('button', { name: /register|sign up|create account/i }).click();
  await expect(form.locator(':invalid').first()).toBeVisible();
});

test('J3: nonexistent route provides a useful response', async ({ page }) => {
  const response = await page.goto(`/e2e-nonexistent-${randomUUID()}`);
  if (response?.status() === 404) return;
  const notFound = page.getByText(/not found|page does not exist|404/i);
  await expect(notFound, 'Unknown routes should show a not-found message or return HTTP 404').toBeVisible();
});

test.describe('D–H: authenticated staging journey', () => {
  test.describe.configure({ mode: 'serial' });
  const id = randomUUID();
  const email = `e2e_test_${id}@example.com`;
  const password = `E2e-${randomUUID()}!`;
  const title = `E2E Deployment Test - ${id}`;
  let loginState;
  const journeyTest = test.extend({
    storageState: async ({}, use) => {
      await use(loginState);
    },
  });

  test.beforeEach(() => {
    test.skip(!writesAllowed, writeSkipReason);
  });

  journeyTest('D: register through the UI', async ({ page }) => {
    await page.goto('/register');
    await expect(page.getByRole('heading', { name: /register|sign up|create account/i })).toBeVisible();
    await page.getByLabel(/display name/i).fill(`e2e_test_${id}`);
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/password/i).fill(password);
    const responsePromise = page.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/auth/register' && response.request().method() === 'POST'
    ));
    await page.getByRole('button', { name: /register|sign up|create account/i }).click();
    expect((await responsePromise).status(), 'Registration should succeed').toBe(201);
  });

  journeyTest('E: log in through the UI', async ({ page, context }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    const responsePromise = page.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/auth/login' && response.request().method() === 'POST'
    ));
    await page.getByRole('button', { name: 'Log In' }).click();
    expect((await responsePromise).status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => Boolean(localStorage.getItem('inkwell_access_token')))).toBe(true);
    loginState = await context.storageState();
  });

  journeyTest('H: authentication persists through refresh and navigation', async ({ page }) => {
    await page.goto('/');
    await page.reload();
    expect(await page.evaluate(() => Boolean(localStorage.getItem('inkwell_access_token')))).toBe(true);
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Write' }).click();
    await expect(page.getByRole('heading', { name: 'Write a new post' })).toBeVisible();
    expect(await page.evaluate(() => Boolean(localStorage.getItem('inkwell_access_token')))).toBe(true);
  });

  journeyTest('J4: authenticated empty post is rejected', async ({ page }) => {
    await page.goto('/write');
    const responsePromise = page.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/posts' && response.request().method() === 'POST'
    ));
    await page.getByRole('button', { name: 'Publish' }).click();
    expect((await responsePromise).status()).toBe(400);
    await expect(page.getByRole('alert')).toBeVisible();
  });

  journeyTest('F: publish a uniquely identifiable post', async ({ page }) => {
    await page.goto('/write');
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Body').fill('Automated staging deployment verification; harmless test content.');
    const responsePromise = page.waitForResponse((response) => (
      new URL(response.url()).pathname === '/api/posts' && response.request().method() === 'POST'
    ));
    await page.getByRole('button', { name: 'Publish' }).click();
    expect((await responsePromise).status(), 'Authenticated publishing should succeed').toBe(201);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });

  journeyTest('G: published post persists after reload and navigation', async ({ page }) => {
    await page.goto('/');
    await page.reload();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Write' }).click();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Inkwell' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });
});
