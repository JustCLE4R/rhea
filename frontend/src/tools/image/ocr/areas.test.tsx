import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AreaEditor } from './areas';
import { MAX_AREAS, type OcrArea, type Size } from './logic';

// jsdom has no layout: the preview is made 400 × 200 on screen, so a picture of 4000 × 2000 is drawn at a tenth.
const FRAME = { x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, toJSON: () => ({}) } as DOMRect;
const BIG: Size = { width: 4000, height: 2000 };
const SAME: Size = { width: 400, height: 200 }; // one image pixel per screen pixel

const area = (id: number, x: number, y: number, width: number, height: number): OcrArea => ({ id, x, y, width, height });

interface HarnessProps {
  initial?: OcrArea[];
  imageSize?: Size | null;
  disabled?: boolean;
  onChange?: (areas: OcrArea[]) => void;
  onLoad?: (size: Size) => void;
  onError?: () => void;
}

/** The editor with the state a page would hold for it. */
function Harness({ initial = [], imageSize = BIG, disabled = false, onChange, onLoad, onError }: HarnessProps) {
  const [areas, setAreas] = useState<OcrArea[]>(initial);
  return (
    <AreaEditor
      src="blob:preview"
      imageSize={imageSize}
      areas={areas}
      disabled={disabled}
      onAreasChange={(next) => {
        setAreas(next);
        onChange?.(next);
      }}
      onImageLoad={onLoad ?? (() => undefined)}
      onImageError={onError ?? (() => undefined)}
    />
  );
}

const overlay = () => screen.getByRole('group', { name: 'Areas on the image' });
const box = (number: number) => screen.getByRole('group', { name: `Area ${number}` });
const boxes = () => screen.queryAllByRole('group', { name: /^Area \d+$/ });
const status = () => screen.getByRole('status');
const lastCall = (spy: ReturnType<typeof vi.fn>): OcrArea[] => {
  const call = spy.mock.calls.at(-1);
  if (!call) throw new Error('onChange was not called');
  return call[0] as OcrArea[];
};

const down = (target: Element, x: number, y: number, pointerId = 1) => fireEvent.pointerDown(target, { clientX: x, clientY: y, button: 0, pointerId, isPrimary: true });
const move = (target: Element, x: number, y: number, pointerId = 1) => fireEvent.pointerMove(target, { clientX: x, clientY: y, pointerId });
const up = (target: Element, x: number, y: number, pointerId = 1) => fireEvent.pointerUp(target, { clientX: x, clientY: y, pointerId });

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(FRAME);
});

describe('the editor before and after the picture loads', () => {
  it('shows nothing to draw on until the picture has loaded, and reports its upright size when it does', () => {
    const onLoad = vi.fn();
    render(<Harness imageSize={null} onLoad={onLoad} />);
    expect(screen.queryByRole('group', { name: 'Areas on the image' })).toBeNull();
    expect(screen.queryByRole('button', { name: /add area/i })).toBeNull();

    const image = screen.getByRole('img', { name: 'Preview of the selected image' });
    Object.defineProperty(image, 'naturalWidth', { value: 3000 });
    Object.defineProperty(image, 'naturalHeight', { value: 4000 });
    fireEvent.load(image);
    expect(onLoad).toHaveBeenCalledWith({ width: 3000, height: 4000 });
  });

  it('ignores a picture that reports no size, and passes a load error on', () => {
    const onLoad = vi.fn();
    const onError = vi.fn();
    render(<Harness imageSize={null} onLoad={onLoad} onError={onError} />);
    const image = screen.getByRole('img', { name: 'Preview of the selected image' });
    fireEvent.load(image);
    expect(onLoad).not.toHaveBeenCalled();
    fireEvent.error(image);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('says the whole image is read while there are no areas', () => {
    render(<Harness />);
    expect(screen.getByText(/No areas yet: the whole image is read/)).toBeInTheDocument();
    expect(screen.getByText('0 of 10 areas')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clear areas/i })).toBeDisabled();
  });

  it('offers no areas on a picture too small to hold one, and says so', () => {
    render(<Harness imageSize={{ width: 6, height: 500 }} />);
    expect(screen.getByText(/too small to draw areas on/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add area/i })).toBeNull();
  });
});

