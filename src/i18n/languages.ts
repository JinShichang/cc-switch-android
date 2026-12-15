export const LANGUAGES = [
  { id: "zh", label: "简体中文", locale: "zh-CN" },
  { id: "zh-TW", label: "繁體中文", locale: "zh-TW" },
  { id: "en", label: "English", locale: "en-US" },
  { id: "de", label: "Deutsch", locale: "de-DE" },
  { id: "ja", label: "日本語", locale: "ja-JP" },
  { id: "ko", label: "한국어", locale: "ko-KR" },
  { id: "ru", label: "Русский", locale: "ru-RU" },
  { id: "tr", label: "Türkçe", locale: "tr-TR" },
] as const;
export type Language = (typeof LANGUAGES)[number]["id"];
export const isLanguage = (value: unknown): value is Language => LANGUAGES.some(language => language.id === value);
export function languageFromLocale(locale: string): Language {
  const tag = locale.toLowerCase().replace(/_/g, "-");
  if (/^zh-(tw|hk|mo|hant)(-|$)/.test(tag)) return "zh-TW";
  const primary = tag.split("-")[0];
  return isLanguage(primary) ? primary : "en";
}
