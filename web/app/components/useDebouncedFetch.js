"use client";

import { useEffect, useState } from "react";

/**
 * url را پس از مکث کوتاه (تا هر حرف تایپ‌شده یک درخواست نشود) می‌خواند و درخواست قبلی را لغو می‌کند.
 * url خالی = بدون درخواست. تا رسیدن پاسخ تازه، data قبلی می‌ماند تا صفحه نپرد.
 */
export default function useDebouncedFetch(url, delay = 250) {
  const [state, setState] = useState({ url: null, data: null, error: "" });

  useEffect(() => {
    if (!url) return undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `خطای ${res.status}`);
        setState({ url, data, error: "" });
      } catch (e) {
        if (!ctrl.signal.aborted) setState((s) => ({ ...s, url, error: `جست‌وجو انجام نشد: ${e.message}` }));
      }
    }, delay);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [url, delay]);

  return { data: state.data, error: url && state.url === url ? state.error : "", loading: Boolean(url) && state.url !== url };
}
