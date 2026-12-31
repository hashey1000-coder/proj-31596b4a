import type { Metadata } from "next";
import Script from "next/script";
import { Geist } from "next/font/google";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ScrollToTop } from "@/components/ScrollToTop";
import { CookieConsent } from "@/components/CookieConsent";
import { AdSlot } from "@/components/AdSlot";
import { StaleNotice } from "@/components/Staleness";
import "./globals.css";

// Google Analytics 4 (measurement ID is public). Placed in the root layout so
// it loads on every statically-exported page.
const GA_ID = "G-EZL0VPTSYT";

// Advergic ad network. Its script sets advertising cookies, so it is only ever
// injected after the visitor accepts cookies (UK GDPR/PECR) — never in the
// static HTML. `window.aewtLoadAds` is also called by the cookie banner.
const ADS_SRC = "https://avads.live/s/av-aewaittimes-uk.js";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Compare NHS A&E Waits in Real Time — Every Hospital, Every Region",
    template: "%s | A&E Tracker UK",
  },
  description:
    "See how long you will wait at every NHS A&E department right now. Side-by-side hospital comparisons, postcode search, regional breakdowns and 24-hour trend data for the whole of the UK.",
  metadataBase: new URL("https://aewaittimes.uk"),
  openGraph: {
    type: "website",
    locale: "en_GB",
    siteName: "A&E Tracker UK",
    title: "Compare NHS A&E Waits in Real Time",
    description:
      "Side-by-side A&E wait comparisons for every NHS hospital. Search by postcode, browse by region, and spot the quietest departments near you.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Compare NHS A&E Waits in Real Time",
    description:
      "Side-by-side A&E wait comparisons for every NHS hospital. Find the shortest queue near you right now.",
  },
  verification: {
    google: "K_1Hvuo70slWVcn8-4-xctVbM2KbVh_tO--P6DN-KHM",
  },
  robots: {
    index: true,
    follow: true,
  },
  // NOTE: no `alternates.canonical` here — a canonical set in the root layout
  // is inherited by every page, pointing them all at "/" and telling search
  // engines the whole site is a duplicate of the homepage. Each page sets its
  // own canonical instead.
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // When this copy of the site was built (static export), so the header
  // indicator and the stale-page notice can tell if uploads have stalled.
  const builtAt = new Date().toISOString();
  return (
    <html lang="en-GB" data-scroll-behavior="smooth" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans bg-gray-50 text-gray-900">
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
          strategy="afterInteractive"
        />
        <Script id="ga-init" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}

            // Consent Mode: analytics and ad storage default to denied until
            // the visitor accepts in the cookie banner (UK GDPR/PECR).
            gtag('consent', 'default', {
              analytics_storage: 'denied',
              ad_storage: 'denied',
              ad_user_data: 'denied',
              ad_personalization: 'denied',
              wait_for_update: 500
            });

            // Injects the ad script once. Only ever called after consent.
            window.aewtLoadAds = function () {
              if (window.__aewtAdsLoaded) return;
              window.__aewtAdsLoaded = true;
              var s = document.createElement('script');
              s.src = '${ADS_SRC}';
              s.async = true;
              document.head.appendChild(s);
            };

            // Restore a previous "accept" before the first hit so returning
            // visitors aren't re-prompted and analytics/ads work immediately.
            try {
              if (localStorage.getItem('aewt_consent') === 'granted') {
                gtag('consent', 'update', {
                  analytics_storage: 'granted',
                  ad_storage: 'granted',
                  ad_user_data: 'granted',
                  ad_personalization: 'granted'
                });
                window.aewtLoadAds();
              }
            } catch (e) {}

            gtag('js', new Date());
            gtag('config', '${GA_ID}');
          `}
        </Script>
        <Header builtAt={builtAt} />
        <StaleNotice builtAt={builtAt} />
        <main className="flex-1">{children}</main>
        <AdSlot unit="Aewaittimes_Uk_Bottom_BTF" className="mx-auto w-full max-w-7xl px-4 mt-10" />
        <Footer />
        <ScrollToTop />
        <CookieConsent />
      </body>
    </html>
  );
}
