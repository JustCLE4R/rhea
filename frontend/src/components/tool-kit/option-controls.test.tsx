import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { OptionsBar } from './OptionsBar';
import { SelectOption } from './SelectOption';
import { ToggleOption } from './ToggleOption';

describe('ToggleOption', () => {
  it('toggles via its label', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [on, setOn] = useState(false);
      return <ToggleOption label="Minify" checked={on} onCheckedChange={setOn} />;
    }
    render(<Harness />);
    const toggle = screen.getByRole('switch', { name: 'Minify' });
    expect(toggle).not.toBeChecked();
    await user.click(screen.getByText('Minify'));
    expect(toggle).toBeChecked();
  });

  it('can be disabled', () => {
    render(<ToggleOption label="Sort" checked={false} onCheckedChange={() => undefined} disabled />);
    expect(screen.getByRole('switch', { name: 'Sort' })).toBeDisabled();
  });
});

describe('SelectOption', () => {
  it('is labelled and shows the current value', () => {
    render(
      <SelectOption
        label="Indent"
        value="4"
        options={[
          { value: '2', label: '2 spaces' },
          { value: '4', label: '4 spaces' },
        ]}
        onValueChange={() => undefined}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Indent' })).toHaveTextContent('4 spaces');
  });
});

describe('OptionsBar', () => {
  it('renders its children', () => {
    render(
      <OptionsBar>
        <span>child</span>
      </OptionsBar>,
    );
    expect(screen.getByText('child')).toBeInTheDocument();
  });
});
