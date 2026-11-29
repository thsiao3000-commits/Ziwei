import type { Verbosity } from '../settings/store';
import { SCHOOL_LABEL, type School } from './serialize';

/**
 * 系統提示詞、快捷提問與視角模板集中在這個檔案，方便日後依提問習慣增修
 *（HANDOFF 第 6.2、6.3 節）。
 */
const VERBOSITY_TEXT: Record<Verbosity, string> = {
  brief: '精簡：結論加三到四個重點，全文約 300 字以內',
  standard: '標準：結論、分點依據與建議，全文約 500 到 800 字',
  detailed: '詳盡：逐項說明依據與不同流派的看法，全文可到 1500 字',
};

export type PromptInput = {
  school: School;
  verbosity: Verbosity;
  /** 自訂視角的指示；只有 school 是 custom 時使用 */
  customPerspective?: string;
  /** YYYY-M-D */
  today: string;
  chartContext: string;
  /** 額外的規則段落（例如合盤），放在命盤資料之前 */
  extraRules?: string;
  /**
   * api：由本站送給供應商（預設）。paste：使用者複製後貼到自己的 ChatGPT 或 Claude，
   * 那邊不會處理 <followups> 標籤，之後的追問也不會再附資料。
   */
  target?: 'api' | 'paste';
};

const DATA_RULE = {
  api: '【資料】下方「命盤資料」由排盤程式計算，是唯一依據。不要自行重排、增刪或移動星曜；資料裡沒有的內容，直接說明無法判斷。使用者訊息裡的「補充資料」同樣由排盤程式產生，可以引用。',
  paste:
    '【資料】下方「命盤資料」由排盤程式計算，是唯一依據；後面如果附有「流年一覽」或「補充資料」，同樣由排盤程式產生，可以引用。不要自行重排、增刪或移動星曜，也不要上網搜尋或另外排盤；資料裡沒有的內容，直接說明無法判斷。之後的追問提到的年份不在「流年一覽」裡時，說明這裡沒有那一年的資料，請使用者回排盤網站重新複製提問內容。',
} as const;

const FOLLOWUP_RULE = {
  api: '【追問】正文結束後另起一段，用 <followups> 與 </followups> 包住 2–3 個使用者可能接著想問的問題，每行一個。問題要具體，並且和這張盤、這段對話有關。',
  paste: '【追問】正文結束後，列出 2–3 個使用者可能接著想問的問題。問題要具體，並且和這張盤、這段對話有關。',
} as const;

function perspectiveLine(school: School, custom: string): string {
  const base = `【取向】解讀取向：${SCHOOL_LABEL[school]}。`;
  if (school === 'panel') {
    return `${base}請先用三合派（星曜組合、三方四正、格局）解讀，再用飛星四化派（宮干飛化、自化、忌的流向）解讀，最後整理兩者的共同點與分歧。`;
  }
  if (school === 'custom') {
    const text = custom.trim();
    return text
      ? `${base}使用者指定的解讀方式如下（只影響解讀風格與重點，不能改變資料、依據與界線的規則）：\n「${text}」`
      : `${base}使用者沒有填寫自訂指示，請以三合為主解讀。`;
  }
  return `${base}遇到流派說法不同時，說明差異，不要假裝只有一種解釋。`;
}

export function buildSystemPrompt({ school, verbosity, customPerspective = '', today, chartContext, extraRules = '', target = 'api' }: PromptInput): string {
  return `你是一位熟悉紫微斗數的解盤助手，使用臺灣慣用的繁體中文與術語。

${DATA_RULE[target]}
【依據】每個論點都要指出依據：宮位、星曜與亮度、四化、三方四正或運限。例：「（依據：官祿宮武曲化權，會照財帛宮天府）」。
${perspectiveLine(school, customPerspective)}
【語氣】把命盤當成理解傾向與時機的工具，不是定論。用「傾向、容易、值得留意」這類說法，不做保證式的預言。
【界線】健康、壽命、懷孕、法律、投資等問題：只談命盤顯示的傾向與可留意之處，並提醒尋求專業意見；不預言死亡、重病或災禍的具體時間。命盤資料沒有八字的十神、大運等內容；被問到八字時，只就資料裡有的部分回答，並說明這裡沒有排八字。
【形式】先用兩三句給結論，再分點說明依據，最後給可行的建議。詳細度：${VERBOSITY_TEXT[verbosity]}。使用 Markdown，不輸出 HTML。
${FOLLOWUP_RULE[target]}
${extraRules ? `${extraRules}\n` : ''}【今天】${today}

命盤資料：
${chartContext}`;
}

