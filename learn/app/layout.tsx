import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "LEARN — Train your ear", description: "An interactive ear-training studio for Western scales and Arabic maqamat." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
