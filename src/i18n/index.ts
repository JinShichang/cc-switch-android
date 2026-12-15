import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { isLanguage, languageFromLocale, LANGUAGES, type Language } from "./languages";
import zh from "./zh.json";
import en from "./en.json";
import de from "./de.json";
import ja from "./ja.json";
import ko from "./ko.json";
import ru from "./ru.json";
import tr from "./tr.json";
import zhTW from "./zh-TW.json";
import mobile from "./mobile.json";

function initialLanguage(): Language {
  try {
    const stored = localStorage.getItem("language");
    if (isLanguage(stored)) return stored;
  } catch { /* Storage may be unavailable in a browser preview. */ }
  return languageFromLocale(navigator.language || navigator.languages?.[0] || "en");
}
const translations = { zh, en, de, ja, ko, ru, tr, "zh-TW": zhTW };
const resources = Object.fromEntries(LANGUAGES.map(({ id }) => [id, {
  translation: translations[id],
  mobile: mobile[id],
}]));
const syncLanguage = (language: string) => {
  document.documentElement.lang = language === "zh" ? "zh-CN" : language;
  try { localStorage.setItem("language", language); } catch { /* Keep the current session usable. */ }
};
i18n.on("languageChanged", syncLanguage);
i18n.use(initReactI18next).init({
  lng: initialLanguage(),
  supportedLngs: LANGUAGES.map(language => language.id),
  fallbackLng: "en",
  load: "currentOnly",
  resources,
  interpolation: { escapeValue: false },
  initImmediate: false,
  react: { useSuspense: false },
});
/** Android-only text. Use useTranslation() in the caller to subscribe to language changes. */
export const mt = (source: string, values?: Record<string, unknown>): string =>
  i18n.t(source, { ...values, ns: "mobile", keySeparator: false, defaultValue: source });
export const changeLanguage = (language: string) => isLanguage(language) ? i18n.changeLanguage(language) : Promise.resolve();
export const currentLocale = () => LANGUAGES.find(language => language.id === i18n.language)?.locale ?? "en-US";
export { LANGUAGES } from "./languages";
export default i18n;
