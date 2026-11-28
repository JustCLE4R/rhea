import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import { AppShell } from '@/components/layout/AppShell';
import { CategoryPage } from '@/pages/CategoryPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ToolHostPage } from '@/pages/ToolHostPage';
import { isToolCategory } from '@/registry/categories';
import type { ToolCategory } from '@/registry/types';

/**
 * Code-based route tree. Tools are NOT listed here: `/tools/$slug` resolves any
 * slug dynamically from the auto-discovered registry.
 */
const rootRoute = createRootRoute({
  component: AppShell,
  notFoundComponent: () => <NotFoundPage />,
});

export type ExecutionFilter = 'local' | 'server';

export function isExecutionFilter(value: string): value is ExecutionFilter {
  return value === 'local' || value === 'server';
}

export interface DashboardSearch {
  q?: string;
  category?: ToolCategory;
  mode?: ExecutionFilter;
}

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: DashboardPage,
  validateSearch: (search: Record<string, unknown>): DashboardSearch => ({
    q: typeof search.q === 'string' && search.q.length > 0 ? search.q.slice(0, 200) : undefined,
    category:
      typeof search.category === 'string' && isToolCategory(search.category)
        ? search.category
        : undefined,
    mode:
      typeof search.mode === 'string' && isExecutionFilter(search.mode)
        ? search.mode
        : undefined,
  }),
});

const categoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/category/$category',
  component: CategoryPage,
});

const toolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tools/$slug',
  component: ToolHostPage,
});

const routeTree = rootRoute.addChildren([dashboardRoute, categoryRoute, toolRoute]);

/** Factory so tests can inject a memory history. */
export function createAppRouter(options: { history?: RouterHistory } = {}) {
  return createRouter({
    routeTree,
    history: options.history,
    defaultPreload: 'intent',
    scrollRestoration: true,
    defaultNotFoundComponent: () => <NotFoundPage />,
  });
}

export const router = createAppRouter();

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
