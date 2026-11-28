import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePreferences } from '@/store/preferences';

export interface FavoriteButtonProps {
  toolId: string;
  toolName: string;
  /** `icon` for compact cards, `labeled` for the tool header. */
  variant?: 'icon' | 'labeled';
  className?: string;
}

export function FavoriteButton({ toolId, toolName, variant = 'icon', className }: FavoriteButtonProps) {
  const isFavorite = usePreferences((state) => state.favorites.includes(toolId));
  const toggleFavorite = usePreferences((state) => state.toggleFavorite);
  const label = isFavorite ? `Remove ${toolName} from favorites` : `Add ${toolName} to favorites`;

  return (
    <Button
      type="button"
      variant={variant === 'icon' ? 'ghost' : 'outline'}
      size={variant === 'icon' ? 'icon-sm' : 'sm'}
      aria-pressed={isFavorite}
      aria-label={variant === 'icon' ? label : undefined}
      title={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleFavorite(toolId);
      }}
      className={className}
    >
      <Star
        aria-hidden
        className={cn(
          'transition-colors',
          isFavorite ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground',
        )}
      />
      {variant === 'labeled' && <span>{isFavorite ? 'Favorited' : 'Favorite'}</span>}
    </Button>
  );
}
