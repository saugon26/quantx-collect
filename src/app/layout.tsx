import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Collect",
  description: "Private feedback for an independent repair shop.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