describe('adding an area with the keyboard', () => {
  it('Add area puts a numbered box on the picture and moves the focus to it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /add area/i }));
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1000, y: 500, width: 2000, height: 1000 }]);
    expect(box(1)).toHaveFocus();
    expect(status()).toHaveTextContent('Area 1 added');
    expect(screen.getByText('1 of 10 areas')).toBeInTheDocument();
    expect(screen.getByText(/Only these areas are read, in the order of their numbers/)).toBeInTheDocument();
    expect(screen.queryByText(/No areas yet/)).toBeNull();
  });

  it('numbers the boxes in the order they were added, and each has a name and a description for a screen reader', () => {
    render(<Harness />);
    const add = screen.getByRole('button', { name: /add area/i });
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.click(add);
    expect(boxes().map((node) => node.getAttribute('aria-label'))).toEqual(['Area 1', 'Area 2', 'Area 3']);
    const second = box(2);
    expect(second).toHaveAccessibleDescription(/Area 2: .* by .* pixels, .* pixels from the left and .* from the top\. The arrow keys move it, Shift with the arrow keys resizes it, and Delete removes it\./);
    expect(second).toHaveAttribute('tabindex', '0');
  });

  it('stops at 10 areas: the button is disabled and says why', () => {
    render(<Harness initial={Array.from({ length: MAX_AREAS }, (_, index) => area(index + 1, index * 10, index * 10, 100, 100))} />);
    expect(screen.getByRole('button', { name: /add area/i })).toBeDisabled();
    expect(screen.getByText(/10 of 10 areas: delete one to add another/)).toBeInTheDocument();
  });
});

