import { useEffect, useState } from 'react';

/** Which of a page's filter drop downs is open; a click anywhere outside them closes it. */
export const useOpenDropdown = () => {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.filter-dropdown')) setOpen(null); };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);
  return { open, toggle: (name: string) => setOpen((o) => (o === name ? null : name)), close: () => setOpen(null) };
};
