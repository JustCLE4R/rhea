import { AlertCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SAMPLE_IPV6, analyzeIpv6 } from './logic';
import { toolMeta } from './meta';

const EXAMPLES = [
  { label: 'RFC 5952 Sample /64', value: SAMPLE_IPV6 },
  { label: 'Cloudflare DNS', value: '2606:4700:4700::1111/64' },
  { label: 'ULA Private /48', value: 'fd12:3456:789a::1/48' },
  { label: 'Link-Local', value: 'fe80::1ff:fe23:4567:890a/64' },
  { label: 'IPv4-Mapped', value: '::ffff:192.0.2.128/96' },
];

export default function Ipv6ConverterTool() {
  const addrInputId = useId();
  const [input, setInput] = useState(SAMPLE_IPV6);

  const result = useMemo(() => analyzeIpv6(input), [input]);
  const data = result.data;

  function handleReset() {
    setInput(SAMPLE_IPV6);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={addrInputId} className="text-xs text-muted-foreground">
              IPv6 Address (with optional /0–128 prefix or trailing IPv4 dotted quad)
            </Label>
            <Input
              id={addrInputId}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="2001:0db8:0000:0000:0001::1/64"
              spellCheck={false}
              aria-invalid={result.error ? true : undefined}
              className="font-mono text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Examples:</span>
            {EXAMPLES.map((ex) => (
              <Button
                key={ex.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setInput(ex.value)}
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
            <div className="flex flex-wrap items-center gap-2" role="status">
              <Badge variant="secondary" className="font-mono">
                /{data.prefix}
              </Badge>
              <Badge variant="outline">{data.scope}</Badge>
              {data.ipv4Mapped && (
                <Badge variant="secondary" className="font-mono">
                  IPv4: {data.ipv4Mapped}
                </Badge>
              )}
              {data.zoneId && (
                <Badge variant="secondary" className="font-mono">
                  Zone: %{data.zoneId}
                </Badge>
              )}
            </div>

            {/* Compressed vs Expanded Cards */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card p-4">
                <div className="min-w-0">
                  <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Compressed (RFC 5952 Canonical)
                  </div>
                  <div className="mt-1 font-mono text-base font-bold break-all">
                    {data.compressed}
                  </div>
                </div>
                <CopyButton value={data.compressed} />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card p-4">
                <div className="min-w-0">
                  <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Fully Expanded (32 Hex Digits)
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold break-all">
                    {data.expanded}
                  </div>
                </div>
                <CopyButton value={data.expanded} />
              </div>
            </div>

            {/* Subnet Prefix Range & BigInt Count */}
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  Subnet Prefix Details ({data.cidrCompressed})
                </h2>
                <CopyButton value={data.cidrCompressed} label="Copy CIDR" />
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                      Prefix Start Address
                    </div>
                    <div className="font-mono text-xs font-semibold break-all">
                      {data.subnetStartExpanded}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      ({data.subnetStartCompressed})
                    </div>
                  </div>
                  <CopyButton value={data.subnetStartCompressed} variant="ghost" />
                </div>

                <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                      Prefix End Address
                    </div>
                    <div className="font-mono text-xs font-semibold break-all">
                      {data.subnetEndExpanded}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      ({data.subnetEndCompressed})
                    </div>
                  </div>
                  <CopyButton value={data.subnetEndCompressed} variant="ghost" />
                </div>

                <div className="rounded-md border bg-muted/30 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                    Total Addresses in /{data.prefix}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold break-all">
                    {data.addressCountLabel}
                  </div>
                </div>

                {data.slash64BlocksLabel && (
                  <div className="rounded-md border bg-muted/30 px-3.5 py-2.5">
                    <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                      Standard /64 Subnets Contained
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-semibold">
                      {data.slash64BlocksLabel}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* 128-bit Binary Groups */}
            <section className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">128-Bit Binary Hextets</h2>
                <CopyButton value={data.binaryGroups.join(':')} variant="ghost" label="Copy" />
              </div>
              <div className="grid grid-cols-1 gap-2 font-mono text-xs sm:grid-cols-2 lg:grid-cols-4">
                {data.binaryGroups.map((bin, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded border bg-muted/30 px-2.5 py-1.5"
                  >
                    <span className="text-muted-foreground">#{idx + 1}</span>
                    <span>{bin}</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </ToolPageShell>
  );
}
