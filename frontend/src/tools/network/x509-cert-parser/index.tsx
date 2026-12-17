import {
  CheckCircle2,
  Clock,
  FileCheck2,
  Info,
  XCircle,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
  SAMPLE_CERTIFICATE_PEM,
  computeCertificateFingerprintSha256,
  formatCertificateAsJson,
  parseX509Pem,
  type CertValidityStatus,
} from './logic';
import { toolMeta } from './meta';

function ValidityBadge({ status, label }: { status: CertValidityStatus; label: string }) {
  const Icon =
    status === 'valid' ? CheckCircle2 : status === 'not-yet-valid' ? Clock : XCircle;
  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1.5 px-2.5 py-1 text-xs font-semibold',
        status === 'valid' && 'border-success/30 bg-success/10 text-success',
        status === 'not-yet-valid' && 'border-warning/30 bg-warning/10 text-warning',
        status === 'expired' && 'border-destructive/30 bg-destructive/10 text-destructive',
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      <span>{label}</span>
    </Badge>
  );
}

export default function X509CertParserTool() {
  const [pem, setPem] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<'overview' | 'json'>('overview');
  const reqIdRef = useRef(0);

  const parsed = useMemo(() => parseX509Pem(pem, now), [pem, now]);
  const cert = parsed.cert;

  function refreshFingerprint(nextPem: string, refDate: Date) {
    const reqId = ++reqIdRef.current;
    const res = parseX509Pem(nextPem, refDate);
    if (!res.cert) {
      setFingerprint(null);
      return;
    }
    void computeCertificateFingerprintSha256(res.cert.derBytes).then((fp) => {
      if (reqId === reqIdRef.current) {
        setFingerprint(fp);
      }
    });
  }

  function handlePemChange(next: string) {
    const refDate = new Date();
    setPem(next);
    setNow(refDate);
    refreshFingerprint(next, refDate);
  }

  function handleLoadSample() {
    handlePemChange(SAMPLE_CERTIFICATE_PEM);
  }

  function handleReset() {
    reqIdRef.current += 1;
    setPem('');
    setFingerprint(null);
    setViewTab('overview');
  }

  return (
    <ToolPageShell
      meta={toolMeta}
      onReset={handleReset}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={handleLoadSample}>
          <FileCheck2 aria-hidden />
          Load sample
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {/* Accurate Security Scope Banner (docs/design/security-and-privacy.md) */}
        <div className="flex items-start gap-2.5 rounded-lg border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <div>
            <strong className="text-foreground">Local ASN.1 inspection only.</strong> This tool
            decodes X.509 certificate metadata and computes SHA-256 fingerprints locally in your
            browser — it does <strong>not</strong> verify CA trust chains, cryptographic
            signatures, or OCSP/CRL revocation status.
          </div>
        </div>

        <CodeTextarea
          label="PEM Certificate (-----BEGIN CERTIFICATE-----)"
          value={pem}
          onChange={handlePemChange}
          placeholder="-----BEGIN CERTIFICATE-----&#10;MIIB...&#10;-----END CERTIFICATE-----"
          error={parsed.error}
          minHeightClassName="min-h-40"
        />

        {cert && (
          <>
            <div className="flex flex-wrap items-center gap-2" role="status">
              <ValidityBadge status={cert.validityStatus} label={cert.validityLabel} />
              <Badge variant="secondary" className="font-mono">
                X.509 {cert.version}
              </Badge>
              <Badge variant="secondary">{cert.publicKeyAlgorithm}</Badge>
              {cert.isCa && <Badge variant="outline">CA: TRUE</Badge>}
              {cert.selfIssued && <Badge variant="outline">Self-Issued</Badge>}
            </div>

            <Tabs
              value={viewTab}
              onValueChange={(v) => {
                if (v === 'overview' || v === 'json') setViewTab(v);
              }}
              className="flex flex-col gap-4"
            >
              <TabsList>
                <TabsTrigger value="overview">Certificate Overview</TabsTrigger>
                <TabsTrigger value="json">Raw JSON</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="mt-0 flex flex-col gap-4">
                {/* SHA-256 Fingerprint */}
                {fingerprint && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        SHA-256 Certificate Fingerprint
                      </div>
                      <div className="mt-1 font-mono text-xs font-semibold break-all">
                        {fingerprint}
                      </div>
                    </div>
                    <CopyButton value={fingerprint} label="Copy SHA-256" />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Subject */}
                  <div className="flex flex-col gap-2 rounded-lg border bg-card p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        Subject
                      </h2>
                      <CopyButton value={cert.subjectSummary} variant="ghost" />
                    </div>
                    <div className="font-mono text-xs font-semibold break-words">
                      {cert.subjectSummary}
                    </div>
                  </div>

                  {/* Issuer */}
                  <div className="flex flex-col gap-2 rounded-lg border bg-card p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        Issuer
                      </h2>
                      <CopyButton value={cert.issuerSummary} variant="ghost" />
                    </div>
                    <div className="font-mono text-xs font-semibold break-words">
                      {cert.issuerSummary}
                    </div>
                  </div>
                </div>

                {/* Metadata Details Grid */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { label: 'Valid From (UTC)', value: cert.validFromIso },
                    { label: 'Valid Until (UTC)', value: cert.validToIso },
                    {
                      label: 'Public Key',
                      value: `${cert.publicKeyAlgorithm} · ${cert.publicKeySizeLabel}`,
                    },
                    { label: 'Signature Algorithm', value: cert.signatureAlgorithm },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border bg-card p-3.5">
                      <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        {item.label}
                      </div>
                      <div className="mt-1 font-mono text-xs font-medium break-words">
                        {item.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Serial Number */}
                <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Serial Number (Hex)
                    </div>
                    <div className="mt-0.5 font-mono text-xs break-all">
                      {cert.serialNumberHex}
                    </div>
                  </div>
                  <CopyButton value={cert.serialNumberHex} variant="ghost" />
                </div>

                {/* Subject Alternative Names */}
                <section className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
                  <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Subject Alternative Names ({cert.subjectAltNames.length})
                  </h2>
                  {cert.subjectAltNames.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {cert.subjectAltNames.map((san, idx) => (
                        <Badge
                          key={`${san.type}-${san.value}-${idx}`}
                          variant="secondary"
                          className="gap-1.5 font-mono text-xs"
                        >
                          <span className="text-muted-foreground">{san.type}:</span>
                          <span>{san.value}</span>
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No Subject Alternative Name (SAN) extension present.
                    </p>
                  )}
                </section>
              </TabsContent>

              <TabsContent value="json" className="mt-0">
                <CodeEditor
                  label="Decoded Certificate JSON"
                  language="json"
                  value={formatCertificateAsJson(cert, fingerprint)}
                  readOnly
                  downloadFileName="certificate.json"
                  downloadMimeType="application/json"
                  minHeightClassName="min-h-80"
                />
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
    </ToolPageShell>
  );
}
