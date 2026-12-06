import { useEffect, useState } from 'react';

const KEY = 'anti-boncos:theme';

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111110' : '#F7F6F2');
    try {
      localStorage.setItem(KEY, dark ? 'dark' : 'light');
    } catch {
      /* preferensi tampilan saja, boleh hilang */
    }
  }, [dark]);
  return { dark, toggle: () => setDark((d) => !d) };
}
