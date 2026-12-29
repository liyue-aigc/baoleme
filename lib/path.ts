// Cloudflare builds supply the path at compile time. Local Next.js runs at the root.
export function appPath(path: `/${string}`): string {
  return (process.env.NEXT_PUBLIC_BASE_PATH || '') + path;
}
