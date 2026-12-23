// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { RouteMeta } from './RouteMeta';

const ORIGIN = 'https://demo.usewraith.xyz';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/send"
          element={
            <>
              <RouteMeta />
              <div>send</div>
            </>
          }
        />
        <Route
          path="/receive"
          element={
            <>
              <RouteMeta />
              <div>receive</div>
            </>
          }
        />
        <Route
          path="/activity"
          element={
            <>
              <RouteMeta />
              <div>activity</div>
            </>
          }
        />
        <Route
          path="/pay"
          element={
            <>
              <RouteMeta />
              <div>pay</div>
            </>
          }
        />
        <Route
          path="/history"
          element={
            <>
              <RouteMeta />
              <div>history</div>
            </>
          }
        />
        <Route
          path="/notifications"
          element={
            <>
              <RouteMeta />
              <div>notifications</div>
            </>
          }
        />
        <Route
          path="/debug"
          element={
            <>
              <RouteMeta />
              <div>debug</div>
            </>
          }
        />
        <Route
          path="/n/:name"
          element={
            <>
              <RouteMeta />
              <div>profile</div>
            </>
          }
        />
        <Route
          path="*"
          element={
            <>
              <RouteMeta />
              <Navigate to="/send" replace />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

async function expectMeta(path: string, canonicalPath: string, robots: string, title?: string) {
  renderAt(path);
  await waitFor(() => {
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      `${ORIGIN}${canonicalPath}`,
    );
  });
  expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(robots);
  if (title) expect(document.title).toBe(title);
}

afterEach(() => {
  cleanup();
  document.head
    .querySelectorAll('link[rel="canonical"], meta[name="robots"]')
    .forEach((element) => element.remove());
});

describe('RouteMeta', () => {
  it('uses the canonical self URL and index policy for indexable static pages', async () => {
    await expectMeta('/send', '/send', 'index, follow, max-image-preview:large');
    await expectMeta('/receive', '/receive', 'index, follow, max-image-preview:large');
    await expectMeta('/activity', '/activity', 'index, follow, max-image-preview:large');
  });

  it('canonicalizes aliases to their target while staying noindex', async () => {
    await expectMeta('/pay', '/send', 'noindex, follow');
    await expectMeta('/history', '/activity', 'noindex, follow');
  });

  it('keeps app-only pages at their own URL with noindex', async () => {
    await expectMeta('/notifications', '/notifications', 'noindex, follow');
    await expectMeta('/debug', '/debug', 'noindex, follow');
  });

  it('derives dynamic canonicals and titles from the resolved parameter', async () => {
    await expectMeta(
      '/n/alice',
      '/n/alice',
      'index, follow, max-image-preview:large',
      'alice — Wraith Name',
    );
    await expectMeta('/n/hiro.wraith', '/n/hiro.wraith', 'index, follow, max-image-preview:large');
  });

  it('sends invalid and unknown paths to the catch-all target metadata', async () => {
    await expectMeta('/n/', '/send', 'index, follow, max-image-preview:large');
    await expectMeta('/n/alice/extra', '/send', 'index, follow, max-image-preview:large');
    await expectMeta('/definitely-not-a-route', '/send', 'index, follow, max-image-preview:large');
  });
});
