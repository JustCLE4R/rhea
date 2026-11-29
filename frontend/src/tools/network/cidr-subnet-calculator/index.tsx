import { AlertCircle, AlertTriangle, Download, Info } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadText } from '@/lib/download';
import { formatNumber } from '@/lib/format';
import {
  DEFAULT_CIDR_INPUT,
  MAX_SPLIT_SUBNETS,
  calculateIpv4Subnet,
  formatSplitSubnetsCsv,
  prefixToMaskUint32,
  splitIpv4Subnet,
  uint32ToIpv4,
} from './logic';
import { toolMeta } from './meta';

type PrefixString = `${number}`;

const PREFIX_OPTIONS: readonly SelectOptionItem<PrefixString>[] = Array.from(
  { length: 33 },
  (_, p) => ({
    value: `${p}` as PrefixString,
    label: `/${p} (${uint32ToIpv4(prefixToMaskUint32(p))})`,
  }),
);

const QUICK_EXAMPLES = [
  { label: 'Home LAN /24', value: '192.168.1.10/24' },
  { label: 'VPC Block /16', value: '10.24.0.0/16' },
  { label: 'P2P Link /31', value: '172.16.0.8/31' },
  { label: 'Single Host /32', value: '203.0.113.42/32' },
];

export default function CidrSubnetCalculatorTool() {
  const cidrInputId = useId();
  const [cidrInput, setCidrInput] = useState(DEFAULT_CIDR_INPUT);
  const [fallbackPrefix, setFallbackPrefix] = useState<PrefixString>('24');
  const [splitTargetPrefix, setSplitTargetPrefix] = useState<PrefixString>('26');

  const result = useMemo(
    () => calculateIpv4Subnet(cidrInput, Number(fallbackPrefix)),
    [cidrInput, fallbackPrefix],
  );

  const activePrefix = result.data?.prefix ?? Number(fallbackPrefix);

  const splitPrefixOptions = useMemo<readonly SelectOptionItem<PrefixString>[]>(() => {
    if (activePrefix >= 32) return [];
    const list: SelectOptionItem<PrefixString>[] = [];
    for (let p = activePrefix + 1; p <= 32; p += 1) {
      const subCount = 2 ** (p - activePrefix);
      list.push({
        value: `${p}` as PrefixString,
        label: `/${p} (${formatNumber(subCount)} subnets)`,
      });
    }
    return list;
  }, [activePrefix]);

  const effectiveSplitTarget = useMemo(() => {
    const num = Number(splitTargetPrefix);
    if (num > activePrefix && num <= 32) return num;
    return Math.min(32, activePrefix + 2);
  }, [activePrefix, splitTargetPrefix]);

  const splitResult = useMemo(() => {
    if (!result.data || result.data.prefix >= 32) return null;
    return splitIpv4Subnet(result.data.networkUint32, result.data.prefix, effectiveSplitTarget);
  }, [result.data, effectiveSplitTarget]);

  function handlePrefixSelect(next: PrefixString) {
    setFallbackPrefix(next);
    const trimmed = cidrInput.trim();
    if (trimmed.includes('/')) {
      const ipOnly = trimmed.split('/')[0] ?? '';
      setCidrInput(`${ipOnly}/${next}`);
    }
  }

  function handleReset() {
    setCidrInput(DEFAULT_CIDR_INPUT);
    setFallbackPrefix('24');
    setSplitTargetPrefix('26');
  }

  const data = result.data;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        {/* Input Bar + Quick Presets */}
        <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor={cidrInputId} className="text-xs text-muted-foreground">
                IPv4 Address or CIDR Block (accepts /prefix or /netmask)
              </Label>
              <Input
                id={cidrInputId}
                value={cidrInput}
                onChange={(e) => setCidrInput(e.target.value)}
                placeholder="192.168.1.10/24 or 10.0.0.1/255.255.252.0"
                spellCheck={false}
                aria-invalid={result.error ? true : undefined}
                className="font-mono text-sm"
              />
            </div>

            <SelectOption
              label="Prefix / Mask"
              value={`${activePrefix}` as PrefixString}
              options={PREFIX_OPTIONS}
              onValueChange={handlePrefixSelect}
              triggerClassName="w-56 font-mono text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Examples:</span>
            {QUICK_EXAMPLES.map((ex) => (
              <Button
                key={ex.value}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCidrInput(ex.value)}
                className="h-7 px-2.5 text-xs"
              >
                {ex.label}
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
            {/* Scope & Special Prefix Notice */}
            <div className="flex flex-wrap items-center gap-2" role="status">
              <Badge variant="secondary" className="font-mono">
                {data.cidrNotation}
              </Badge>
              <Badge variant="outline">Class {data.ipClass}</Badge>
              <Badge
                variant="outline"
                className={
                  data.isPrivate
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-primary/30 bg-primary/10 text-foreground'
                }
              >
                {data.scope}
              </Badge>
            </div>

            {data.note && (
              <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                <Info className="size-4 shrink-0 text-primary" aria-hidden />
                <span>{data.note}</span>
              </div>
            )}

            {/* Key Subnet Metrics Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Network Address', value: data.networkAddress },
                { label: 'Broadcast Address', value: data.broadcastAddress },
                { label: 'First Usable Host', value: data.firstUsableHost },
                { label: 'Last Usable Host', value: data.lastUsableHost },
                { label: 'Subnet Mask', value: data.subnetMask },
                { label: 'Wildcard Mask', value: data.wildcardMask },
                { label: 'Total Addresses', value: formatNumber(data.totalAddresses) },
                { label: 'Usable Hosts', value: formatNumber(data.usableHosts) },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3.5"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {item.label}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-sm font-semibold">
                      {item.value}
                    </div>
                  </div>
                  <CopyButton value={item.value} variant="ghost" />
                </div>
              ))}
            </div>

            {/* 32-Bit Binary Breakdown */}
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">32-Bit Binary Representation</h2>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1.5 text-primary font-medium">
                    <span className="size-2 rounded-full bg-primary" aria-hidden />
                    Network bits ({data.prefix})
                  </span>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="size-2 rounded-full bg-muted-foreground" aria-hidden />
                    Host bits ({32 - data.prefix})
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 font-mono text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
                  <span className="text-muted-foreground">IP Binary:</span>
                  <div className="flex items-center gap-2 break-all">
                    <span>
                      <span className="font-bold text-primary">
                        {data.binaryRaw32.slice(0, data.prefix)}
                      </span>
                      <span className="text-muted-foreground">
                        {data.binaryRaw32.slice(data.prefix)}
                      </span>{' '}
                      <span className="text-muted-foreground">({data.binaryDottedIp})</span>
                    </span>
                    <CopyButton value={data.binaryDottedIp} variant="ghost" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
                  <span className="text-muted-foreground">Mask Binary:</span>
                  <div className="flex items-center gap-2 break-all">
                    <span>{data.binaryDottedMask}</span>
                    <CopyButton value={data.binaryDottedMask} variant="ghost" />
                  </div>
                </div>
              </div>
            </section>

            {/* Subnet Splitter */}
            {data.prefix < 32 && splitResult && (
              <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">Subnet Splitter</h2>
                    <p className="text-xs text-muted-foreground">
                      Divide <code className="font-mono">{data.cidrNotation}</code> into smaller
                      equal-sized CIDR blocks.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <SelectOption
                      label="Split into"
                      value={`${effectiveSplitTarget}` as PrefixString}
                      options={splitPrefixOptions}
                      onValueChange={setSplitTargetPrefix}
                      triggerClassName="w-52 font-mono text-xs"
                    />
                    {splitResult.rows.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          downloadText(
                            formatSplitSubnetsCsv(splitResult.rows),
                            `subnets-${data.networkAddress}-${data.prefix}-to-${effectiveSplitTarget}.csv`,
                            'text/csv',
                          )
                        }
                      >
                        <Download aria-hidden />
                        Export CSV
                      </Button>
                    )}
                  </div>
                </div>

                {splitResult.truncated && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning"
                  >
                    <AlertTriangle className="size-4 shrink-0" aria-hidden />
                    <span>
                      Showing the first <strong>{formatNumber(MAX_SPLIT_SUBNETS)}</strong> of{' '}
                      <strong>{formatNumber(splitResult.totalSubnets)}</strong> /{effectiveSplitTarget}{' '}
                      subnets to keep the browser responsive.
                    </span>
                  </div>
                )}

                <div className="max-h-96 overflow-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-muted/90 backdrop-blur-xs">
                      <tr>
                        <th className="px-3 py-2 font-semibold">#</th>
                        <th className="px-3 py-2 font-semibold">Subnet CIDR</th>
                        <th className="px-3 py-2 font-semibold">Usable Host Range</th>
                        <th className="px-3 py-2 font-semibold">Broadcast</th>
                        <th className="px-3 py-2 font-semibold text-right">Hosts</th>
                        <th className="px-3 py-2 font-semibold text-right">Copy</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-mono">
                      {splitResult.rows.map((row) => (
                        <tr key={row.cidr}>
                          <td className="px-3 py-1.5 text-muted-foreground">{row.index}</td>
                          <td className="px-3 py-1.5 font-semibold">{row.cidr}</td>
                          <td className="px-3 py-1.5">
                            {row.firstUsable} – {row.lastUsable}
                          </td>
                          <td className="px-3 py-1.5 text-muted-foreground">{row.broadcast}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">
                            {formatNumber(row.usableHosts)}
                          </td>
                          <td className="px-3 py-1 text-right">
                            <CopyButton value={row.cidr} variant="ghost" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </ToolPageShell>
  );
}
