import { writeFileSync } from 'node:fs';
import { buildSitemapXml, sitemapEntries } from '../src/routes/selectors';

const xml = buildSitemapXml();
writeFileSync(new URL('../public/sitemap.xml', import.meta.url), xml);

console.log(`public/sitemap.xml: ${sitemapEntries().length} URL(s) from the route inventory`);
