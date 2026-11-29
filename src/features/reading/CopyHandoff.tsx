import { useCallback, useState } from 'react';
import { useSettings } from '../settings/store';
import { HANDOFF_SITES } from './copyPrompt';

/**
 * 「複製提問內容」共用的介面：複製、複製後的說明與連結、會複製什麼的說明。
 * 命盤頁與合盤的解讀面板、流月財運一覽、時辰對照都用這一組。
 */

export type CopyResult = {
  /** false：瀏覽器不讓寫入剪貼簿，改請使用者自己選取複製 */
  ok: boolean;
  /** 接在「已複製」後面的說法，例如「「事業」的提問內容」 */
  what: string;
  text: string;
};

export function useCopyHandoff() {
  const [result, setResult] = useState<CopyResult | null>(null);
  const copy = useCallback(async (what: string, text: string) => {
    try {
      // LINE、Facebook 等內建瀏覽器常常沒有剪貼簿可用：失敗就把全文攤開讓使用者自己複製。
      await navigator.clipboard.writeText(text);
      setResult({ ok: true, what, text });
    } catch {
      setResult({ ok: false, what, text });
    }
  }, []);
  return { result, copy };
}

const linkClass = 'text-accent underline underline-offset-4';

/** 複製後的狀態、兩個服務的連結，以及可以展開看的全文。 */
export function CopyOutcome({ result }: { result: CopyResult | null }) {
  return (
    <div className="max-w-[34em]" data-testid="copy-outcome">
      <p role="status" className={result && !result.ok ? 'border-l-2 border-danger pl-3' : ''}>
        {result &&
          (result.ok
            ? `已複製${result.what}。到 ChatGPT 或 Claude 開一個新對話，貼上後送出。`
            : '這個瀏覽器不允許自動複製。請點一下下面的文字框（會全選），自己複製後貼到 ChatGPT 或 Claude。')}
      </p>
      {result && (
        <>
          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {HANDOFF_SITES.map((site) => (
              <a key={site.name} href={site.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
                開啟 {site.name}（另開分頁）
              </a>
            ))}
          </p>
          <details key={result.text} open={!result.ok || undefined} className="mt-2">
            <summary className="cursor-pointer text-ink-muted">看看複製了什麼</summary>
            <textarea
              readOnly
              aria-label="提問內容全文"
              rows={10}
              value={result.text}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 w-full rounded-control border border-line bg-bg px-3 py-2 font-serif text-base leading-normal text-ink"
            />
          </details>
        </>
      )}
    </div>
  );
}

/** 會複製什麼、貼上之後由誰處理。 */
export function CopyDisclosure({ subject = '命盤內容', withYears = true }: { subject?: string; withYears?: boolean }) {
  const includeBirthDate = useSettings((state) => state.includeBirthDate);
  return (
    <p className="max-w-[34em] text-sm text-ink-muted">
      複製的內容包含解讀守則、你的問題與{subject}
      {includeBirthDate ? '（含四柱、稱呼與出生年月日）' : '（含四柱干支，不含稱呼與出生年月日）'}
      {withYears && '，以及去年到往後八年的流年'}
      。貼上送出後，由 ChatGPT 或 Claude 依你在那邊的帳號設定處理；本站不會收到，也不會保存回覆。
    </p>
  );
}

type CopyAskProps = {
  /** 按鈕文字 */
  label: string;
  /** 接在「已複製」後面的說法 */
  what: string;
  /** 沒有金鑰時這是主要按鈕；有金鑰時是次要按鈕 */
  primary: boolean;
  disabled?: boolean;
  build: () => string;
};

/** 單一顆「複製…的提問」按鈕，加上複製後的說明（流月財運一覽、時辰對照用）。 */
export function CopyAsk({ label, what, primary, disabled = false, build }: CopyAskProps) {
  const { result, copy } = useCopyHandoff();
  return (
    <div className="mt-3 grid gap-3">
      <p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void copy(what, build())}
          className={
            primary
              ? 'rounded-control bg-accent px-4 py-2 font-kai font-bold text-accent-ink disabled:opacity-60'
              : 'rounded-control border border-line px-4 py-2 font-kai disabled:border-line-soft disabled:text-ink-muted'
          }
        >
          {label}
        </button>
      </p>
      <CopyOutcome result={result} />
      <CopyDisclosure />
    </div>
  );
}