describe('moving and resizing with the keyboard', () => {
  const start = [area(1, 1000, 500, 2000, 1000)];

  it('the arrow keys move the area by 1% of the longer side, and the new place is announced', () => {
    const onChange = vi.fn();
    render(<Harness initial={start} onChange={onChange} />);
    const target = box(1);
    target.focus();
    fireEvent.keyDown(target, { key: 'ArrowRight' });
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1040, y: 500, width: 2000, height: 1000 }]);
    fireEvent.keyDown(target, { key: 'ArrowDown' });
    fireEvent.keyDown(target, { key: 'ArrowDown' });
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1040, y: 580, width: 2000, height: 1000 }]);
    fireEvent.keyDown(target, { key: 'ArrowLeft' });
    fireEvent.keyDown(target, { key: 'ArrowUp' });
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1000, y: 540, width: 2000, height: 1000 }]);
    expect(status()).toHaveTextContent('Area 1: 2000 by 1000 pixels, 1000 pixels from the left and 540 from the top.');
  });

  it('Shift with the arrow keys resizes it from the bottom-right corner, and never below 8 pixels', () => {
    const onChange = vi.fn();
    render(<Harness initial={start} onChange={onChange} />);
    const target = box(1);
    fireEvent.keyDown(target, { key: 'ArrowRight', shiftKey: true });
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1000, y: 500, width: 2040, height: 1000 }]);
    fireEvent.keyDown(target, { key: 'ArrowUp', shiftKey: true });
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1000, y: 500, width: 2040, height: 960 }]);
    for (let press = 0; press < 80; press += 1) fireEvent.keyDown(target, { key: 'ArrowLeft', shiftKey: true });
    expect(lastCall(onChange)[0]).toMatchObject({ x: 1000, width: 8 });
  });

  it('keeps the area inside the picture', () => {
    const onChange = vi.fn();
    render(<Harness initial={[area(1, 0, 0, 3990, 1990)]} onChange={onChange} />);
    const target = box(1);
    fireEvent.keyDown(target, { key: 'ArrowLeft' });
    fireEvent.keyDown(target, { key: 'ArrowUp' });
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 0, y: 0, width: 3990, height: 1990 }]);
    fireEvent.keyDown(target, { key: 'ArrowRight' });
    expect(lastCall(onChange)[0]).toMatchObject({ x: 10 });
    for (let press = 0; press < 5; press += 1) fireEvent.keyDown(target, { key: 'ArrowRight', shiftKey: true });
    expect(lastCall(onChange)[0]).toMatchObject({ x: 10, width: 3990 });
  });

  it('leaves keys with Ctrl, Alt or Cmd alone, and other keys', () => {
    const onChange = vi.fn();
    render(<Harness initial={start} onChange={onChange} />);
    const target = box(1);
    fireEvent.keyDown(target, { key: 'ArrowRight', ctrlKey: true });
    fireEvent.keyDown(target, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(target, { key: 'ArrowRight', metaKey: true });
    fireEvent.keyDown(target, { key: 'a' });
    fireEvent.keyDown(target, { key: 'Tab' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('selecting a box (by focus) shows its handles, and moving the focus away keeps the selection until another is picked', () => {
    render(<Harness initial={[area(1, 100, 100, 2000, 1000), area(2, 2200, 100, 1000, 1000)]} />);
    const picked = (node: HTMLElement) => node.querySelectorAll('[data-handle]').length;
    expect(picked(box(1))).toBe(0);
    act(() => box(1).focus());
    expect(picked(box(1))).toBeGreaterThanOrEqual(4);
    expect(picked(box(2))).toBe(0);
    act(() => box(2).focus());
    expect(picked(box(1))).toBe(0);
    expect(picked(box(2))).toBeGreaterThanOrEqual(4);
  });
});

describe('deleting and clearing', () => {
  const three = [area(1, 100, 100, 500, 300), area(2, 700, 100, 500, 300), area(3, 1300, 100, 500, 300)];

  it('Delete removes the area and renumbers the ones after it', () => {
    const onChange = vi.fn();
    render(<Harness initial={three} onChange={onChange} />);
    fireEvent.keyDown(box(2), { key: 'Delete' });
    expect(lastCall(onChange).map((a) => a.id)).toEqual([1, 3]);
    expect(boxes().map((node) => node.getAttribute('aria-label'))).toEqual(['Area 1', 'Area 2']);
    // The area that was 3 is 2 now.
    expect(within(screen.getByRole('list', { name: 'Areas to read' })).getAllByRole('listitem')[1]).toHaveTextContent('Area 2');
    expect(status()).toHaveTextContent('Area 2 removed. The areas after it were renumbered.');
  });

  it('Backspace works too, and the focus goes to the area that took its place', () => {
    render(<Harness initial={three} />);
    fireEvent.keyDown(box(1), { key: 'Backspace' });
    expect(boxes()).toHaveLength(2);
    expect(box(1)).toHaveFocus();
  });

  it('deleting the last area moves the focus to the one before it, and deleting the only one to Add area', () => {
    render(<Harness initial={three} />);
    fireEvent.keyDown(box(3), { key: 'Delete' });
    expect(box(2)).toHaveFocus();
    expect(status()).toHaveTextContent('Area 3 removed.');
    expect(status()).not.toHaveTextContent('renumbered');
    fireEvent.keyDown(box(2), { key: 'Delete' });
    fireEvent.keyDown(box(1), { key: 'Delete' });
    expect(boxes()).toHaveLength(0);
    expect(screen.getByRole('button', { name: /add area/i })).toHaveFocus();
  });

  it('every area in the list has a Remove button for the mouse and for touch', () => {
    const onChange = vi.fn();
    render(<Harness initial={three} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove area 1' }));
    expect(lastCall(onChange).map((a) => a.id)).toEqual([2, 3]);
    expect(screen.getByRole('button', { name: 'Remove area 2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove area 3' })).toBeNull();
  });

  it('clicking an area in the list selects it and focuses its box', () => {
    render(<Harness initial={three} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Areas to read' })).getByRole('button', { name: /Area 2/ }));
    expect(box(2)).toHaveFocus();
  });

  it('Clear areas removes every area, says the whole image will be read, and returns the focus to Add area', () => {
    const onChange = vi.fn();
    render(<Harness initial={three} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /clear areas/i }));
    expect(lastCall(onChange)).toEqual([]);
    expect(boxes()).toHaveLength(0);
    expect(status()).toHaveTextContent('whole image will be read');
    expect(screen.getByRole('button', { name: /add area/i })).toHaveFocus();
  });

  it('ids stay unique when an area is added after a delete', () => {
    const onChange = vi.fn();
    render(<Harness initial={three} onChange={onChange} />);
    fireEvent.keyDown(box(2), { key: 'Delete' });
    fireEvent.click(screen.getByRole('button', { name: /add area/i }));
    expect(lastCall(onChange).map((a) => a.id)).toEqual([1, 3, 4]);
    expect(box(3)).toHaveFocus();
  });
});

describe('drawing with the mouse or a finger', () => {
  it('a drag on the picture makes an area in image pixels, whichever way it went, and focuses it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    // A tenth of the picture's size on screen: 10 image pixels to each screen pixel.
    down(overlay(), 140, 120);
    move(overlay(), 100, 70);
    up(overlay(), 40, 20);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 400, y: 200, width: 1000, height: 1000 }]);
    expect(box(1)).toHaveFocus();
    expect(status()).toHaveTextContent('Area 1 added');
  });

  it('shows the box being drawn while the pointer is down, and nothing is added until it is released', () => {
    const onChange = vi.fn();
    const { container } = render(<Harness onChange={onChange} />);
    down(overlay(), 20, 20);
    move(overlay(), 120, 90);
    expect(container.querySelector('.border-dashed')).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    up(overlay(), 120, 90);
    expect(container.querySelector('.border-dashed')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('the same drag at another preview size lands on the same image pixels', () => {
    const onChange = vi.fn();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...FRAME, right: 800, bottom: 400, width: 800, height: 400 } as DOMRect);
    render(<Harness onChange={onChange} />);
    down(overlay(), 80, 40);
    move(overlay(), 200, 140);
    up(overlay(), 280, 240);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 400, y: 200, width: 1000, height: 1000 }]);
  });

  it('a drag that ends outside the picture is clamped to its edge', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    down(overlay(), 300, 150);
    move(overlay(), 500, 400);
    up(overlay(), 500, 400);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 3000, y: 1500, width: 1000, height: 500 }]);
  });

  it('does not keep a drag under 8 × 8 image pixels, and says why', () => {
    const onChange = vi.fn();
    render(<Harness imageSize={SAME} onChange={onChange} />);
    down(overlay(), 100, 100);
    move(overlay(), 105, 105);
    up(overlay(), 105, 105);
    expect(onChange).not.toHaveBeenCalled();
    expect(boxes()).toHaveLength(0);
    expect(status()).toHaveTextContent('smaller than 8 × 8 pixels');
  });

  it('keeps a drag of exactly 8 × 8', () => {
    const onChange = vi.fn();
    render(<Harness imageSize={SAME} onChange={onChange} />);
    down(overlay(), 100, 100);
    move(overlay(), 108, 108);
    up(overlay(), 108, 108);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 100, y: 100, width: 8, height: 8 }]);
  });

  it('a click without a drag changes nothing and says nothing', () => {
    const onChange = vi.fn();
    render(<Harness imageSize={SAME} onChange={onChange} />);
    down(overlay(), 100, 100);
    up(overlay(), 100, 100);
    down(overlay(), 100, 100);
    move(overlay(), 101, 101);
    up(overlay(), 101, 101);
    expect(onChange).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('');
  });

  it('cannot draw an 11th area, and says why when the pointer goes down', () => {
    const onChange = vi.fn();
    render(<Harness initial={Array.from({ length: MAX_AREAS }, (_, index) => area(index + 1, index * 10, 1900, 100, 50))} onChange={onChange} />);
    down(overlay(), 200, 20);
    move(overlay(), 300, 100);
    up(overlay(), 300, 100);
    expect(onChange).not.toHaveBeenCalled();
    expect(boxes()).toHaveLength(MAX_AREAS);
    expect(status()).toHaveTextContent('You can read up to 10 areas at a time. Delete one to draw another.');
  });

  it('a finger works the same way: only the pointer that went down draws, and a cancel drops the drag', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    down(overlay(), 40, 20, 7);
    move(overlay(), 140, 120, 8); // another finger: ignored
    up(overlay(), 140, 120, 8);
    expect(onChange).not.toHaveBeenCalled();
    move(overlay(), 140, 120, 7);
    fireEvent.pointerCancel(overlay(), { pointerId: 7 });
    expect(onChange).not.toHaveBeenCalled();
    expect(boxes()).toHaveLength(0);
    // A new press is fine afterwards.
    down(overlay(), 40, 20, 9);
    move(overlay(), 140, 120, 9);
    up(overlay(), 140, 120, 9);
    expect(lastCall(onChange)).toHaveLength(1);
  });

  it('ignores the right and middle buttons', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.pointerDown(overlay(), { clientX: 40, clientY: 20, button: 2, pointerId: 1 });
    move(overlay(), 140, 120);
    up(overlay(), 140, 120);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('moving and resizing with the pointer', () => {
  const one = [area(1, 1000, 500, 2000, 1000)]; // 100..300 × 50..150 on screen

  it('dragging a box moves it by the same distance in image pixels, and the list changes once, at the end', () => {
    const onChange = vi.fn();
    render(<Harness initial={one} onChange={onChange} />);
    down(box(1), 200, 100);
    expect(box(1)).toHaveFocus();
    move(overlay(), 210, 100);
    move(overlay(), 220, 110);
    expect(onChange).not.toHaveBeenCalled();
    up(overlay(), 220, 110);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1200, y: 600, width: 2000, height: 1000 }]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(status()).toHaveTextContent('Area 1: 2000 by 1000 pixels, 1200 pixels from the left and 600 from the top.');
  });

  it('a box stays inside the picture however far it is dragged', () => {
    const onChange = vi.fn();
    render(<Harness initial={one} onChange={onChange} />);
    down(box(1), 200, 100);
    move(overlay(), 900, 900);
    up(overlay(), 900, 900);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 2000, y: 1000, width: 2000, height: 1000 }]);
  });

  it('a press on a box that does not move leaves it where it is, and selects it', () => {
    const onChange = vi.fn();
    render(<Harness initial={one} onChange={onChange} />);
    down(box(1), 200, 100);
    up(box(1), 200, 100);
    expect(onChange).not.toHaveBeenCalled();
    expect(box(1).querySelectorAll('[data-handle]').length).toBeGreaterThanOrEqual(4);
  });

  it('dragging a corner handle resizes from that corner and leaves the opposite one alone', () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial={one} onChange={onChange} />);
    act(() => box(1).focus());
    const handle = container.querySelector('[data-handle="se"]');
    if (!handle) throw new Error('the corner handle is missing');
    down(handle, 300, 150);
    move(overlay(), 350, 180);
    up(overlay(), 350, 180);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1000, y: 500, width: 2500, height: 1300 }]);
  });

  it('pressing a handle a little off its corner does not make the corner jump to the pointer', () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial={one} onChange={onChange} />);
    act(() => box(1).focus());
    const handle = container.querySelector('[data-handle="se"]');
    if (!handle) throw new Error('the corner handle is missing');
    down(handle, 306, 156); // 6 screen pixels (60 image pixels) away from the corner at 300, 150
    move(overlay(), 356, 186);
    up(overlay(), 356, 186);
    // the corner moved by what the pointer moved (50 and 30 screen pixels), the same as a press exactly on it
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 1000, y: 500, width: 2500, height: 1300 }]);
    expect(status()).toHaveTextContent('Area 1: 2500 by 1300 pixels, 1000 pixels from the left and 500 from the top.');
  });

  it('dragging the top-left handle past the opposite corner stops at 8 pixels', () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial={one} onChange={onChange} />);
    act(() => box(1).focus());
    const handle = container.querySelector('[data-handle="nw"]');
    if (!handle) throw new Error('the corner handle is missing');
    down(handle, 100, 50);
    move(overlay(), 399, 199);
    up(overlay(), 399, 199);
    expect(lastCall(onChange)).toEqual([{ id: 1, x: 2992, y: 1492, width: 8, height: 8 }]);
  });

  it('a cancelled drag puts the box back', () => {
    const onChange = vi.fn();
    render(<Harness initial={one} onChange={onChange} />);
    down(box(1), 200, 100);
    move(overlay(), 260, 120);
    fireEvent.pointerCancel(overlay(), { pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(box(1).style.left).toBe('25%');
  });

  it('puts each box on the picture by percent, so the preview size cannot move it', () => {
    render(<Harness initial={[area(1, 1000, 500, 2000, 1000)]} />);
    expect(box(1).style).toMatchObject({ left: '25%', top: '25%', width: '50%', height: '50%' });
  });
});

describe('while a read is running', () => {
  const two = [area(1, 100, 100, 500, 300), area(2, 700, 100, 500, 300)];

  it('locks everything: the buttons, the keys and the pointer', () => {
    const onChange = vi.fn();
    render(<Harness initial={two} disabled onChange={onChange} />);
    expect(screen.getByRole('button', { name: /add area/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /clear areas/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove area 1' })).toBeDisabled();
    expect(box(1)).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(box(1), { key: 'Delete' });
    fireEvent.keyDown(box(1), { key: 'ArrowRight' });
    down(overlay(), 40, 20);
    move(overlay(), 140, 120);
    up(overlay(), 140, 120);
    down(box(1), 20, 20);
    move(overlay(), 60, 60);
    up(overlay(), 60, 60);
    expect(onChange).not.toHaveBeenCalled();
  });
});
