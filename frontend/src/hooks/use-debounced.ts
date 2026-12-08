"use client";

import { useEffect, useState } from "react";

/**
 * Delays a value so the billing screen re-quotes once the receptionist stops
 * typing, rather than on every keystroke. 250ms is short enough that the total
 * still feels live at the counter.
 */
export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
