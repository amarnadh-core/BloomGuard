/** @type {import('next').NextConfig} */
const nextConfig = { reactStrictMode: true, distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next' };
if (process.env.VERCEL === '1' && !/^https:\/\/[^/]+$/.test(process.env.NEXT_PUBLIC_API_URL || '')) {
  throw new Error('Set NEXT_PUBLIC_API_URL to the HTTPS origin of the BloomGuard API, without a trailing slash.');
}
export default nextConfig;
