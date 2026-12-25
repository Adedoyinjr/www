import { writeFileSync } from 'node:fs';
import { lighthouseChecks } from '../src/routes/selectors';

const baseUrl = process.env.LIGHTHOUSE_BASE_URL ?? 'http://127.0.0.1:4173';
const runs = Number(process.env.LIGHTHOUSE_RUNS ?? 1);

const config = {
  ci: {
    collect: {
      url: lighthouseChecks().map((check) => new URL(check.path, baseUrl).toString()),
      numberOfRuns: runs,
      settings: { preset: 'desktop' },
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.9 }],
        'categories:accessibility': ['error', { minScore: 0.9 }],
        'categories:best-practices': ['error', { minScore: 0.9 }],
        'categories:seo': ['error', { minScore: 0.9 }],
      },
    },
    upload: { target: 'temporary-public-storage' },
  },
};

writeFileSync(
  new URL('../lighthouserc.generated.json', import.meta.url),
  `${JSON.stringify(config, null, 2)}\n`,
);
console.log(
  `lighthouserc.generated.json: ${config.ci.collect.url.length} URL(s) from the route inventory (base ${baseUrl})`,
);
