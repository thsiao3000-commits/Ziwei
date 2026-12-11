import { useEffect, useSyncExternalStore, type RefObject } from 'react';

/**
 * 觸控裝置的外殼版面（v1.19.4，樣式在 styles/shell.css）要靠程式補的兩件事。
 *
 * 1. 旋轉、摺疊或展開之後，把內容區捲 1px 再捲回來。iOS 的 Safari 在畫面大小改變後，有時不會重新計算
 *    貼在底部的元素，要等使用者捲動才歸位（業主在 iPhone Duo 上回報，v1.17.1；WebKit bug 144913 的症狀
 *    與做法相同）。底部導覽列現在是一般區塊，不受影響；提問輸入列仍然是貼在內容區底部（sticky），所以保留。
 * 2. 鍵盤收起後把整頁捲回原點。外殼版面的整頁不能捲動，但 iOS 為了露出輸入框會把整個畫面往上推，
 *    鍵盤收起後有時不會推回來，導覽列就留在畫面外。
 *
 * 電腦（滑鼠）不套用外殼版面，兩件事都不做。
 */
const TOUCH_QUERY = '(pointer: coarse)';
/** 觸控裝置而且寬 768px 以上（Tailwind 的 md）：導覽在頂部列，沒有底部導覽列。 */
const TOP_NAV_QUERY = '(pointer: coarse) and (min-width: 48rem)';
const DELAYS = [150, 500, 1000] as const;
/** 等鍵盤收起的動畫，也讓焦點有時間移到下一個欄位。 */
const KEYBOARD_DELAY = 350;

function nudge(scroller: HTMLElement) {
  const y = scroller.scrollTop;
  const max = scroller.scrollHeight - scroller.clientHeight;
  if (max <= 0) return;
  const moved = y >= max ? y - 1 : y + 1;
  scroller.scrollTop = moved;
  requestAnimationFrame(() => {
    // 使用者這時剛好在捲動就不拉回去，免得畫面跳一下。
    if (Math.abs(scroller.scrollTop - moved) < 1) scroller.scrollTop = y;
  });
}

function isField(element: Element | null): boolean {
  return element !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName);
}

function subscribeTopNav(onChange: () => void) {
  const query = window.matchMedia(TOP_NAV_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/**
 * 頂部列要不要固定在內容區外面（v1.19.5，業主回報 iPhone Duo 內螢幕橫向時頂部的導覽會被捲走）。
 * 觸控裝置寬 768px 以上時導覽在頂部列：把它排在內容區上面，和底部導覽列一樣不靠固定定位。
 * 比較窄時頂部列只有站名，導覽在底部，頂部列照舊跟著內容捲走，把畫面留給內容。
 */
export function useTopNavPinned(): boolean {
  return useSyncExternalStore(subscribeTopNav, () => window.matchMedia(TOP_NAV_QUERY).matches);
}

export function useTouchShell(scroller: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const touch = window.matchMedia(TOUCH_QUERY);
    let timers: number[] = [];
    let keyboardTimer = 0;
    let width = window.innerWidth;

    const repair = () => {
      if (!touch.matches) return;
      for (const timer of timers) window.clearTimeout(timer);
      // 旋轉的動畫要一點時間，而且瀏覽器更新畫面大小的時機不固定：隔幾段時間各做一次。
      timers = DELAYS.map((delay) =>
        window.setTimeout(() => {
          if (scroller.current) nudge(scroller.current);
        }, delay),
      );
    };
    // 鍵盤彈出、Safari 收起網址列也會觸發 resize，但那時寬度不變；只有寬度變了（旋轉、摺疊或展開）才處理。
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      repair();
    };
    const onFocusOut = () => {
      if (!touch.matches) return;
      window.clearTimeout(keyboardTimer);
      keyboardTimer = window.setTimeout(() => {
        // 焦點移到另一個欄位時鍵盤還開著，不動。
        if (!isField(document.activeElement)) window.scrollTo(0, 0);
      }, KEYBOARD_DELAY);
    };

    window.addEventListener('orientationchange', repair);
    window.addEventListener('resize', onResize);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('orientationchange', repair);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('focusout', onFocusOut);
      for (const timer of timers) window.clearTimeout(timer);
      window.clearTimeout(keyboardTimer);
    };
  }, [scroller]);
}
