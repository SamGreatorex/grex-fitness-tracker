// The F4TF Online logo, on a transparent background. Dark mode shows it as
// designed (white and red); light mode shows a copy whose white parts above
// the red bar are drawn in the text colour, so they don't vanish on the
// light page. Both are in the page and CSS hides one (globals.css,
// .themeLogo*), so the right one shows from the very first paint.
//   variant: "mark" (header, compact) or "full" (sign-in page)
const SOURCES = {
  mark: { dark: "/f4tf-mark.png", light: "/f4tf-mark-light.png", width: 680, height: 474 },
  full: { dark: "/f4tf-logo.png", light: "/f4tf-logo-light.png", width: 814, height: 544 },
};

export default function Logo({ variant = "mark", className = "" }) {
  const { dark, light, width, height } = SOURCES[variant];
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={dark} alt="Fit4 The Future Online" width={width} height={height} className={`themeLogoDark ${className}`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={light} alt="" aria-hidden="true" width={width} height={height} className={`themeLogoLight ${className}`} />
    </>
  );
}
