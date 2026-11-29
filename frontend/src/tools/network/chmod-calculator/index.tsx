import { AlertCircle, AlertTriangle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  CHMOD_PRESETS,
  DEFAULT_CHMOD_STATE,
  buildChmodShellCommand,
  chmodStateToOctal,
  chmodStateToSymbolic,
  getChmodSecurityWarning,
  parseOctalChmod,
  parseSymbolicChmod,
  type ChmodState,
  type RoleTriad,
} from './logic';
import { toolMeta } from './meta';

type RoleKey = 'owner' | 'group' | 'other';
type PermKey = keyof RoleTriad;

const ROLES: readonly { key: RoleKey; label: string; badge: string }[] = [
  { key: 'owner', label: 'Owner (User)', badge: 'u' },
  { key: 'group', label: 'Group', badge: 'g' },
  { key: 'other', label: 'Public (Other)', badge: 'o' },
];

const PERMS: readonly { key: PermKey; label: string; weight: number }[] = [
  { key: 'read', label: 'Read (r)', weight: 4 },
  { key: 'write', label: 'Write (w)', weight: 2 },
  { key: 'execute', label: 'Execute (x)', weight: 1 },
];

export default function ChmodCalculatorTool() {
  const ids = useId();

  const [state, setState] = useState<ChmodState>(DEFAULT_CHMOD_STATE);
  const [octalText, setOctalText] = useState('755');
  const [symbolicText, setSymbolicText] = useState('rwxr-xr-x');
  const [octalError, setOctalError] = useState<string | null>(null);
  const [symbolicError, setSymbolicError] = useState<string | null>(null);
  const [targetFile, setTargetFile] = useState('deploy.sh');
  const [recursive, setRecursive] = useState(false);

  function applyCanonicalState(nextState: ChmodState) {
    setState(nextState);
    setOctalText(chmodStateToOctal(nextState).compactOctal);
    setSymbolicText(chmodStateToSymbolic(nextState));
    setOctalError(null);
    setSymbolicError(null);
  }

  function handleRoleToggle(role: RoleKey, perm: PermKey, checked: boolean) {
    const nextState: ChmodState = {
      ...state,
      [role]: {
        ...state[role],
        [perm]: checked,
      },
    };
    applyCanonicalState(nextState);
  }

  function handleSpecialToggle(key: keyof ChmodState['special'], checked: boolean) {
    const nextState: ChmodState = {
      ...state,
      special: {
        ...state.special,
        [key]: checked,
      },
    };
    applyCanonicalState(nextState);
  }

  function handleOctalChange(raw: string) {
    setOctalText(raw);
    const parsed = parseOctalChmod(raw);
    if (parsed.state) {
      setState(parsed.state);
      setSymbolicText(chmodStateToSymbolic(parsed.state));
      setOctalError(null);
      setSymbolicError(null);
    } else {
      setOctalError(parsed.error);
    }
  }

  function handleSymbolicChange(raw: string) {
    setSymbolicText(raw);
    const parsed = parseSymbolicChmod(raw);
    if (parsed.state) {
      setState(parsed.state);
      setOctalText(chmodStateToOctal(parsed.state).compactOctal);
      setSymbolicError(null);
      setOctalError(null);
    } else {
      setSymbolicError(parsed.error);
    }
  }

  function handleReset() {
    applyCanonicalState(DEFAULT_CHMOD_STATE);
    setTargetFile('deploy.sh');
    setRecursive(false);
  }

  const octalPair = useMemo(() => chmodStateToOctal(state), [state]);
  const shellCmd = useMemo(
    () => buildChmodShellCommand(state, targetFile, recursive),
    [state, targetFile, recursive],
  );
  const warning = useMemo(() => getChmodSecurityWarning(state), [state]);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        {/* Common Presets */}
        <section className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
          <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Common Permission Presets
          </div>
          <div className="flex flex-wrap gap-2">
            {CHMOD_PRESETS.map((preset) => (
              <Button
                key={preset.octal}
                type="button"
                size="sm"
                variant={octalPair.compactOctal === preset.octal ? 'default' : 'outline'}
                title={preset.hint}
                onClick={() => {
                  const parsed = parseOctalChmod(preset.octal);
                  if (parsed.state) applyCanonicalState(parsed.state);
                }}
              >
                <span className="font-mono">{preset.label}</span>
              </Button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
          {/* Left: 3×3 Matrix + Special Bits */}
          <div className="flex flex-col gap-5 rounded-lg border bg-card p-5">
            <h2 className="text-sm font-semibold">Interactive Permission Matrix</h2>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="pb-2.5 font-medium">Scope</th>
                    {PERMS.map((perm) => (
                      <th key={perm.key} className="pb-2.5 text-center font-medium">
                        {perm.label}{' '}
                        <span className="font-mono text-[11px]">(+{perm.weight})</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {ROLES.map((role) => (
                    <tr key={role.key}>
                      <td className="py-3 font-medium">
                        {role.label}{' '}
                        <code className="ml-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                          {role.badge}
                        </code>
                      </td>
                      {PERMS.map((perm) => {
                        const cellId = `${ids}-${role.key}-${perm.key}`;
                        return (
                          <td key={perm.key} className="py-3 text-center">
                            <div className="inline-flex items-center justify-center">
                              <Switch
                                id={cellId}
                                aria-label={`${role.label} ${perm.label}`}
                                checked={state[role.key][perm.key]}
                                onCheckedChange={(checked) =>
                                  handleRoleToggle(role.key, perm.key, checked)
                                }
                              />
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-3 border-t pt-4">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Special Bits (Octal Leading Digit)
              </div>
              <div className="flex flex-wrap gap-5">
                <ToggleOption
                  label="setuid (+4000 · s/S)"
                  hint="Run executable with file owner's UID"
                  checked={state.special.setuid}
                  onCheckedChange={(v) => handleSpecialToggle('setuid', v)}
                />
                <ToggleOption
                  label="setgid (+2000 · s/S)"
                  hint="Inherit directory's group on new files"
                  checked={state.special.setgid}
                  onCheckedChange={(v) => handleSpecialToggle('setgid', v)}
                />
                <ToggleOption
                  label="sticky (+1000 · t/T)"
                  hint="Prevent non-owners from deleting files in shared dirs (/tmp)"
                  checked={state.special.sticky}
                  onCheckedChange={(v) => handleSpecialToggle('sticky', v)}
                />
              </div>
            </div>
          </div>

          {/* Right: Bidirectional Octal / Symbolic / Command */}
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-octal`} className="text-xs text-muted-foreground">
                Octal Representation (e.g. 755, 0644, 4755)
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id={`${ids}-octal`}
                  value={octalText}
                  onChange={(e) => handleOctalChange(e.target.value)}
                  spellCheck={false}
                  aria-invalid={octalError ? true : undefined}
                  className="font-mono text-base font-semibold"
                />
                <CopyButton value={octalPair.compactOctal} />
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                4-digit form: {octalPair.fourDigitOctal}
              </span>
              {octalError && (
                <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden />
                  <span>{octalError}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-symbolic`} className="text-xs text-muted-foreground">
                Symbolic Notation (ls -l)
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id={`${ids}-symbolic`}
                  value={symbolicText}
                  onChange={(e) => handleSymbolicChange(e.target.value)}
                  spellCheck={false}
                  aria-invalid={symbolicError ? true : undefined}
                  className="font-mono text-base font-semibold"
                />
                <CopyButton value={chmodStateToSymbolic(state)} />
              </div>
              {symbolicError && (
                <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden />
                  <span>{symbolicError}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t pt-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-1 flex-col gap-1.5">
                  <Label htmlFor={`${ids}-path`} className="text-xs text-muted-foreground">
                    Target file or directory
                  </Label>
                  <Input
                    id={`${ids}-path`}
                    value={targetFile}
                    onChange={(e) => setTargetFile(e.target.value)}
                    placeholder="deploy.sh"
                    spellCheck={false}
                    className="font-mono text-sm"
                  />
                </div>
                <div className="pb-1.5">
                  <ToggleOption
                    label="Recursive (-R)"
                    checked={recursive}
                    onCheckedChange={setRecursive}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3.5 py-2.5">
                <code className="truncate font-mono text-sm font-semibold">{shellCmd}</code>
                <CopyButton value={shellCmd} label="Copy command" />
              </div>
            </div>

            {warning && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-warning"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{warning}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </ToolPageShell>
  );
}
