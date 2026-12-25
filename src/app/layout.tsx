import type { Metadata, Viewport } from "next";
import { story } from "@/config/story";
import "./globals.css";
export const metadata: Metadata = {
  title: story.title,
  description: "A little surprise, just for you.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
