import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "寻迹 · 导师研究助手",
  description: "系统精读导师论文，建立研究画像并生成待审核的联系草稿。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
