import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

// 假字串，不是任何真實金鑰。虛構的測試生日。
const FAKE_KEY = 'fake-key-for-e2e-0000000000000-wxyz';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'api.openai.com', 'api.anthropic.com', 'api.groq.com']);

type Body = { model: string; system: string; messages: { role: string; content: string }[]; stream?: boolean };

function anthropicSse(text: string): string {
  const chunks = text.match(/[\s\S]{1,12}/g) ?? [];
  const events: [string, unknown][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1234, output_tokens: 1 } },
      },
    ],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }],
    ...chunks.map((chunk): [string, unknown] => ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: chunk } }]),
    ['content_block_stop', { type: 'content_block_stop', index: 1 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 321 } }],
    ['message_stop', { type: 'message_stop' }],
  ];
  return events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');
}

const REPLIES = [
  '**結論**：命宮紫微坐守，格局穩重。\n\n- 依據：命宮紫微(廟)，會照財帛宮武曲化權\n- <b>不該被渲染的標籤</b>\n\n<followups>\n那事業方面要注意什麼？\n化忌在疾厄宮代表什麼？\n</followups>',
  '事業看官祿宮廉貞天府。\n\n<followups>\n今年適合換工作嗎？\n</followups>',
  '2030 年是庚戌年，流年命宮在官祿。',
];

async function setup(page: Page, options: { failAt?: number; replies?: string[] } = {}) {
  const bodies: Body[] = [];
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.addInitScript((key) => {
    if (!sessionStorage.getItem('e2e-seeded')) {
      localStorage.setItem('ziwei:key:anthropic', key);
      sessionStorage.setItem('e2e-seeded', '1');
    }
  }, FAKE_KEY);

  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (request.method() !== 'POST') {
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }) });
    }
    bodies.push(request.postDataJSON() as Body);
    const index = bodies.length - 1;
    if (options.failAt === index) {
      return route.fulfill({
        status: 400,
        headers: { ...CORS, 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long: 1200000 tokens > 1000000 maximum' } }),
      });
    }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: anthropicSse((options.replies ?? REPLIES)[index] ?? '好的。') });
  });
  return { bodies, requests };
}

async function castChart(page: Page) {
  await page.goto('./');
  await page.getByLabel('稱呼').fill('小明');
  await page.getByRole('radio', { name: '女' }).check({ force: true });
  await page.getByLabel('年（西元）').fill('2000');
  await page.getByLabel('月', { exact: true }).selectOption('8');
  await page.getByLabel('日', { exact: true }).selectOption('16');
  await page.getByLabel('時鐘時間').fill('04:10');
  await page.getByRole('button', { name: '排出命盤' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '小明的命盤' })).toBeVisible();
}

function panel(page: Page) {
  return page.locator('aside, #reading-section').locator('visible=true').filter({ has: page.getByRole('heading', { level: 2, name: '解讀' }) });
}

