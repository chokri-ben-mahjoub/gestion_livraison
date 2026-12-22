// Thème clair ou sombre : le choix de l'appareil, sinon le réglage du téléphone ou de l'ordinateur.
const system = matchMedia('(prefers-color-scheme: dark)');

export const isDark = () => document.documentElement.classList.contains('sombre');

function apply(dark: boolean): void {
  document.documentElement.classList.toggle('sombre', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151c2c' : '#6334e9');
}

export function setDark(dark: boolean): void {
  localStorage.setItem('theme', dark ? 'sombre' : 'clair');
  apply(dark);
}

const saved = localStorage.getItem('theme');
apply(saved ? saved === 'sombre' : system.matches);
system.addEventListener('change', (event) => {
  if (!localStorage.getItem('theme')) apply(event.matches);
});
