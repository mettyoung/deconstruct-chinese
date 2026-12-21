import type { TranslateRequest } from "./request";

// Moved word for word from the app's OpenAiCompatibleTranslator. Installed apps parse
// both reply formats: "<translation>|||<pinyin>" and the breakdown JSON.

const SIMPLIFIED = "Simplified Chinese (简体中文)";
const TRADITIONAL = "Traditional Chinese (繁體中文)";
const DELIMITER = "|||";

export interface Message {
  role: "system" | "user";
  content: string;
}

export function messagesFor(request: TranslateRequest): Message[] {
  const variant = request.useSimplified ? SIMPLIFIED : TRADITIONAL;
  if (request.mode === "stream") {
    return [
      {
        role: "system",
        content:
          "You are a translator. Follow the output format exactly. " +
          "No labels, no quotes, no explanations, no extra words.",
      },
      { role: "user", content: streamPrompt(request, variant) },
    ];
  }
  return request.toEnglish
    ? [
        {
          role: "system",
          content:
            "You are a professional Chinese language teacher and translator. " +
            "Translate Chinese text into English, and provide a detailed Chinese vocabulary breakdown. " +
            "Respond ONLY with valid JSON.",
        },
        { role: "user", content: promptToEnglish(request, variant) },
      ]
    : [
        {
          role: "system",
          content:
            `You are a professional translator and language teacher specializing in ${variant}. ` +
            `Translate English into ${variant} and provide a vocabulary breakdown. Respond ONLY with valid JSON.`,
        },
        { role: "user", content: promptToChinese(request, variant) },
      ];
}

function streamPrompt({ text, toEnglish }: TranslateRequest, variant: string): string {
  return toEnglish
    ? "Translate the following Chinese to English.\n" +
        `Output exactly: <English translation>${DELIMITER}<pinyin with tone marks of the Chinese input>\n\n` +
        `Chinese:\n${text}`
    : `Translate the following English to ${variant}.\n` +
        `Output exactly: <${variant} translation>${DELIMITER}<pinyin with tone marks of that translation>\n\n` +
        `English:\n${text}`;
}

function promptToChinese(
  { text, useSimplified, includeGrammarNote }: TranslateRequest,
  variant: string,
): string {
  const scriptRule = useSimplified
    ? "translatedText must use Simplified Chinese characters (简体中文), never Traditional."
    : "translatedText must use Traditional Chinese characters (繁體中文), never Simplified.";
  const grammarField = includeGrammarNote
    ? '"grammarNote": "one sentence in English describing the Chinese sentence structure and grammar used",\n  '
    : "";
  const grammarRule = includeGrammarNote
    ? "- grammarNote must be in English, describing the grammar of the Chinese output.\n"
    : "";
  return `Translate the following English text into ${variant}.

Input: "${text}"

Return this exact JSON:
{
  "translatedText": "the full translation in ${variant}",
  "phoneticText": "pinyin with tone marks for the entire translatedText",
  ${grammarField}"vocabulary": [
    {
      "word": "the Traditional Chinese form of this word",
      "simplified": "the Simplified Chinese form — omit this field only if traditional and simplified are identical",
      "phonetic": "pinyin with tone marks for this word",
      "meaning": "English meaning of this word"
    }
  ]
}

Rules:
- ${scriptRule}
- phoneticText and every vocabulary phonetic must be pinyin with tone marks.
${grammarRule}- vocabulary must segment translatedText into natural words, not individual characters. Multi-character words must appear as a single vocabulary entry. Do not split compound words.
- vocabulary covers every word in translatedText in order — do not skip any.
- word is ALWAYS the Traditional Chinese form regardless of the preferred script. simplified is ALWAYS the Simplified Chinese form, omitted only when the characters are identical.
- Return ONLY the JSON, nothing else.`;
}

function promptToEnglish({ text, includeGrammarNote }: TranslateRequest, variant: string): string {
  const grammarField = includeGrammarNote
    ? '"grammarNote": "one sentence in English describing the Chinese sentence structure and grammar",\n  '
    : "";
  const grammarRule = includeGrammarNote
    ? "- grammarNote must be in English, describing the grammar of the Chinese input.\n"
    : "";
  return `Translate the following Chinese text into English. The input may be Traditional Chinese, Simplified Chinese, or a mix.

Input: "${text}"

Return this exact JSON:
{
  "traditionalChineseText": "the input normalized to ${variant}",
  "translatedText": "the full translation in English",
  "phoneticText": "pinyin with tone marks for traditionalChineseText",
  ${grammarField}"vocabulary": [
    {
      "word": "the Traditional Chinese form of this word",
      "simplified": "the Simplified Chinese form — omit this field only if traditional and simplified are identical",
      "phonetic": "pinyin with tone marks for this word",
      "meaning": "English meaning of this word"
    }
  ]
}

Rules:
- traditionalChineseText must use ${variant} characters.
- phoneticText is the pinyin of traditionalChineseText, not the English translation.
${grammarRule}- vocabulary must segment traditionalChineseText into natural words, not individual characters. Multi-character words must appear as a single vocabulary entry. Do not split compound words.
- vocabulary covers every word in traditionalChineseText in order — do not skip any.
- word is ALWAYS the Traditional Chinese form regardless of the preferred script. simplified is ALWAYS the Simplified Chinese form, omitted only when the characters are identical.
- Return ONLY the JSON, nothing else.`;
}
