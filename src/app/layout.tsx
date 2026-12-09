import type { Metadata } from "next";
import { Inter, Noto_Sans_Thai } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { ToastProvider } from "@/components/ui/toast";

const notoSansThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans-thai",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CourtBook — จองสนามแบดมินตันออนไลน์ & ตั้งก๊วน",
  description:
    "แพลตฟอร์มจองสนามแบดมินตันออนไลน์แบบ Real-time เลือกเลขคอร์ท จ่าย PromptPay ตั้งก๊วนหารค่าคอร์ท และระบบจัดการสนามครบวงจร",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className={`${notoSansThai.variable} ${inter.variable}`}>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <ToastProvider>
          <Navbar preview={process.env.COURTBOOK_PREVIEW === "1"} />
          <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:pb-10">
            {children}
          </main>
        </ToastProvider>
      </body>
    </html>
  );
}