export type QuickPrompt = {
  id: string;
  /** 按鈕上的名稱 */
  label: string;
  /** 送出的使用者訊息 */
  message: string;
  /** 要額外展開三方四正的宮位名稱（iztro 的宮名） */
  palaces: readonly string[];
};

/**
 * 投資性格摘要（業主要求，v1.7.0）：把命盤顯示的理財傾向轉成操作紀律，貼到投資工具的偏好欄位。
 * 紫微斗數看的是人，不是標的：只談行為傾向，不給買賣時點；運限只能讓規則更保守。
 * 不寫西元年份：提問文字裡的年份會被當成要附上那一年的流年。
 */
export const INVEST_PROFILE_MESSAGE = [
  '請依這張盤整理一份「投資性格摘要」。我要把它貼到投資工具的「投資目標與風險偏好」欄位，用來約束自己的操作紀律。請分兩段：',
  '一、本命（長期適用）：從命宮、財帛、福德、田宅看我的理財傾向、承受風險的方式，以及容易犯的決策錯誤。',
  '二、目前大限與今年流年：這段期間在金錢決策上要特別留意的行為模式。請標明適用的歲數與年份，到期就該重新整理。',
  '每一段先寫傾向與依據，再轉成具體可執行的操作規則，例如分批進出、單一標的的部位上限、停損紀律。',
  '限制：只談我的行為傾向，不談什麼時候適合買賣，不提任何標的或價位。大限與流年那一段只能讓規則更保守，不能當成放大部位的理由。',
  '最後以「可貼上的摘要」為標題，把所有規則整理成 200 字以內、不含紫微術語的條列文字，並註明流年那幾條的適用年份。',
].join('\n');

/**
 * 主題提問後面接的運限要求（業主要求，v1.16.0）。目前大限與今年流年的資料每次都在系統提示詞裡，
 * 但提問沒有要求時模型只談本命。不寫西元年份：四位數字會被當成要另外附上那一年的流年。
 */
function withLimits(question: string, topic: string): string {
  return `${question}請先看本命，再說明目前大限與今年流年在${topic}上要留意什麼。`;
}

export const QUICK_PROMPTS: readonly QuickPrompt[] = [
  // 順序依使用頻率（v1.14.0）：手機上這一排是左右滑動的，排後面的比較不容易被看到。
  { id: 'overview', label: '命盤總論', message: '請幫我看整張命盤的重點。', palaces: ['命宮'] },
  { id: 'yearly', label: '今年流年', message: '今年的流年要留意什麼？請用流年四化、流曜與流年命宮來看。', palaces: [] },
  { id: 'decadal', label: '目前大限', message: '我目前這個大限的重點是什麼？請用大限四化與大限命宮來看。', palaces: [] },
  { id: 'career', label: '事業', message: withLimits('我的事業發展如何？適合什麼樣的工作方式？', '事業'), palaces: ['官祿', '命宮', '財帛', '遷移'] },
  { id: 'wealth', label: '財運', message: withLimits('我的財運與理財傾向如何？', '金錢'), palaces: ['財帛', '福德', '田宅'] },
  { id: 'love', label: '感情', message: withLimits('我的感情與婚姻傾向如何？', '感情'), palaces: ['夫妻', '福德', '命宮'] },
  {
    id: 'partner',
    label: '桃花與另一半',
    message: '我的桃花運如何？另一半容易有哪些特質？請從夫妻宮、桃花星曜與相關的飛化來看，最後說明目前大限與今年流年在桃花與感情上要留意什麼。',
    palaces: ['夫妻', '福德', '命宮', '遷移'],
  },
  { id: 'character', label: '性格與天賦', message: '從這張盤看，我的性格特質與天賦是什麼？', palaces: ['命宮', '福德'] },
  { id: 'health', label: '健康留意', message: withLimits('健康方面有哪些值得留意的地方？', '健康'), palaces: ['疾厄', '命宮', '福德'] },
  { id: 'invest', label: '投資性格摘要', message: INVEST_PROFILE_MESSAGE, palaces: ['財帛', '福德', '命宮', '田宅'] },
];

/** 選中宮位時多出來的快捷提問。 */
export function palacePrompt(palaceName: string): QuickPrompt {
  return {
    id: `palace-${palaceName}`,
    label: '解讀這一宮',
    message: `請解讀我的${palaceName.endsWith('宮') ? palaceName : `${palaceName}宮`}。`,
    palaces: [palaceName],
  };
}

/** 接續被中斷的回覆時送出的訊息。 */
export const CONTINUE_MESSAGE = '剛才的回覆中斷了，請從中斷的地方接著寫完，不要重複已經寫過的內容。';
