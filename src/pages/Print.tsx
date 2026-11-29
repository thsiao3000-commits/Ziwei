import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { ChartBoard } from '../features/chart/ChartBoard';
import { CentreInfo } from '../features/chart/CentreInfo';
import { DensityControl } from '../features/chart/DensityControl';
import { computeChart } from '../features/chart/engine';
import { getChart } from '../features/chart/store';
import type { ChartData, SavedChart } from '../features/chart/types';
import { parseReply } from '../features/reading/followups';
import { Markdown } from '../features/reading/Markdown';
import { todayString } from '../features/reading/request';
import { listConversations } from '../features/reading/store';
import type { AssistantMessage, Conversation } from '../features/reading/types';
import type { Density } from '../features/settings/preferences';
import { PROVIDER_NAMES } from '../lib/llm/types';
import { APP_VERSION } from '../lib/version';

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; saved: SavedChart; chart: ChartData; conversations: Conversation[] };

const INCOMPLETE_TEXT: Record<NonNullable<AssistantMessage['incomplete']>, string> = {
  truncated: '這則回覆到達長度上限，沒有寫完。',
  stopped: '這則回覆被手動停止，沒有寫完。',
  interrupted: '這則回覆中途中斷，以上是已經收到的內容。',
};

/** 各種裝置在列印視窗裡存成 PDF 的做法。瀏覽器自己產生 PDF：文字可選取，本站不必另外嵌字型。 */
const PDF_HINTS: readonly (readonly [string, string])[] = [
  ['電腦的 Chrome、Edge', '「目的地」選「另存為 PDF」，再按「儲存」。'],
  ['Mac 的 Safari', '列印視窗下方的「PDF」選單，選「儲存為 PDF」。'],
  ['Android 的 Chrome', '印表機選「儲存為 PDF」，再按下載的圖示。'],
  ['iPhone、iPad', '先按 Safari 的分享圖示，往上滑找到「列印」；進到列印選項的畫面後，再按上方的分享圖示，選「儲存到檔案」。'],
];

/** 按鈕叫不出列印時，改走 Safari 分享面板的步驟（一般 iPhone 的操作；iPhone Duo 由業主回報需要走這條路）。 */
const SHARE_STEPS: readonly string[] = [
  '按 Safari 的分享圖示（方框加向上的箭頭）。',
  '把分享面板往上滑，略過上面的聯絡人與 App 圖示，在下面的清單裡找「列印」。清單裡沒有的話，捲到最底按「編輯動作…」把它加進去。',
  '要存成 PDF：進到列印選項的畫面後，再按一次上方的分享圖示，選「儲存到檔案」。',
];

/** ISO 時間的日期部分，寫成 2026/11/29。 */
function dateOf(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  return year && month && day ? `${year}/${Number(month)}/${Number(day)}` : '';
}

/**
 * 列印命盤與解讀（v1.19.0）：一頁列出本命盤與這張盤存在本站的所有對話，
 * 交給瀏覽器的列印功能（印到紙上或存成 PDF）。不發出任何請求。
 * 上方的操作區只在螢幕上顯示；列印樣式在 styles/print.css。
 */
