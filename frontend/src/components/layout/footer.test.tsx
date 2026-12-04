import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Footer } from './Footer';

describe('Footer', () => {
  it('tells visitors Rhea is part of yudistira.dev', () => {
    render(<Footer />);
    expect(screen.getByRole('link', { name: 'yudistira.dev' })).toHaveAttribute('href', 'https://yudistira.dev');
  });

  it('shows Quick jump only when a search handler is given', () => {
    const { rerender } = render(<Footer />);
    expect(screen.queryByRole('button', { name: /quick jump/i })).not.toBeInTheDocument();
    rerender(<Footer onOpenSearch={() => undefined} />);
    expect(screen.getByRole('button', { name: /quick jump/i })).toBeInTheDocument();
  });
});
