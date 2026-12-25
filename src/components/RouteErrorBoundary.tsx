import {
  Component,
  lazy,
  type ComponentType,
  type ErrorInfo,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';

interface RouteErrorBoundaryProps {
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

export type PageLoader = () => Promise<{ default: ComponentType }>;

type LazyPageComponent = LazyExoticComponent<ComponentType>;

/**
 * Lazily created page components are cached by loader. React.lazy calls its
 * loader per component instance and replays a cached rejection on every later
 * render of that instance; keeping one stable lazy component per loader means a
 * re-render (or a remount of the surrounding route element) cannot recreate the
 * lazy component, re-suspend, and re-run the import in a loop. The cache is
 * cleared when the route error boundary retries so a failed chunk can be
 * requested again.
 */
const lazyPageCache = new Map<PageLoader, LazyPageComponent>();

function getLazyPage(loader: PageLoader): LazyPageComponent {
  const cached = lazyPageCache.get(loader);
  if (cached) return cached;
  const Page = lazy(loader);
  lazyPageCache.set(loader, Page);
  return Page;
}

/**
 * Renders a lazy-loaded page. The lazy component is stable for the lifetime of
 * the app (per loader) rather than created inside render; see the cache note
 * above. RouteErrorBoundary's retry clears the cache before remounting.
 */
export function LazyPage({ loader }: { loader: PageLoader }) {
  const Page = getLazyPage(loader);
  return <Page />;
}

/**
 * Catches failures from lazy-loaded route chunks (LazyPage/React.lazy in
 * App.tsx). A dynamic import() rejects when a chunk 404s, most commonly
 * because the user has an old tab open across a new deploy and the hashed
 * chunk URL no longer exists, or a flaky connection dropped the request.
 * "Retry" clears the error, which swaps this boundary's rendered output
 * back from the fallback to `children`: since that's a different subtree
 * at this position, React remounts it from scratch, giving any LazyPage
 * inside a fresh lazy component and a fresh import() attempt instead of
 * replaying the same rejected one forever. That usually succeeds on a
 * transient network blip. If the chunk itself is gone (stale deploy), the
 * full reload picks up the current index.html and asset manifest instead
 * of retrying the same dead URL forever.
 */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Route chunk failed to load', error, info.componentStack);
  }

  private retry = () => {
    lazyPageCache.clear();
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="flex min-h-[40vh] flex-col items-center justify-center gap-4 py-16 text-center"
        >
          <p className="font-heading text-sm uppercase tracking-widest text-on-surface">
            This page failed to load
          </p>
          <p className="max-w-sm font-body text-xs leading-relaxed text-on-surface-variant">
            That can happen after a new version ships while this tab was open, or on a flaky
            connection.
          </p>
          <div className="mt-2 flex gap-3">
            <button
              type="button"
              onClick={this.retry}
              className="h-11 border border-primary px-6 font-heading text-[11px] font-semibold uppercase tracking-widest text-primary"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-11 bg-primary px-6 font-heading text-[11px] font-semibold uppercase tracking-widest text-surface"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
