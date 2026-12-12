import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
const { BASE, SHOPPER_PASSWORD } = process.env;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw Error();
const browser = await chromium.launch();
try {
  for (const member of [false, true]) {
    const ctx = await browser.newContext({
      baseURL: BASE,
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage(),
      external = new Set(),
      blocked = [],
      hits = [];
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== BASE) {
        external.add(/kount|equifax/i.test(u.hostname) ? 'provider' : 'other');
        return r.abort();
      }
      if (
        /custom\/process|transaction|simulate|\/payment\/pay|\/payment\/status/.test(
          u.pathname,
        )
      ) {
        blocked.push(u.pathname);
        return r.abort();
      }
      if (/kount|ddc/i.test(u.pathname)) hits.push(r.request().resourceType());
      return r.continue();
    });
    const email = member ? 'alex@example.test' : randomUUID() + '@example.test';
    const idle = () => page.waitForLoadState('networkidle');
    if (member) {
      await page.goto('/web/login');
      await page.fill('#login', email);
      await page.fill('#password', SHOPPER_PASSWORD);
      await page.locator('.oe_login_form button[type=submit]').first().click();
      await page.waitForURL((u) => u.pathname != '/web/login');
    }
    await page.goto('/');
    await page.waitForSelector('body[is-ready=true]');
    await page.getByText('Desk Pad', { exact: true }).first().click();
    await idle();
    await page.click('#add_to_cart');
    await page.getByText('View cart', { exact: true }).first().waitFor();
    await page.goto('/shop/cart');
    await idle();
    const line = Number(
      await page.getAttribute(
        '#cart_products input.js_quantity:visible',
        'data-line-id',
      ),
    );
    const next = () => page.click('[name=website_sale_main_button]:visible');
    await next();
    if (!member) {
      await page.waitForURL('**/shop/address**');
      await idle();
      await page.selectOption('select[name=country_id]', {
        label: 'United States',
      });
      await page.selectOption('select[name=state_id]', { label: 'Idaho' });
      for (const [k, v] of Object.entries({
        name: 'Casey Birch',
        street: '11 Sample Rd',
        email,
        phone: '208-555-0143',
        city: 'Boise',
        zip: '83702',
      }))
        await page.fill('input[name=' + k + ']:visible', v);
      await next();
    }
    await page.waitForURL('**/shop/checkout**');
    await idle();
    await page.getByText('Ground', { exact: true }).first().click();
    await idle();
    await next();
    await page.waitForURL('**/shop/payment**');
    await idle();
    await page.waitForSelector('#customer_input');
    const initialMarkup = /kount/i.test(await page.content());
    await page.goto('/shop/payment');
    await idle();
    await page.waitForSelector('#customer_input');
    console.log(
      JSON.stringify({
        member,
        line,
        initialMarkup,
        external: [...external],
        blocked,
        hits,
        markup: /kount/i.test(await page.content()),
        direct: true,
      }),
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}
