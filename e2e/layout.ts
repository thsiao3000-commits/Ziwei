import type { Page } from '@playwright/test';

/*
 * 觸控裝置用外殼版面（src/styles/shell.css）：整頁不捲動，捲動的是外殼裡的內容區（[data-scroller]）。
 * 電腦維持整頁捲動。量版面的測試用這裡的函式，兩種情況都量得到。
 */

/** 頁面水平溢出多少 px（0 以下表示沒有）。內容區與整頁都量，取大的。 */
export function overflowX(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const scroller = document.querySelector('[data-scroller]');
    return Math.max(root.scrollWidth - root.clientWidth, scroller ? scroller.scrollWidth - scroller.clientWidth : 0);
  });
}

/** 把頁面直向捲到指定位置：外殼版面捲內容區，否則捲整頁。 */
export function scrollPageTo(page: Page, top: number): Promise<void> {
  return page.evaluate((y) => {
    const scroller = document.querySelector<HTMLElement>('[data-scroller]');
    if (scroller && getComputedStyle(scroller).overflowY !== 'visible') scroller.scrollTop = y;
    else window.scrollTo(0, y);
  }, top);
}
