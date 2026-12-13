// Caption font name → CSS font-family (variables are set in app/fonts.ts).
export const FONT_FAMILY: Record<string, string> = {
  Inter: "var(--font-inter), system-ui, sans-serif",
  Montserrat: "var(--font-montserrat), sans-serif",
  Poppins: "var(--font-poppins), sans-serif",
  "DM Sans": "var(--font-dmsans), sans-serif",
  "Bebas Neue": "var(--font-bebas), Impact, sans-serif",
  "Playfair Display": "var(--font-playfair), Georgia, serif",
  "DM Serif Display": "var(--font-dmserif), Georgia, serif",
  Caveat: "var(--font-caveat), cursive",
};
export const fontFamily = (name: string) => FONT_FAMILY[name] ?? FONT_FAMILY.Inter;
