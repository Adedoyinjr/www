import { writeFileSync } from 'node:fs';
import { buildRobotsTxt, robotsDisallowPaths } from '../src/routes/selectors';

const robots = buildRobotsTxt();
writeFileSync(new URL('../public/robots.txt', import.meta.url), robots);

console.log(
  `public/robots.txt: ${robotsDisallowPaths().length} disallow path(s) from the route inventory`,
);
