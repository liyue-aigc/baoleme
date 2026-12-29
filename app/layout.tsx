import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '爆了么 · 低粉爆款与钩子拆解台',
  description: '从真实的公开数据研究异常表现，拆解开场钩子。',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
