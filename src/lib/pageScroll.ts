import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/** 網址的第一段代表哪一頁：/chart/abc 是 chart，首頁是空字串。 */
function pageOf(pathname: string): string {
  return pathname.split('/')[1] ?? '';
}

/**
 * 換到另一頁時從頁面頂端開始（v1.19.5）。
 *
 * 路由本身不管捲動位置，所以原本換頁後會停在上一頁捲到的地方。導覽固定在畫面上之後（觸控裝置的底部導覽列、
 * 寬螢幕的頂部列），在頁面中段就點得到導覽，新的一頁會從中段開始顯示。
 *
 * - 只在「頁」變了才處理：同一頁裡換參數（合盤選命盤、名詞頁選條目）不動。
 * - 上一頁、下一頁不處理，和以前一樣交給瀏覽器。
 * - 用 layout effect：比頁面自己的捲動早執行，名詞頁進頁後捲到指定條目的動作才不會被蓋掉。
 * - 整頁與內容區都捲：電腦捲的是整頁，觸控裝置的外殼版面捲的是內容區（styles/shell.css）。
 */
export function useScrollTopOnNavigate(scroller: RefObject<HTMLElement | null>) {
  const page = pageOf(useLocation().pathname);
  const navigationType = useNavigationType();
  const lastPage = useRef(page);
  useLayoutEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    if (navigationType === 'POP') return;
    window.scrollTo(0, 0);
    scroller.current?.scrollTo(0, 0);
  }, [page, navigationType, scroller]);
}
