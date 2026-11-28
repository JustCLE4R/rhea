import { useParams } from '@tanstack/react-router';
import { Suspense, useEffect } from 'react';
import { ToolErrorBoundary } from '@/components/tool-kit/ToolErrorBoundary';
import { ToolSkeleton } from '@/components/tool-kit/ToolSkeleton';
import { getToolBySlug } from '@/registry';
import { usePreferences } from '@/store/preferences';
import { NotFoundPage } from './NotFoundPage';

/**
 * Resolves `/tools/$slug` against the auto-registry and renders the tool's lazy
 * component inside an error boundary + suspense, isolated from the app shell.
 */
export function ToolHostPage() {
  const { slug } = useParams({ from: '/tools/$slug' });
  const tool = getToolBySlug(slug);
  const recordToolVisit = usePreferences((state) => state.recordToolVisit);
  const toolId = tool?.id;

  useEffect(() => {
    if (toolId) recordToolVisit(toolId);
  }, [toolId, recordToolVisit]);

  if (!tool) {
    return (
      <NotFoundPage
        title="Tool not found"
        description={`There is no tool called "${slug}". It may have been renamed or removed.`}
      />
    );
  }

  const ToolComponent = tool.component;

  return (
    // `key` remounts the boundary + tool per slug, so state never leaks between tools.
    <ToolErrorBoundary key={tool.slug} resetKey={tool.slug} toolName={tool.name}>
      <Suspense fallback={<ToolSkeleton />}>
        <ToolComponent />
      </Suspense>
    </ToolErrorBoundary>
  );
}
