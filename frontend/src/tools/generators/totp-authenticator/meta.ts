import { lazy } from 'react';
import { Smartphone } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'totp-authenticator',
  slug: 'totp-authenticator',
  name: 'TOTP / 2FA Code Tester',
  shortDescription: 'Generate live RFC 6238 TOTP 2FA codes from Base32 secrets or otpauth:// URIs.',
  description:
    'Inspect and test Time-based One-Time Passwords (RFC 6238) locally with Web Crypto. Paste a Base32 secret or an otpauth:// URI, choose SHA-1 or SHA-256, 6 or 8 digits, and watch the live countdown.',
  category: 'generators',
  keywords: [
    'totp',
    '2fa',
    'mfa',
    'otp',
    'otpauth',
    'authenticator',
    'rfc 6238',
    'base32',
    'two-factor',
  ],
  icon: Smartphone,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
