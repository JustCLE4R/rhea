import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
  DEFAULT_BORDER_RADIUS_OPTIONS,
  DEFAULT_BOX_SHADOW_OPTIONS,
  DEFAULT_GRADIENT_OPTIONS,
  buildBorderRadiusCss,
  buildBoxShadowCss,
  buildGradientCss,
  type BorderRadiusOptions,
  type BorderRadiusUnit,
  type BoxShadowOptions,
  type GradientOptions,
  type GradientType,
} from './logic';
import { toolMeta } from './meta';

type BuilderTab = 'gradient' | 'shadow' | 'radius';

const GRADIENT_TYPE_OPTIONS: readonly SelectOptionItem<GradientType>[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial' },
];

const RADIUS_UNIT_OPTIONS: readonly SelectOptionItem<BorderRadiusUnit>[] = [
  { value: 'px', label: 'Pixels (px)' },
  { value: '%', label: 'Percent (%)' },
];

interface LabeledSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}

function LabeledSlider({ label, value, min, max, unit = '', onChange }: LabeledSliderProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <Label className="text-xs font-medium">{label}</Label>
        <span className="font-mono text-muted-foreground tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <Slider
        aria-label={label}
        min={min}
        max={max}
        step={1}
        value={[value]}
        onValueChange={(vals) => {
          const next = vals[0];
          if (next !== undefined) onChange(next);
        }}
      />
    </div>
  );
}

