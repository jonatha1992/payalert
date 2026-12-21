import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/siteUrl';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/login', '/terminos', '/privacidad'].map((path) => ({
    url: new URL(path, siteUrl).href,
  }));
}
