import { Fragment, useId, useState } from 'react';
import { Link } from 'react-router';
import { ChipRow } from '../../components/ChipRow';
import { usePreferences, type AskMode } from '../settings/preferences';
import { useSettings } from '../settings/store';
import { CopyDisclosure, CopyOutcome, useCopyHandoff } from './CopyHandoff';
import { palacePrompt, QUICK_PROMPTS, type QuickPrompt } from './prompts';
import { SCHOOL_NAME, type School } from './serialize';
import type { Reading } from './useReading';

/** 需要另外附上程式算好的資料的快捷提問（例如流月財運）；排在 afterId 那一則後面。 */
export type QuickAction = { id: string; label: string; afterId: string; ask: () => { message: string; extra: { label: string; text: string } } };

// 表單欄位一律 16px：iPhone 的 Safari 會在點到字級更小的欄位時自動放大整頁，而且不會縮回去。
export const selectClass = 'min-w-0 rounded-control border border-line bg-bg px-2 py-1 text-base text-ink';

const PERSPECTIVES: readonly School[] = ['sanhe', 'feixing', 'panel', 'custom'];

const MODES: readonly { value: AskMode; label: string }[] = [
  { value: 'direct', label: '用金鑰直接問' },
  { value: 'copy', label: '複製到 ChatGPT／Claude' },
];

/** 有金鑰的人可以選：用金鑰直接問，或複製提問內容貼到訂閱的服務（不花 API 費用）。 */
export function AskModeToggle({ disabled = false }: { disabled?: boolean }) {
  const askMode = usePreferences((state) => state.askMode);
  const setAskMode = usePreferences((state) => state.setAskMode);
  return (
    <div role="group" aria-label="提問方式" className="flex flex-wrap items-center gap-2">
      <span className="font-kai text-ink-muted">提問方式</span>
      {MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          className="chip"
          aria-pressed={askMode === mode.value}
          disabled={disabled}
          onClick={() => setAskMode(mode.value)}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}

type PerspectiveProps = { id: string; value: School; disabled?: boolean; onChange: (school: School) => void };

export function PerspectiveSelect({ id, value, disabled = false, onChange }: PerspectiveProps) {
  const customPerspective = useSettings((state) => state.customPerspective);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="font-kai text-ink-muted">
        視角
      </label>
      <select id={id} className={selectClass} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as School)}>
        {PERSPECTIVES.map((school) => (
          <option key={school} value={school}>
            {SCHOOL_NAME[school]}
          </option>
        ))}
      </select>
      {value === 'custom' && !customPerspective.trim() && (
        <p className="basis-full text-sm text-ink-muted">
          還沒有填自訂視角的內容，會先用三合派解讀。可以到 <Link to="/settings" className="text-accent underline underline-offset-4">設定頁的「排盤」</Link> 填寫。
        </p>
      )}
    </div>
  );
}

type Props = {
  reading: Reading;
  /** 有沒有設定任何金鑰：有的話顯示提問方式的切換，沒有的話說明怎麼設定 */
  hasKey: boolean;
  selectedPalaceName: string | null;
  headingId: string;
  perspective: School;
  onPerspectiveChange: (school: School) => void;
  attachedLimits: string | null;
  quickPrompts?: readonly QuickPrompt[] | undefined;
  quickActions: readonly QuickAction[];
  title: string;
  subject: string;
};

/**
 * 解讀面板的「複製」模式：按快捷提問或寫下問題，就把整包提問內容複製到剪貼簿，
 * 由使用者貼到自己的 ChatGPT 或 Claude。不送出任何請求，也不存成對話。
 */
export function CopyPanel({
  reading,
  hasKey,
  selectedPalaceName,
  headingId,
  perspective,
  onPerspectiveChange,
  attachedLimits,
  quickPrompts,
  quickActions,
  title,
  subject,
}: Props) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const { result, copy } = useCopyHandoff();
  // 剛剛複製的是哪一個題目：那一顆按鈕變色，讓使用者看得出按到了哪一題。複製自己寫的問題時清掉。
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const quicks: QuickPrompt[] = quickPrompts ? [...quickPrompts] : [...(selectedPalaceName ? [palacePrompt(selectedPalaceName)] : []), ...QUICK_PROMPTS];
  const attached = reading.copyIncludesYears ? [selectedPalaceName, attachedLimits].filter(Boolean) : [];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <h2 id={headingId} className="text-[1.5rem]">
        {title}
      </h2>
      {hasKey ? (
        <AskModeToggle />
      ) : (
        <p className="max-w-[34em]">
          還沒有設定 API 金鑰。有 ChatGPT 或 Claude 的帳號，可以把提問內容複製過去問。命盤本身不需要金鑰就能完整使用。
        </p>
      )}

      <PerspectiveSelect id={`${id}-perspective`} value={perspective} onChange={onPerspectiveChange} />

      <div>
        <p id={`${id}-quick`} className="mb-1 text-sm text-ink-muted">
          點一個題目就複製
        </p>
        <ChipRow role="group" aria-labelledby={`${id}-quick`} count={quicks.length + quickActions.length}>
          {quicks.map((quick) => (
            <Fragment key={quick.id}>
              <button
                type="button"
                className="chip"
                data-copied={copiedId === quick.id || undefined}
                onClick={() => {
                  setCopiedId(quick.id);
                  void copy(`「${quick.label}」的提問內容`, reading.copyText(quick.message, quick));
                }}
              >
                {quick.label}
              </button>
              {quickActions
                .filter((action) => action.afterId === quick.id)
                .map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    className="chip"
                    data-copied={copiedId === action.id || undefined}
                    onClick={() => {
                      setCopiedId(action.id);
                      const { message, extra } = action.ask();
                      void copy(`「${action.label}」的提問內容`, reading.copyText(message, { palaces: [] }, { extra }));
                    }}
                  >
                    {action.label}
                  </button>
                ))}
            </Fragment>
          ))}
        </ChipRow>
      </div>

      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          setCopiedId(null);
          void copy('你的提問內容', reading.copyText(draft));
        }}
      >
        <label htmlFor={`${id}-input`} className="text-sm text-ink-muted">
          或自己寫問題
        </label>
        {attached.length > 0 && <p className="text-sm text-ink-muted">會一併帶入：{attached.join('、')}</p>}
        <div className="flex items-end gap-2">
          <textarea
            id={`${id}-input`}
            className="max-h-40 min-h-[2.75rem] flex-1 resize-y rounded-control border border-line bg-bg px-3 py-2 font-serif text-base leading-normal text-ink"
            rows={draft.includes('\n') ? 4 : 1}
            value={draft}
            placeholder="輸入問題"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" disabled={!draft.trim()} className="rounded-control bg-accent px-4 py-2 font-kai font-bold text-accent-ink disabled:opacity-50">
            複製提問內容
          </button>
        </div>
      </form>

      <CopyOutcome result={result} />
      <CopyDisclosure subject={subject} withYears={reading.copyIncludesYears} />

      {!hasKey && (
        <p className="max-w-[34em]">
          想在這裡直接問、保留對話紀錄，要先設定你自己的 OpenAI、Claude 或 Groq API 金鑰。
          <Link to="/settings" className="ml-1 text-accent underline underline-offset-4">
            前往設定
          </Link>
        </p>
      )}
    </div>
  );
}
