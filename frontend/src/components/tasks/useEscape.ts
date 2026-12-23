import { useEffect } from 'react';

/** Calls `onEscape` when Escape is pressed while `active`. Used by the toolbar popovers. */
export const useEscape = (active: boolean, onEscape: () => void) => {
  useEffect(() => {
    if (!active) return undefined;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onEscape(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [active, onEscape]);
};