export function Print() {
  const { chartId } = useParams();
  const location = useLocation();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [density, setDensity] = useState<Density>('full');
  const [anonymous, setAnonymous] = useState(() => (location.state as { anonymous?: boolean } | null)?.anonymous === true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const saved = chartId ? await getChart(chartId).catch(() => undefined) : undefined;
      if (cancelled) return;
      if (!saved) return setLoaded({ status: 'missing' });
      try {
        const chart = computeChart(saved.input, saved.chartSettings);
        const conversations = await listConversations(saved.id).catch(() => []);
        if (cancelled) return;
        // 依開始的時間由舊到新，照提問的順序讀。沒有任何訊息的對話不印。
        const ordered = conversations.filter((item) => item.messages.length > 0).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setLoaded({ status: 'ready', saved, chart, conversations: ordered });
      } catch {
        setLoaded({ status: 'missing' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [chartId]);

  // 按了列印但瀏覽器沒有開啟列印視窗時，顯示改用分享選單的說明。
  const [stuck, setStuck] = useState(false);
  const stuckTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(stuckTimer.current), []);

  /**
   * 叫出瀏覽器的列印。iPhone 的 Safari 有時會忽略 window.print()（業主在 iPhone Duo 回報按了沒反應，
   * v1.19.2），所以先用 execCommand('print')，不支援才用 window.print()。兩種都可能被瀏覽器擋下
   *（從主畫面開啟的網站、App 的內建瀏覽器），而且擋下時不會報錯：一段時間內沒有收到 beforeprint，
   * 就當成沒有開啟，顯示改用分享選單的說明。
   */
  function requestPrint() {
    setStuck(false);
    window.clearTimeout(stuckTimer.current);
    let opened = false;
    window.addEventListener(
      'beforeprint',
      () => {
        opened = true;
        window.clearTimeout(stuckTimer.current);
        setStuck(false);
      },
      { once: true },
    );
    const viaCommand = (): boolean => {
      try {
        return document.execCommand('print', false);
      } catch {
        return false;
      }
    };
    if (!viaCommand()) {
      try {
        window.print();
      } catch {
        // 被擋下：交給下面的計時器顯示說明。
      }
    }
    stuckTimer.current = window.setTimeout(() => {
      if (!opened) setStuck(true);
    }, 1500);
  }

  // 存成 PDF 時，瀏覽器用頁面標題當預設檔名。離開這一頁就還原。
  const name = loaded.status === 'ready' ? loaded.saved.input.name : '';
  useEffect(() => {
    if (!name) return;
    const previous = document.title;
    document.title = anonymous ? '紫微命盤' : `紫微命盤-${name}`;
    return () => {
      document.title = previous;
    };
  }, [anonymous, name]);

  if (loaded.status === 'loading') {
    return (
      <p role="status" className="text-ink-muted">
        讀取命盤與對話中
      </p>
    );
  }
  if (loaded.status === 'missing') {
    return (
      <section aria-labelledby="print-title">
        <h1 id="print-title" className="text-[1.75rem] md:text-[2.25rem]">
          找不到這張命盤
        </h1>
        <p className="mt-4 max-w-[34em]">這張命盤不在這台裝置上。請先排出命盤，再列印。</p>
        <p className="mt-4">
          <Link to="/" className="text-accent underline underline-offset-4">
            回到排盤
          </Link>
        </p>
      </section>
    );
  }

  const { saved, chart, conversations } = loaded;
  const gender = chart.gender === 'male' ? '男' : '女';
  const heading = anonymous ? `${gender}命命盤` : `${saved.input.name}的命盤`;

  return (
    <div>
      {/* 操作區：只在螢幕上顯示。 */}
      <section aria-labelledby="print-title" className="mb-8 border-b border-line pb-6 print:hidden">
        <p className="text-sm">
          <Link to={`/chart/${saved.id}`} className="text-accent underline underline-offset-4">
            回到{saved.input.name}的命盤
          </Link>
        </p>
        <h1 id="print-title" className="mt-2 text-[1.75rem] md:text-[2.25rem]">
          列印命盤與解讀
        </h1>
        <p className="mt-3 max-w-[34em]">
          下面就是會印出來的內容：本命盤，以及這張命盤存在這台裝置上的
          {conversations.length > 0 ? ` ${conversations.length} 段對話` : '對話（目前沒有）'}
          。按「列印或存成 PDF」會開啟瀏覽器的列印視窗，可以印到紙上，也可以存成 PDF 檔。
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
          <button type="button" onClick={requestPrint} className="rounded-control bg-accent px-4 py-2 font-kai font-bold text-accent-ink">
            列印或存成 PDF
          </button>
          <DensityControl value={density} onChange={setDensity} />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--accent)]"
              checked={anonymous}
              onChange={(event) => setAnonymous(event.target.checked)}
            />
            不放稱呼與出生資料
          </label>
        </div>
        <div role="status" className={stuck ? 'mt-3 max-w-[34em] border-l-2 border-line pl-3' : ''}>
          {stuck && (
            <>
              <p>如果列印畫面沒有出現：這個瀏覽器不讓網頁直接叫出列印（iPhone 的 Safari 會這樣）。請改用瀏覽器自己的列印，印出來的內容相同：</p>
              <ol className="mt-1 grid list-decimal gap-1 pl-5">
                {SHARE_STEPS.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="mt-1 text-sm text-ink-muted">
                不要用分享面板最上面「選項」裡的 PDF：那會把導覽列與這些說明一起印進去。其他瀏覽器請在它的選單裡找「列印」。
              </p>
            </>
          )}
        </div>
        <details className="mt-3 max-w-[34em]">
          <summary className="cursor-pointer text-accent underline underline-offset-4">怎麼存成 PDF</summary>
          <p className="mt-2">在列印視窗裡不要選印表機，改選存檔：</p>
          <ul className="mt-1 grid list-disc gap-1 pl-5">
            {PDF_HINTS.map(([device, how]) => (
              <li key={device}>
                <span className="font-kai font-bold">{device}</span>：{how}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-ink-muted">各瀏覽器的版本不同，選項的名稱可能略有出入。存出來的 PDF 文字可以選取與搜尋。</p>
        </details>
        <p className="mt-3 max-w-[34em] text-sm text-ink-muted">
          用「複製到 ChatGPT／Claude」問的回覆沒有存在本站，不會印出來。合盤的對話請到合盤頁匯出。列印在你的瀏覽器裡完成，本站不送出任何資料。
          {anonymous && '對話的內文不會自動改寫：提問或回覆裡如果寫到稱呼或生日，仍然會印出來。'}
        </p>
      </section>

      <article className="print-sheet" aria-label="列印內容">
        <header>
          <h2 className="text-[1.5rem]">{heading}</h2>
        </header>
        <div className="print-board mt-3 w-full max-w-[820px]">
          <ChartBoard
            chart={chart}
            density={density}
            selected={null}
            onSelect={() => undefined}
            label={heading}
            centre={<CentreInfo chart={chart} name={saved.input.name} anonymous={anonymous} />}
          />
        </div>

        {conversations.length === 0 ? (
          <p className="mt-6 max-w-[34em] text-ink-muted">這張命盤還沒有存在本站的解讀。</p>
        ) : (
          conversations.map((conversation) => (
            <section key={conversation.id} className="print-conversation mt-8 border-t border-line pt-5">
              <h2 className="text-[1.375rem]">{conversation.title}</h2>
              <p className="text-sm text-ink-muted">{dateOf(conversation.createdAt)}</p>
              <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5">
                {conversation.messages.map((message, index) => {
                  if (message.role === 'user') {
                    return (
                      <div key={index} className="print-question border-l-2 border-line pl-3">
                        {message.attachment && <p className="text-sm text-ink-muted">已帶入：{message.attachment.label}</p>}
                        <p className="whitespace-pre-wrap font-kai text-[1.0625rem]">{message.content}</p>
                      </div>
                    );
                  }
                  const body = parseReply(message.content).body.trim();
                  return (
                    <div key={index}>
                      {body && <Markdown text={body} />}
                      {message.incomplete && <p className="mt-2 text-sm text-ink-muted">{INCOMPLETE_TEXT[message.incomplete]}</p>}
                      {message.error && <p className="mt-2 text-sm text-ink-muted">這則回覆以錯誤結束：{message.error.message}</p>}
                      <p className="mt-2 text-sm text-ink-muted">
                        {PROVIDER_NAMES[message.provider]}　{message.model}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}

        <footer className="mt-8 border-t border-line-soft pt-3 text-sm text-ink-muted">
          <p>紫微斗數解讀僅供自我了解與參考，不能取代醫療、法律或財務專業意見。</p>
          <p>
            列印日期：{dateOf(todayString())}　工具：紫微命盤 {APP_VERSION}
          </p>
        </footer>
      </article>
    </div>
  );
}
