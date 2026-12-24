"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { startPageTranslator } from "../../lib/site-language/page-translator";
import { createTranslator, type Dictionary } from "../../lib/site-language/translate";
import { useSaveSiteLanguage, useSiteLanguage } from "../../lib/site-language/use-site-language";

const HTML_LANG = { EN: "en-IN", HI: "hi-IN", HINGLISH: "hi-Latn-IN" } as const;

/** Shows every page in the chosen language. Nothing is loaded or changed for English. */
export function SiteLanguage() {
  const { language } = useSiteLanguage();
  useSaveSiteLanguage();
  const pathname = usePathname() ?? "/";
  // Shop owner, employee and FastQue staff pages are not translated yet; a half-translated page is worse.
  const wanted = /^\/(dashboard|employee|work)(\/|$)/.test(pathname) ? "EN" : language;

  useEffect(() => {
    if (wanted === "EN") return undefined;
    let stop: (() => void) | undefined;
    let cancelled = false;
    import("../../lib/site-language/hi-site.json")
      .then((file) => {
        if (cancelled) return;
        document.documentElement.lang = HTML_LANG[wanted];
        stop = startPageTranslator(document.body, createTranslator([file.default as Dictionary], wanted));
      })
      .catch(() => {
        /* the page stays in English */
      });
    return () => {
      cancelled = true;
      stop?.();
      document.documentElement.lang = HTML_LANG.EN;
    };
  }, [wanted]);

  return null;
}
