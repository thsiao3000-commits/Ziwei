import { computeHoroscope } from '../chart/engine';
import { MAX_YEAR, MIN_YEAR, type ChartData, type HoroscopeData, type SavedChart } from '../chart/types';
import type { Verbosity } from '../settings/store';
import { buildSystemPrompt } from './prompts';
import { buildAttachment } from './request';
import { serializeChart, serializeYearRange, type School } from './serialize';

/**
 * 「複製提問內容」：沒有 API 金鑰、或不想多花 API 費用的人，把整包提問貼到自己的
 * ChatGPT 或 Claude 去問（v1.18.0）。本站不發出任何請求；內容和直連時送給供應商的相同，
 * 另外多附幾年的流年，因為貼過去之後的追問不會再附資料。
 */

/** 流年一覽的範圍：去年、今年與往後八年。 */
export const COPY_YEARS_BEFORE = 1;
export const COPY_YEARS_AFTER = 8;

/** 複製後可以開啟的服務。只是一般連結，網址不帶任何參數：命盤內容只走剪貼簿。 */
export const HANDOFF_SITES = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Claude', url: 'https://claude.ai/new' },
] as const;

/** 流年一覽要列的年份：不早於出生年，也不超出排盤支援的範圍。 */
export function copyYears(today: string, birthYear: number): number[] {
  const thisYear = Number(today.split('-')[0]);
  const from = Math.max(thisYear - COPY_YEARS_BEFORE, birthYear, MIN_YEAR);
  const to = Math.min(thisYear + COPY_YEARS_AFTER, MAX_YEAR);
  const years: number[] = [];
  for (let year = from; year <= to; year += 1) years.push(year);
  return years;
}

export type CopyPromptInput = {
  chart: ChartData;
  saved: SavedChart;
  /** YYYY-M-D */
  today: string;
  school: School;
  verbosity: Verbosity;
  customPerspective: string;
  /** 「提問時附上出生年月日」有沒有開 */
  includeBirthDate: boolean;
  /** 使用者的問題 */
  text: string;
  palaceNames?: readonly string[];
  selectedPalace?: number | null;
  limits?: { label: string; text: string } | undefined;
  extra?: { label: string; text: string } | undefined;
  /** 合盤：用兩張盤的資料，不附單一命盤的流年與補充資料 */
  compare?: { context: string; rules: string } | undefined;
};

/** 組出整包可以貼到別的 AI 服務的文字：解讀守則、命盤資料、流年一覽、補充資料與問題。 */
export function buildCopyPrompt(input: CopyPromptInput): string {
  const { chart, saved, today, school, compare } = input;
  const text = input.text.trim();

  let chartContext: string;
  let attachment: { label: string; text: string } | undefined;
  if (compare) {
    chartContext = compare.context;
  } else {
    const birthYear = Number(chart.solarDate.split('-')[0]);
    const entries: { year: number; horoscope: HoroscopeData }[] = [];
    for (const year of copyYears(today, birthYear)) {
      try {
        // 年中的日期：不論年分界用正月初一或立春，都落在這一年。
        entries.push({ year, horoscope: computeHoroscope(saved.input, saved.chartSettings, `${year}-7-1`) });
      } catch {
        // 算不出來的年份就不列。
      }
    }
    const base = serializeChart(chart, computeHoroscope(saved.input, saved.chartSettings, today), {
      school,
      ...(input.includeBirthDate ? { birth: saved.input } : {}),
    });
    const range = serializeYearRange(chart, entries);
    chartContext = range ? `${base}\n\n${range}` : base;
    attachment = buildAttachment({
      chart,
      saved,
      text,
      palaceNames: input.palaceNames ?? [],
      selectedPalace: input.selectedPalace ?? null,
      limits: input.limits,
      extra: input.extra,
      excludeYears: entries.map((entry) => entry.year),
    });
  }

  const system = buildSystemPrompt({
    school,
    verbosity: input.verbosity,
    customPerspective: input.customPerspective,
    today,
    chartContext,
    ...(compare ? { extraRules: compare.rules } : {}),
    target: 'paste',
  });

  return [
    '以下是紫微斗數排盤網站產生的提問內容：先是解讀守則與命盤資料，最後是我的問題。請依守則回答。',
    system,
    ...(attachment ? [`【補充資料（由排盤程式產生）】\n${attachment.text}`] : []),
    `【我的問題】\n${text}`,
  ].join('\n\n');
}
