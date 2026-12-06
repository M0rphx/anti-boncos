// Dijalankan sebelum render supaya tema gelap tidak berkedip putih. Default: terang.
try {
  if (localStorage.getItem('anti-boncos:theme') === 'dark') document.documentElement.classList.add('dark');
} catch (e) {
  /* storage diblokir: tetap tema terang */
}