export default function CssVisualGeneratorTool() {
  const [activeTab, setActiveTab] = useState<BuilderTab>('gradient');
  const [gradient, setGradient] = useState<GradientOptions>(DEFAULT_GRADIENT_OPTIONS);
  const [shadow, setShadow] = useState<BoxShadowOptions>(DEFAULT_BOX_SHADOW_OPTIONS);
  const [radius, setRadius] = useState<BorderRadiusOptions>(DEFAULT_BORDER_RADIUS_OPTIONS);
  const [lightStage, setLightStage] = useState(true);

  const gradientOut = useMemo(() => buildGradientCss(gradient), [gradient]);
  const shadowOut = useMemo(() => buildBoxShadowCss(shadow), [shadow]);
  const radiusOut = useMemo(() => buildBorderRadiusCss(radius), [radius]);

  const activeOut =
    activeTab === 'gradient' ? gradientOut : activeTab === 'shadow' ? shadowOut : radiusOut;

  function handleReset() {
    setGradient(DEFAULT_GRADIENT_OPTIONS);
    setShadow(DEFAULT_BOX_SHADOW_OPTIONS);
    setRadius(DEFAULT_BORDER_RADIUS_OPTIONS);
    setLightStage(true);
  }

  function handleAddStop() {
    if (gradient.stops.length >= 4) return;
    const nextId = `stop-${Date.now()}`;
    setGradient((prev) => ({
      ...prev,
      stops: [...prev.stops, { id: nextId, color: '#06b6d4', position: 100 }],
    }));
  }

  function handleRemoveStop(id: string) {
    if (gradient.stops.length <= 2) return;
    setGradient((prev) => ({
      ...prev,
      stops: prev.stops.filter((stop) => stop.id !== id),
    }));
  }

  const maxRadius = radius.unit === '%' ? 50 : 120;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <Tabs
        value={activeTab}
        onValueChange={(val) => {
          if (val === 'gradient' || val === 'shadow' || val === 'radius') {
            setActiveTab(val);
          }
        }}
        className="flex flex-col gap-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="gradient">Gradient</TabsTrigger>
            <TabsTrigger value="shadow">Box Shadow</TabsTrigger>
            <TabsTrigger value="radius">Border Radius</TabsTrigger>
          </TabsList>

          <ToggleOption
            label="Light preview stage"
            checked={lightStage}
            onCheckedChange={setLightStage}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left Column: Controls per Tab */}
          <div className="rounded-lg border bg-card p-4">
            <TabsContent value="gradient" className="mt-0 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SelectOption
                  label="Type"
                  value={gradient.type}
                  options={GRADIENT_TYPE_OPTIONS}
                  onValueChange={(type) => setGradient((prev) => ({ ...prev, type }))}
                  triggerClassName="w-36"
                />
                {gradient.stops.length < 4 && (
                  <Button type="button" size="sm" variant="outline" onClick={handleAddStop}>
                    <Plus aria-hidden />
                    Add color stop
                  </Button>
                )}
              </div>

              {gradient.type === 'linear' && (
                <LabeledSlider
                  label="Angle"
                  value={gradient.angle}
                  min={0}
                  max={360}
                  unit="°"
                  onChange={(angle) => setGradient((prev) => ({ ...prev, angle }))}
                />
              )}

              <div className="flex flex-col gap-3">
                <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Color Stops ({gradient.stops.length}/4)
                </div>
                {gradient.stops.map((stop, idx) => (
                  <div
                    key={stop.id}
                    className="flex flex-col gap-3 rounded-md border bg-muted/20 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={stop.color}
                          aria-label={`Stop ${idx + 1} color`}
                          onChange={(e) =>
                            setGradient((prev) => ({
                              ...prev,
                              stops: prev.stops.map((s) =>
                                s.id === stop.id ? { ...s, color: e.target.value } : s,
                              ),
                            }))
                          }
                          className="h-8 w-11 cursor-pointer rounded border bg-transparent p-0.5"
                        />
                        <span className="font-mono text-xs">{stop.color}</span>
                      </div>
                      {gradient.stops.length > 2 && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove stop ${idx + 1}`}
                          onClick={() => handleRemoveStop(stop.id)}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      )}
                    </div>
                    <LabeledSlider
                      label={`Stop ${idx + 1} position`}
                      value={stop.position}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(position) =>
                        setGradient((prev) => ({
                          ...prev,
                          stops: prev.stops.map((s) =>
                            s.id === stop.id ? { ...s, position } : s,
                          ),
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="shadow" className="mt-0 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={shadow.primary.color}
                    aria-label="Primary shadow color"
                    onChange={(e) =>
                      setShadow((prev) => ({
                        ...prev,
                        primary: { ...prev.primary, color: e.target.value },
                      }))
                    }
                    className="h-8 w-11 cursor-pointer rounded border bg-transparent p-0.5"
                  />
                  <span className="font-mono text-xs">{shadow.primary.color}</span>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <ToggleOption
                    label="Inset"
                    checked={shadow.primary.inset}
                    onCheckedChange={(inset) =>
                      setShadow((prev) => ({
                        ...prev,
                        primary: { ...prev.primary, inset },
                      }))
                    }
                  />
                  <ToggleOption
                    label="Layered ambient shadow"
                    checked={shadow.includeAmbient}
                    onCheckedChange={(includeAmbient) =>
                      setShadow((prev) => ({ ...prev, includeAmbient }))
                    }
                  />
                </div>
              </div>

              <LabeledSlider
                label="Horizontal offset (X)"
                value={shadow.primary.x}
                min={-64}
                max={64}
                unit="px"
                onChange={(x) =>
                  setShadow((prev) => ({ ...prev, primary: { ...prev.primary, x } }))
                }
              />
              <LabeledSlider
                label="Vertical offset (Y)"
                value={shadow.primary.y}
                min={-64}
                max={64}
                unit="px"
                onChange={(y) =>
                  setShadow((prev) => ({ ...prev, primary: { ...prev.primary, y } }))
                }
              />
              <LabeledSlider
                label="Blur radius"
                value={shadow.primary.blur}
                min={0}
                max={120}
                unit="px"
                onChange={(blur) =>
                  setShadow((prev) => ({ ...prev, primary: { ...prev.primary, blur } }))
                }
              />
              <LabeledSlider
                label="Spread radius"
                value={shadow.primary.spread}
                min={-48}
                max={48}
                unit="px"
                onChange={(spread) =>
                  setShadow((prev) => ({ ...prev, primary: { ...prev.primary, spread } }))
                }
              />
              <LabeledSlider
                label="Shadow opacity"
                value={shadow.primary.opacity}
                min={0}
                max={100}
                unit="%"
                onChange={(opacity) =>
                  setShadow((prev) => ({ ...prev, primary: { ...prev.primary, opacity } }))
                }
              />
            </TabsContent>

            <TabsContent value="radius" className="mt-0 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ToggleOption
                  label="Link all 4 corners"
                  checked={radius.linked}
                  onCheckedChange={(linked) => setRadius((prev) => ({ ...prev, linked }))}
                />
                <SelectOption
                  label="Unit"
                  value={radius.unit}
                  options={RADIUS_UNIT_OPTIONS}
                  onValueChange={(unit) => setRadius((prev) => ({ ...prev, unit }))}
                  triggerClassName="w-36"
                />
              </div>

              {radius.linked ? (
                <LabeledSlider
                  label="All corners"
                  value={Math.min(radius.all, maxRadius)}
                  min={0}
                  max={maxRadius}
                  unit={radius.unit}
                  onChange={(all) => setRadius((prev) => ({ ...prev, all }))}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <LabeledSlider
                    label="Top-left"
                    value={Math.min(radius.topLeft, maxRadius)}
                    min={0}
                    max={maxRadius}
                    unit={radius.unit}
                    onChange={(topLeft) => setRadius((prev) => ({ ...prev, topLeft }))}
                  />
                  <LabeledSlider
                    label="Top-right"
                    value={Math.min(radius.topRight, maxRadius)}
                    min={0}
                    max={maxRadius}
                    unit={radius.unit}
                    onChange={(topRight) => setRadius((prev) => ({ ...prev, topRight }))}
                  />
                  <LabeledSlider
                    label="Bottom-right"
                    value={Math.min(radius.bottomRight, maxRadius)}
                    min={0}
                    max={maxRadius}
                    unit={radius.unit}
                    onChange={(bottomRight) => setRadius((prev) => ({ ...prev, bottomRight }))}
                  />
                  <LabeledSlider
                    label="Bottom-left"
                    value={Math.min(radius.bottomLeft, maxRadius)}
                    min={0}
                    max={maxRadius}
                    unit={radius.unit}
                    onChange={(bottomLeft) => setRadius((prev) => ({ ...prev, bottomLeft }))}
                  />
                </div>
              )}
            </TabsContent>
          </div>

          {/* Right Column: Live Preview + Tailwind + CSS Editor */}
          <div className="flex flex-col gap-4">
            <div
              className={cn(
                'flex min-h-64 items-center justify-center rounded-lg border p-8 transition-colors',
                lightStage ? 'bg-slate-100 text-slate-900' : 'bg-slate-900 text-slate-100',
              )}
            >
              <div
                className="flex h-40 w-64 items-center justify-center border border-white/20 px-4 text-center text-sm font-medium transition-all"
                style={{
                  background:
                    activeTab === 'gradient'
                      ? gradientOut.cssValue
                      : lightStage
                        ? '#ffffff'
                        : '#1e293b',
                  color: activeTab === 'gradient' ? '#ffffff' : undefined,
                  boxShadow:
                    activeTab === 'shadow'
                      ? shadowOut.cssValue
                      : '0 4px 12px rgba(15, 23, 42, 0.08)',
                  borderRadius: activeTab === 'radius' ? radiusOut.cssValue : '16px',
                }}
              >
                Live Preview
              </div>
            </div>

            {/* Copyable Tailwind Arbitrary Class */}
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Tailwind Arbitrary Class
                </div>
                <div className="truncate font-mono text-xs text-foreground">
                  {activeOut.tailwindClass}
                </div>
              </div>
              <CopyButton
                value={activeOut.tailwindClass}
                label="Copy class"
                successMessage="Copied Tailwind class"
              />
            </div>

            <CodeEditor
              label="Generated CSS"
              value={activeOut.cssRule}
              language="css"
              readOnly
              downloadFileName={`css-${activeTab}.css`}
              downloadMimeType="text/css"
              minHeightClassName="min-h-36"
            />
          </div>
        </div>
      </Tabs>
    </ToolPageShell>
  );
}