test('列印命盤與解讀：一頁列出本命盤與所有對話，列印時只剩內容、白底；不發出對外請求', async ({ page, browserName }, testInfo) => {
  const { requests } = await setup(page);
  await castChart(page);
  const reading = panel(page);
  await reading.getByRole('button', { name: '命盤總論' }).click();
  await expect(reading.getByText('命宮紫微坐守，格局穩重。')).toBeVisible();
  await reading.getByRole('button', { name: '開新對話' }).click();
  await reading.getByRole('button', { name: '事業', exact: true }).click();
  await expect(reading.getByText('事業看官祿宮廉貞天府。')).toBeVisible();

  await page.getByRole('link', { name: '列印或存成 PDF' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '列印命盤與解讀' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('存在這台裝置上的 2 段對話')).toBeVisible();
  await expect(page).toHaveTitle('紫微命盤-小明');

  const sheet = page.getByRole('article', { name: '列印內容' });
  await expect(sheet.getByRole('heading', { level: 2, name: '小明的命盤' })).toBeVisible();
  await expect(sheet.getByRole('grid', { name: '小明的命盤' }).or(sheet.locator('.chart-board'))).toBeVisible();
  // 兩段對話依時間由舊到新；提問、帶入的資料、回覆與模型都在，建議追問與原始 HTML 不會出現。
  const titles = sheet.locator('.print-conversation h2');
  await expect(titles).toHaveCount(2);
  await expect(titles.nth(0)).toContainText('請幫我看整張命盤的重點');
  await expect(sheet.getByText('已帶入：命宮')).toBeVisible();
  await expect(sheet.locator('strong', { hasText: '結論' })).toBeVisible();
  await expect(sheet.getByText('事業看官祿宮廉貞天府。')).toBeVisible();
  await expect(sheet.getByText('<followups>')).toHaveCount(0);
  await expect(sheet.getByText('那事業方面要注意什麼？')).toHaveCount(0);
  await expect(sheet.locator('b')).toHaveCount(0);
  await expect(sheet.getByText('claude-sonnet-5-5').first()).toBeVisible();
  await expect(sheet.getByText('僅供自我了解與參考')).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
  expect(results.violations).toEqual([]);

  // 說明各種裝置怎麼在列印視窗裡存成 PDF；這一段不會印出來。
  await page.getByText('怎麼存成 PDF').click();
  await expect(page.getByText('「目的地」選「另存為 PDF」')).toBeVisible();
  await expect(page.getByText('iPhone、iPad')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // 按「列印或存成 PDF」會叫出瀏覽器的列印：先試 execCommand('print')，不支援才用 window.print()。
  await page.evaluate(() => {
    const state = { command: 0, print: 0, commandWorks: true, fire: true };
    (window as unknown as { printState: typeof state }).printState = state;
    document.execCommand = () => {
      state.command += 1;
      if (state.commandWorks && state.fire) window.dispatchEvent(new Event('beforeprint'));
      return state.commandWorks;
    };
    window.print = () => {
      state.print += 1;
      if (state.fire) window.dispatchEvent(new Event('beforeprint'));
    };
  });
  const printButton = page.getByRole('button', { name: '列印或存成 PDF' });
  const stuck = page.getByText('如果列印畫面沒有出現');
  await printButton.click();
  expect(await page.evaluate(() => (window as unknown as { printState: { command: number; print: number } }).printState)).toMatchObject({ command: 1, print: 0 });
  // execCommand 不支援：改用 window.print()。
  await page.evaluate(() => ((window as unknown as { printState: { commandWorks: boolean } }).printState.commandWorks = false));
  await printButton.click();
  expect(await page.evaluate(() => (window as unknown as { printState: { command: number; print: number } }).printState)).toMatchObject({ command: 2, print: 1 });
  // 列印視窗有開（收到 beforeprint）：不顯示備援說明。
  await page.waitForTimeout(1800);
  await expect(stuck).toHaveCount(0);
  // 瀏覽器把列印擋下、沒有任何反應（iPhone 上遇到的情況）：說明改用分享選單裡的「列印」。
  await page.evaluate(() => ((window as unknown as { printState: { fire: boolean } }).printState.fire = false));
  await printButton.click();
  await expect(stuck).toBeVisible();
  await expect(page.getByText('把分享面板往上滑')).toBeVisible();
  await expect(page.getByText('不要用分享面板最上面「選項」裡的 PDF')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // 列印時：導覽列、操作區、頁尾都不印；深色主題也印成白底。
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  await expect(page.getByRole('heading', { level: 1, name: '列印命盤與解讀' })).toBeHidden();
  await expect(page.getByRole('banner')).toBeHidden();
  await expect(page.getByRole('navigation', { name: '主要導覽' }).first()).toBeHidden();
  await expect(page.getByTestId('app-version')).toBeHidden();
  await expect(sheet.getByText('事業看官祿宮廉貞天府。')).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(255, 255, 255)');
  await page.evaluate(() => document.fonts.ready);
  if (browserName === 'chromium') await page.pdf({ path: testInfo.outputPath('print.pdf'), format: 'A4', printBackground: false, preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen', colorScheme: 'light' });

  // 不放稱呼與出生資料：標題、中宮與 PDF 檔名都不含稱呼與生日。
  await page.getByLabel('不放稱呼與出生資料').check();
  await expect(sheet.getByRole('heading', { level: 2, name: '女命命盤' })).toBeVisible();
  await expect(sheet.locator('.centre-info')).not.toContainText('小明');
  await expect(sheet.locator('.centre-info')).not.toContainText('2000');
  await expect(page).toHaveTitle('紫微命盤');

  // 離開列印頁，標題還原。
  await page.getByLabel('不放稱呼與出生資料').uncheck();
  await expect(page).toHaveTitle('紫微命盤-小明');
  await page.getByRole('link', { name: '回到小明的命盤' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '小明的命盤' })).toBeVisible();
  await expect(page).toHaveTitle('紫微命盤');

  for (const url of requests) expect(ALLOWED_HOSTS.has(new URL(url).hostname)).toBe(true);
});

test('列印：沒有對話時只印命盤並說明；找不到命盤時說明', async ({ page }) => {
  await castChart(page);
  await page.getByRole('link', { name: '列印或存成 PDF' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '列印命盤與解讀' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('這張命盤還沒有存在本站的解讀。')).toBeVisible();
  await expect(page.getByText('用「複製到 ChatGPT／Claude」問的回覆沒有存在本站，不會印出來。')).toBeVisible();

  await page.goto('./#/print/doesnotexist00000');
  await expect(page.getByRole('heading', { level: 1, name: '找不到這張命盤' })).toBeVisible();
});
