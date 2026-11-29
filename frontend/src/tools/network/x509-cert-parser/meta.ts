import { lazy } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'x509-cert-parser',
  slug: 'x509-cert-parser',
  name: 'X.509 PEM Certificate Parser',
  shortDescription:
    'Decode PEM X.509 certificates locally: Subject, Issuer, SANs, validity, keys, and SHA-256 fingerprint.',
  description:
    'Inspect X.509 v1–v3 PEM certificates locally in your browser using a pure ASN.1 DER decoder and Web Crypto SHA-256 fingerprinting — view Subject, Issuer, SANs, public key details, and expiry status.',
  category: 'network',
  keywords: [
    'x509',
    'pem',
    'certificate',
    'ssl',
    'tls',
    'crt',
    'asn1',
    'der',
    'san',
    'subject alternative name',
    'fingerprint',
  ],
  icon: ShieldCheck,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
