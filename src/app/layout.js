import { Anton, Spinnaker } from "next/font/google";
import { AuthProvider } from "../components/AuthProvider";
import ProfileSetupDialog from "../components/ProfileSetupDialog";
import SubscriptionGate from "../components/SubscriptionGate";
import { THEME_SCRIPT } from "../lib/theme";
import "./globals.css";

// Fit4 The Future brand fonts (as on f4tf.co.uk): Anton for headings,
// Spinnaker for body text.
const anton = Anton({
  variable: "--font-anton",
  weight: "400",
  subsets: ["latin"],
});

const spinnaker = Spinnaker({
  variable: "--font-spinnaker",
  weight: "400",
  subsets: ["latin"],
});

export const metadata = {
  title: "F4TF Online Fitness Tracker",
  description: "Gym programs, workouts and progress tracking",
  appleWebApp: {
    capable: true,
    title: "F4TF",
    statusBarStyle: "black-translucent",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

export default function RootLayout({ children }) {
  return (
    // data-theme: dark until THEME_SCRIPT (first thing in <head>, before
    // anything paints) applies the saved choice — see lib/theme.js. It
    // changes the attribute, hence suppressHydrationWarning.
    <html lang="en" data-theme="dark" className={`${anton.variable} ${spinnaker.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <AuthProvider>
          {children}
          <ProfileSetupDialog />
          <SubscriptionGate />
        </AuthProvider>
      </body>
    </html>
  );
}
