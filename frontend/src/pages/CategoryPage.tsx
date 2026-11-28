import { Link, useParams } from '@tanstack/react-router';
import { PackageOpen } from 'lucide-react';
import { useEffect } from 'react';
import { EmptyState } from '@/components/catalog/EmptyState';
import { ToolGrid } from '@/components/catalog/ToolCard';
import { Button } from '@/components/ui/button';
import { SITE_NAME } from '@/lib/site';
import { getToolsByCategory } from '@/registry';
import { getCategory } from '@/registry/categories';
import { NotFoundPage } from './NotFoundPage';

export function CategoryPage() {
  const { category: categoryId } = useParams({ from: '/category/$category' });
  const category = getCategory(categoryId);

  useEffect(() => {
    if (category) document.title = `${category.name} tools · ${SITE_NAME}`;
  }, [category]);

  if (!category) {
    return (
      <NotFoundPage
        title="Category not found"
        description={`There is no "${categoryId}" category.`}
      />
    );
  }

  const tools = getToolsByCategory(category.id);
  const Icon = category.icon;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-card shadow-xs">
          <Icon className="size-5" aria-hidden />
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight">
            {category.name}
            <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">
              {tools.length}
            </span>
          </h1>
          <p className="text-sm text-muted-foreground">{category.description}</p>
        </div>
      </header>

      {tools.length > 0 ? (
        <ToolGrid tools={tools} />
      ) : (
        <EmptyState
          icon={PackageOpen}
          title="No tools here yet"
          description="Tools in this category are on the roadmap."
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/">Browse all tools</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
