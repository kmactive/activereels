import { Bebas_Neue, Caveat, DM_Sans, DM_Serif_Display, Montserrat, Playfair_Display, Poppins } from "next/font/google";

// Caption fonts for the editor. Not preloaded: they only load when a caption uses them.
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], weight: ["500", "700", "800", "900"], preload: false });
const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: ["500", "700", "800", "900"], preload: false });
const dmSans = DM_Sans({ variable: "--font-dmsans", subsets: ["latin"], weight: ["500", "700", "800", "900"], preload: false });
const bebas = Bebas_Neue({ variable: "--font-bebas", subsets: ["latin"], weight: "400", preload: false });
const playfair = Playfair_Display({ variable: "--font-playfair", subsets: ["latin"], weight: ["500", "700", "800", "900"], preload: false });
const dmSerif = DM_Serif_Display({ variable: "--font-dmserif", subsets: ["latin"], weight: "400", preload: false });
const caveat = Caveat({ variable: "--font-caveat", subsets: ["latin"], weight: ["500", "700"], preload: false });

export const captionFontVars = [montserrat, poppins, dmSans, bebas, playfair, dmSerif, caveat].map((f) => f.variable).join(" ");
