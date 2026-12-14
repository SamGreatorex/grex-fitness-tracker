// Light / dark mode. The choice is kept on this device (localStorage):
//   "dark"   — the brand look (black, charcoal, red); the default
//   "light"  — soft light greys, same red
//   "system" — follows the device's own light/dark setting
// <html data-theme="dark|light"> holds the one in use; globals.css swaps
// the colour variables on it. THEME_SCRIPT sets it in <head> before the
// first paint (see app/layout.js), so a light-mode page never flashes dark.

export const THEME_KEY = "f4tf-theme";
export const THEME_CHOICES = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "Match device" },
];
export const DEFAULT_THEME = "dark";

// The browser bar / status bar colour for each theme (matches --background).
export const THEME_COLORS = { dark: "#000000", light: "#ecebe7" };

export const isChoice = (v) => THEME_CHOICES.some((c) => c.value === v);

// Inline in <head>: same logic as applyTheme, with no imports.
export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(c!=="light"&&c!=="system")c=${JSON.stringify(DEFAULT_THEME)};var t=c==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):c;document.documentElement.setAttribute("data-theme",t);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="light"?${JSON.stringify(THEME_COLORS.light)}:${JSON.stringify(THEME_COLORS.dark)})}catch(e){}})()`;

