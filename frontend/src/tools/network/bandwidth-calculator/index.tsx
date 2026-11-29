import { AlertCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { formatBytes } from '@/lib/format';
import {
  calculateTransferTime,
  type BandwidthUnit,
  type FileSizeUnit,
} from './logic';
import { toolMeta } from './meta';

const SIZE_UNIT_OPTIONS: readonly SelectOptionItem<FileSizeUnit>[] = [
  { value: 'B', label: 'B (Bytes)' },
  { value: 'KB', label: 'KB (10³)' },
  { value: 'MB', label: 'MB (10⁶)' },
  { value: 'GB', label: 'GB (10⁹)' },
  { value: 'TB', label: 'TB (10¹²)' },
  { value: 'KiB', label: 'KiB (2¹⁰)' },
  { value: 'MiB', label: 'MiB (2²⁰)' },
  { value: 'GiB', label: 'GiB (2³⁰)' },
  { value: 'TiB', label: 'TiB (2⁴⁰)' },
];

const SPEED_UNIT_OPTIONS: readonly SelectOptionItem<BandwidthUnit>[] = [
  { value: 'Kbps', label: 'Kbps (Kilobits/s)' },
  { value: 'Mbps', label: 'Mbps (Megabits/s)' },
  { value: 'Gbps', label: 'Gbps (Gigabits/s)' },
  { value: 'KB/s', label: 'KB/s (Kilobytes/s)' },
  { value: 'MB/s', label: 'MB/s (Megabytes/s)' },
  { value: 'GB/s', label: 'GB/s (Gigabytes/s)' },
];

const QUICK_SCENARIOS: readonly {
  label: string;
  size: string;
  sizeUnit: FileSizeUnit;
  speed: string;
  speedUnit: BandwidthUnit;
}[] = [
  { label: '10 GB Backup @ 100 Mbps', size: '10', sizeUnit: 'GB', speed: '100', speedUnit: 'Mbps' },
  { label: '50 GiB Game @ 1 Gbps', size: '50', sizeUnit: 'GiB', speed: '1', speedUnit: 'Gbps' },
  { label: '4 TB NAS Sync @ 2.5 Gbps', size: '4', sizeUnit: 'TB', speed: '2.5', speedUnit: 'Gbps' },
];

export default function BandwidthCalculatorTool() {
  const sizeInputId = useId();
  const speedInputId = useId();

  const [sizeRaw, setSizeRaw] = useState('10');
  const [sizeUnit, setSizeUnit] = useState<FileSizeUnit>('GB');
  const [speedRaw, setSpeedRaw] = useState('100');
  const [speedUnit, setSpeedUnit] = useState<BandwidthUnit>('Mbps');
  const [overhead, setOverhead] = useState(5);

  const result = useMemo(
    () =>
      calculateTransferTime(
        Number(sizeRaw),
        sizeUnit,
        Number(speedRaw),
        speedUnit,
        overhead,
      ),
    [sizeRaw, sizeUnit, speedRaw, speedUnit, overhead],
  );

  function handleReset() {
    setSizeRaw('10');
    setSizeUnit('GB');
    setSpeedRaw('100');
    setSpeedUnit('Mbps');
    setOverhead(5);
  }

  const data = result.data;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        {/* Inputs Card */}
        <div className="flex flex-col gap-5 rounded-lg border bg-card p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* File Size */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={sizeInputId} className="text-xs text-muted-foreground">
                File / Payload Size
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id={sizeInputId}
                  type="number"
                  min={0}
                  step="any"
                  value={sizeRaw}
                  onChange={(e) => setSizeRaw(e.target.value)}
                  className="font-mono"
                />
                <SelectOption
                  label=""
                  value={sizeUnit}
                  options={SIZE_UNIT_OPTIONS}
                  onValueChange={setSizeUnit}
                  triggerClassName="w-36 font-mono text-xs"
                />
              </div>
            </div>

            {/* Link Speed */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={speedInputId} className="text-xs text-muted-foreground">
                Network Link Speed
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id={speedInputId}
                  type="number"
                  min={0.001}
                  step="any"
                  value={speedRaw}
                  onChange={(e) => setSpeedRaw(e.target.value)}
                  className="font-mono"
                />
                <SelectOption
                  label=""
                  value={speedUnit}
                  options={SPEED_UNIT_OPTIONS}
                  onValueChange={setSpeedUnit}
                  triggerClassName="w-44 font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {/* Protocol Overhead Slider */}
          <div className="flex flex-col gap-2 sm:max-w-md">
            <div className="flex items-center justify-between text-xs">
              <Label className="text-xs font-medium">
                TCP / TLS / Ethernet Overhead
              </Label>
              <span className="font-mono text-muted-foreground tabular-nums">{overhead}%</span>
            </div>
            <Slider
              aria-label="Protocol overhead percentage"
              min={0}
              max={25}
              step={1}
              value={[overhead]}
              onValueChange={(vals) => {
                const v = vals[0];
                if (v !== undefined) setOverhead(v);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Scenarios:</span>
            {QUICK_SCENARIOS.map((sc) => (
              <Button
                key={sc.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSizeRaw(sc.size);
                  setSizeUnit(sc.sizeUnit);
                  setSpeedRaw(sc.speed);
                  setSpeedUnit(sc.speedUnit);
                }}
                className="h-7 px-2.5 text-xs"
              >
                {sc.label}
              </Button>
            ))}
          </div>

          {result.error && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{result.error}</span>
            </p>
          )}
        </div>

        {data && (
          <>
            {/* Primary Results */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="flex items-start justify-between gap-2 rounded-lg border bg-card p-5">
                <div>
                  <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Estimated Transfer Time
                  </div>
                  <div
                    className="mt-1.5 font-mono text-3xl font-bold tabular-nums"
                    aria-live="polite"
                  >
                    {data.durationFormatted}
                  </div>
                </div>
                <CopyButton value={data.summaryText} label="Copy summary" />
              </div>

              <div className="rounded-lg border bg-card p-5">
                <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Effective Throughput
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums">
                  {data.effectiveMegabytesPerSec} MB/s
                </div>
                <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {data.effectiveMebibytesPerSec} MiB/s · {data.effectiveMegabitsPerSec} Mbps
                </div>
              </div>

              <div className="rounded-lg border bg-card p-5">
                <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Payload Size Breakdown
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums">
                  {formatBytes(data.totalBytes)}
                </div>
                <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {Math.round(data.totalBytes).toLocaleString('en-US')} bytes
                </div>
              </div>
            </div>

            {/* Common Speeds Comparison Table */}
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <h2 className="text-sm font-semibold">
                Comparison Across Common Link Speeds ({overhead}% overhead)
              </h2>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/70">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Connection</th>
                      <th className="px-3.5 py-2.5 font-semibold">Effective Rate</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Transfer Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.comparisonRows.map((row) => (
                      <tr key={row.label}>
                        <td className="px-3.5 py-2.5 font-medium">{row.label}</td>
                        <td className="px-3.5 py-2.5 font-mono text-muted-foreground">
                          {row.effectiveMBps}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-right tabular-nums">
                          {row.durationFormatted}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </ToolPageShell>
  );
}
