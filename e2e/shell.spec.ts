import { expect, test, type Page } from '@playwright/test';
import { scrollPageTo } from './layout';

const ALLOWED_HOSTS = new Set(['127.0.0.1', 'api.openai.com', 'api.anthropic.com', 'api.groq.com']);

test('空殼可在子路徑下開啟，導覽與重新整理都正常', async ({ page }, testInfo) => {
  const offSite: string[] = [];
  const failed: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return;
    if (!ALLOWED_HOSTS.has(url.hostname)) offSite.push(request.url());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  // 設定頁會抓同網域的模型價格表。正式網域上有這個檔；本機預覽沒有，這裡補一份。
  await page.route('**/BenchAI-Support/pricing.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ schema_version: 1, updated_at: '2026-11-19', models: { 'claude-sonnet-5-5': { input: 2, output: 10 } } }),
    }),
  );

  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: '排出命盤' })).toBeVisible();
  await expect(page.getByRole('group', { name: '示範命盤' })).toBeVisible();
  await expect(page.getByText('不能取代醫療、法律或財務專業意見')).toBeVisible();

  // 字型自行託管，確認楷體真的載入（而不是落到系統後備字型）。
  await page.waitForFunction(() =>
    [...document.fonts].some((face) => face.family.includes('LXGW WenKai TC') && face.status === 'loaded'),
  );

  await page.screenshot({ path: testInfo.outputPath('home.png'), fullPage: true });

  const nav = page.getByRole('navigation', { name: '主要導覽' }).locator('visible=true');
  await nav.getByRole('link', { name: '設定' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.getByRole('heading', { level: 1, name: '設定' })).toBeVisible();

  // GitHub Pages 沒有 SPA 回退：hash 路由下重新整理不可 404。
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: '設定' })).toBeVisible();

  await nav.getByRole('link', { name: '我的命盤' }).click();
  await expect(page.getByText('還沒有命盤。輸入出生資料，排出第一張。')).toBeVisible();

  await page.goto('./#/no-such-page');
  await expect(page.getByRole('heading', { level: 1, name: '找不到這個頁面' })).toBeVisible();

  expect(offSite, '不得有第三方請求').toEqual([]);
  expect(failed, '不得有載入失敗的資源').toEqual([]);
  expect(consoleErrors, '主控台不得有錯誤（含 CSP 違規）').toEqual([]);
});

test('建置產物帶有 CSP，只允許本站與三家 AI 供應商', async ({ page }) => {
  await page.goto('./');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("connect-src 'self' https://api.openai.com https://api.anthropic.com https://api.groq.com");
  expect(csp).not.toMatch(/script-src[^;]*unsafe/);

  // CSP 真的在執行：連到未列入的主機會被擋下。
  const blocked = await page.evaluate(async () => {
    try {
      await fetch('https://example.com/', { mode: 'no-cors' });
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked).toBe(true);
});

test('深色主題（夜觀）可用', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: '排出命盤' })).toBeVisible();
  await page.waitForFunction(() => [...document.fonts].some((face) => face.status === 'loaded'));
  const background = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(background).toBe('rgb(20, 33, 61)');
  await page.screenshot({ path: testInfo.outputPath('home-dark.png'), fullPage: true });
});

/** 外殼的狀態：誰在捲動、底部導覽列在哪裡。 */
function shellState(target: Page) {
  return target.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-scroller]')!;
    const nav = document.querySelector<HTMLElement>('.app-bottom-nav')!;
    const navStyle = getComputedStyle(nav);
    return {
      windowY: Math.round(window.scrollY),
      scrollerY: Math.round(scroller.scrollTop),
      scrollerOverflow: getComputedStyle(scroller).overflowY,
      scrollerBottom: Math.round(scroller.getBoundingClientRect().bottom),
      navPosition: navStyle.position,
      navShown: navStyle.display !== 'none',
      navTop: Math.round(nav.getBoundingClientRect().top),
      navBottom: Math.round(nav.getBoundingClientRect().bottom),
      // 頂部列：在內容區裡（跟著捲走）還是排在內容區上面（固定）。
      headerInScroller: scroller.contains(document.querySelector('header')),
      headerTop: Math.round(document.querySelector('header')!.getBoundingClientRect().top),
      viewport: window.innerHeight,
    };
  });
}

