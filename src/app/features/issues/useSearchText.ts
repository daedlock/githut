import { useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "@/app/hooks/useDebouncedValue";

/** The search API allows 30 requests a minute, so wait for a pause in typing. */
const SEARCH_DELAY = 350;

/**
 * A search box whose text lives in the URL: typing reaches it after a pause,
 * and Back, Forward or a link changes the box.
 */
export function useSearchText(urlText: string, commit: (text: string) => void) {
  const [text, setText] = useState(urlText);
  const debounced = useDebouncedValue(text, SEARCH_DELAY);
  const sent = useRef(urlText);
  const latest = useRef(commit);
  latest.current = commit;

  useEffect(() => {
    if (urlText === sent.current) return;
    sent.current = urlText;
    setText(urlText);
  }, [urlText]);

  useEffect(() => {
    // `text` is newer than `debounced` until typing stops.
    if (debounced !== text || debounced.trim() === sent.current) return;
    sent.current = debounced.trim();
    latest.current(sent.current);
  }, [debounced, text]);

  return [text, setText] as const;
}
