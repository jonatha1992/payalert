import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/siteUrl';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/admin', '/dashboard', '/auth/', '/connect/', '/forgot-password', '/reset-password'],
    },
    sitemap: new URL('/sitemap.xml', siteUrl).href,
  };
}