test('觸控裝置用外殼版面：只有內容區捲動，底部導覽列不靠固定定位；電腦維持整頁捲動', async ({ page, browser, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '這個測試自己設定視窗大小與指標裝置');

  // 摺疊手機外螢幕（iPhone Duo 的 Safari 約 382×580）。
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 382, height: 580 } });
  const touch = await context.newPage();
  await touch.goto('./');
  await expect(touch.getByRole('heading', { level: 1, name: '排出命盤' })).toBeVisible();

  // 導覽列是外殼的最後一列：緊接在內容區下面、貼齊畫面底部。
  let state = await shellState(touch);
  expect(state).toMatchObject({ scrollerOverflow: 'auto', navPosition: 'static', navShown: true, navBottom: 580, windowY: 0 });
  expect(state.scrollerBottom).toBe(state.navTop);
  // 導覽列那一列高 44px（這裡沒有 iPhone 的底部安全區）。
  expect(state.navBottom - state.navTop).toBe(44);

  // 整頁捲不動；捲內容區時導覽列留在原位。
  await touch.evaluate(() => window.scrollTo(0, 400));
  await scrollPageTo(touch, 400);
  state = await shellState(touch);
  expect(state).toMatchObject({ windowY: 0, scrollerY: 400, navBottom: 580 });
  // 窄螢幕的頂部列只有站名，照舊跟著內容捲走。
  expect(state).toMatchObject({ headerInScroller: true, headerTop: -400 });

  // 業主回報的操作：外螢幕 → 展開（內螢幕直向、橫向）→ 在內螢幕捲動 → 摺回外螢幕。
  await touch.setViewportSize({ width: 669, height: 867 });
  expect(await shellState(touch)).toMatchObject({ navPosition: 'static', navShown: true, navBottom: 867, windowY: 0 });
  await touch.setViewportSize({ width: 867, height: 669 });
  await scrollPageTo(touch, 300);
  // 768px 以上導覽改在頂部列，底部導覽列不顯示；內容區仍然是唯一會捲動的地方。
  expect(await shellState(touch)).toMatchObject({ navShown: false, scrollerOverflow: 'auto', scrollerBottom: 669, windowY: 0 });
  // 頂部列排在內容區上面，內容捲動時留在畫面頂端（業主回報 iPhone Duo 內螢幕橫向時導覽被捲走，v1.19.5）。
  expect(await shellState(touch)).toMatchObject({ headerInScroller: false, headerTop: 0, scrollerY: 300 });
  const topNav = touch.getByRole('navigation', { name: '主要導覽' }).locator('visible=true');
  await expect(topNav.getByRole('link', { name: '設定' })).toBeInViewport({ ratio: 1 });
  // 在頁面中段換頁：新的一頁從頂端開始。
  await topNav.getByRole('link', { name: '名詞' }).click();
  await expect(touch.getByRole('heading', { level: 1, name: '名詞小辭典' })).toBeVisible();
  expect(await shellState(touch)).toMatchObject({ scrollerY: 0, headerTop: 0 });
  await topNav.getByRole('link', { name: '排盤' }).click();
  await expect(touch.getByRole('heading', { level: 1, name: '排出命盤' })).toBeVisible();
  await touch.setViewportSize({ width: 382, height: 580 });
  await touch.waitForTimeout(1200);
  state = await shellState(touch);
  expect(state).toMatchObject({ navPosition: 'static', navShown: true, navBottom: 580, windowY: 0 });
  expect(state.scrollerBottom).toBe(state.navTop);
  await expect(touch.locator('.app-bottom-nav').getByRole('link', { name: '設定' })).toBeInViewport({ ratio: 1 });

  // 隱藏的欄位（性別的單選鈕是 sr-only、絕對定位）取得焦點時，內容區會捲到它那裡，外殼不動。
  // 內容區少了 position: relative 的話，它們不算在內容區裡，焦點過去了畫面卻不會跟著捲。
  await scrollPageTo(touch, 99999);
  await touch.getByRole('radio', { name: '女' }).focus();
  state = await shellState(touch);
  expect(state).toMatchObject({ windowY: 0, navBottom: 580 });
  expect(state.scrollerY).toBeLessThan(400);

  // 鍵盤收起後把整頁捲回原點（iOS 會為了露出輸入框把畫面往上推）；在欄位之間移動時鍵盤還開著，不動。
  const resets = () => touch.evaluate(() => (window as unknown as { __resets: number }).__resets);
  await touch.evaluate(() => {
    const counter = window as unknown as { __resets: number };
    counter.__resets = 0;
    const original = window.scrollTo.bind(window) as (x: number, y: number) => void;
    window.scrollTo = ((x: number, y: number) => {
      counter.__resets += 1;
      original(x, y);
    }) as typeof window.scrollTo;
  });
  await touch.getByLabel('稱呼').focus();
  await touch.getByLabel('年（西元）').focus();
  await touch.waitForTimeout(600);
  expect(await resets()).toBe(0);
  await touch.getByLabel('年（西元）').blur();
  await expect.poll(resets).toBe(1);

  // 列印時外殼要解開，內容照一般文件往下排，不然只印得出一個畫面的高度。
  await touch.emulateMedia({ media: 'print' });
  expect(
    await touch.evaluate(() => [getComputedStyle(document.documentElement).overflowY, getComputedStyle(document.querySelector('[data-scroller]')!).overflowY]),
  ).toEqual(['visible', 'visible']);
  await context.close();

  // 電腦（滑鼠）的窄視窗：照舊整頁捲動，導覽列固定在畫面底部。
  await page.setViewportSize({ width: 382, height: 700 });
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1, name: '排出命盤' })).toBeVisible();
  await scrollPageTo(page, 300);
  expect(await shellState(page)).toMatchObject({ scrollerOverflow: 'visible', navPosition: 'fixed', navBottom: 700, windowY: 300, scrollerY: 0 });
  // 換頁後一樣從頂端開始。
  await page.locator('.app-bottom-nav').getByRole('link', { name: '名詞' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '名詞小辭典' })).toBeVisible();
  expect(await shellState(page)).toMatchObject({ windowY: 0 });
  // 電腦的寬視窗：頂部列在頁面裡，跟著整頁捲走（沒有改）。
  await page.setViewportSize({ width: 1440, height: 900 });
  await scrollPageTo(page, 200);
  expect(await shellState(page)).toMatchObject({ headerInScroller: true, headerTop: -200, windowY: 200 });
});

