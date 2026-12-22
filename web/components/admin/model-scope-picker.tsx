"use client";

import { useMemo, useState } from "react";
import { Check, Layers, Loader2, Pin, Wand2, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";

/**
 * Model access for an API key, chosen by family.
 *
 * A family scope (`claude-sonnet-latest`) allows every current and future
 * version of that family and resolves to the newest one, so new releases need
 * no key edits. A specific version can still be pinned under its family; a
 * pinned id allows only that version.
 */

export const FAMILY_SUFFIX = "-latest";

export interface ScopeModel {
  id: string;
  name: string;
  vendor: string;
  category?: string;
  preview?: boolean;
  /** `<family>-latest`, from the proxy; null for ids without a version. */
  family_scope?: string | null;
  capabilities?: {
    supports?: {
      tool_calls?: boolean;
      parallel_tool_calls?: boolean;
    };
  } | null;
}

interface Family {
  scope: string;
  label: string;
  category: string;
  newest: ScopeModel;
  /** Newest first. */
  versions: ScopeModel[];
}

export function isFamilyScope(scope: string): boolean {
  return scope.toLowerCase().endsWith(FAMILY_SUFFIX);
}

const UPPER_WORDS = new Set(["gpt", "mai", "o1", "o3", "o4"]);

/** `claude-sonnet-latest` → `Claude Sonnet`. */
export function familyLabel(scope: string): string {
  return scope
    .slice(0, -FAMILY_SUFFIX.length)
    .split("-")
    .filter(Boolean)
    .map((w) => (UPPER_WORDS.has(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

/** How a scope or default reads in the UI: families say they track the newest. */
export function scopeLabel(scope: string): string {
  return isFamilyScope(scope) ? `${familyLabel(scope)} (newest)` : scope;
}

/**
 * The family scope an id belongs to, by the proxy's rule (model-resolver
 * parseModelId): drop the version token and any date tokens.
 * `claude-sonnet-4.6` → `claude-sonnet-latest`; null without a version.
 */
export function familyScopeOfId(id: string): string | null {
  const family: string[] = [];
  let version = false;
  let inDate = false;
  for (const t of id.toLowerCase().split("-")) {
    if (/^\d{4}$/.test(t)) inDate = true;
    if (/^\d+$/.test(t) && inDate) continue;
    if (/^\d{1,2}(\.\d+)*$/.test(t)) {
      version = true;
      continue;
    }
    if (/^\d+$/.test(t)) continue;
    family.push(t);
  }
  return version && family.length ? `${family.join("-")}${FAMILY_SUFFIX}` : null;
}

function versionOf(id: string): number[] {
  const token = id
    .toLowerCase()
    .split("-")
    .find((t) => /^\d{1,2}(\.\d+)*$/.test(t));
  return token ? token.split(".").map(Number) : [];
}

/** Same order the proxy resolves in: stable before preview, then highest version. */
function newerFirst(a: ScopeModel, b: ScopeModel): number {
  if (!!a.preview !== !!b.preview) return a.preview ? 1 : -1;
  const va = versionOf(a.id);
  const vb = versionOf(b.id);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] ?? 0) - (va[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.id.length - b.id.length;
}

const hasTools = (m: ScopeModel) => !!m.capabilities?.supports?.tool_calls;

const CATEGORIES = ["powerful", "versatile", "lightweight"] as const;

export function useModelFamilies(models: ScopeModel[]) {
  return useMemo(() => {
    const byScope = new Map<string, ScopeModel[]>();
    const standalone: ScopeModel[] = [];
    for (const m of models) {
      if (m.family_scope) {
        const list = byScope.get(m.family_scope) ?? [];
        list.push(m);
        byScope.set(m.family_scope, list);
      } else {
        standalone.push(m);
      }
    }
    const families: Family[] = [...byScope.entries()].map(([scope, list]) => {
      const versions = [...list].sort(newerFirst);
      return {
        scope,
        label: familyLabel(scope),
        category: versions[0].category ?? "versatile",
        newest: versions[0],
        versions,
      };
    });
    families.sort((a, b) => a.label.localeCompare(b.label));
    standalone.sort((a, b) => a.id.localeCompare(b.id));
    return { families, standalone };
  }, [models]);
}

/** Turn recommended model ids into family scopes where the model has a family. */
export function toFamilyScopes(ids: string[], models: ScopeModel[]): string[] {
  const familyOf = new Map(models.map((m) => [m.id, m.family_scope ?? null]));
  return [...new Set(ids.map((id) => familyOf.get(id) ?? id))];
}

export function ModelScopePicker({
  models,
  loading,
  scopes,
  onScopesChange,
  defaultModel,
  onDefaultChange,
  onRecommend,
}: {
  models: ScopeModel[];
  loading: boolean;
  scopes: string[];
  onScopesChange: (scopes: string[]) => void;
  defaultModel: string | null;
  onDefaultChange: (model: string | null) => void;
  onRecommend: () => void;
}) {
  const [toolOnly, setToolOnly] = useState(false);
  const { families, standalone } = useModelFamilies(models);

  const toolFamilies = families.filter((f) => hasTools(f.newest));
  const toolStandalone = standalone.filter(hasTools);
  const toolCapableCount = toolFamilies.length + toolStandalone.length;

  const apply = (next: string[]) => {
    onScopesChange(next);
    if (defaultModel && !next.includes(defaultModel)) onDefaultChange(null);
  };

  const toggleFamily = (family: Family) => {
    if (scopes.includes(family.scope)) {
      apply(scopes.filter((s) => s !== family.scope));
    } else {
      // The family already allows every version, so its pins are dropped,
      // retired versions included.
      const inFamily = (s: string) => familyScopeOfId(s) === family.scope;
      const next = [...scopes.filter((s) => !inFamily(s)), family.scope];
      onScopesChange(next);
      if (defaultModel && inFamily(defaultModel)) onDefaultChange(family.scope);
      else if (defaultModel && !next.includes(defaultModel)) onDefaultChange(null);
    }
  };

  const togglePin = (id: string) => {
    apply(scopes.includes(id) ? scopes.filter((s) => s !== id) : [...scopes, id]);
  };

  const selectAllToolCapable = () => {
    apply([...toolFamilies.map((f) => f.scope), ...toolStandalone.map((m) => m.id)]);
  };

  const visibleFamilies = toolOnly ? toolFamilies : families;
  const visibleStandalone = toolOnly ? toolStandalone : standalone;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Allowed model families</Label>
        <p className="text-xs text-muted-foreground">
          A family always uses its newest version, so new releases work without editing the key.
          Pin a version only to hold the key on it. Leave empty for all models.
        </p>
        {loading ? (
          <div className="flex items-center gap-2 py-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Loading models…</span>
          </div>
        ) : (
          <div className="rounded-lg border border-border/50 bg-background/50">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border/50 px-3 py-1.5">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <Switch checked={toolOnly} onCheckedChange={setToolOnly} />
                <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground inline-flex items-center gap-1">
                  <Wrench className="w-3 h-3" /> Tool-capable only
                </span>
                <span className="font-mono text-[10px] text-muted-foreground/60">({toolCapableCount})</span>
              </label>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px] font-mono uppercase tracking-widest text-copilot-purple gap-1"
                  onClick={onRecommend}
                  title="Ask a Copilot model to recommend a scope for your project"
                >
                  <Wand2 className="w-3 h-3" /> Help me choose
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground"
                  onClick={selectAllToolCapable}
                  disabled={toolCapableCount === 0}
                  title="Select every model family Copilot exposes tool calling for"
                >
                  Select all tool-capable
                </Button>
              </div>
            </div>
            <ScrollArea className="h-56">
              <div className="space-y-3 p-3">
                {CATEGORIES.map((cat) => {
                  const list = visibleFamilies.filter((f) => f.category === cat);
                  if (list.length === 0) return null;
                  return (
                    <div key={cat} className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{cat}</span>
                      <div className="space-y-1">
                        {list.map((family) => (
                          <FamilyRow
                            key={family.scope}
                            family={family}
                            selected={scopes.includes(family.scope)}
                            pinned={scopes}
                            onToggleFamily={() => toggleFamily(family)}
                            onTogglePin={togglePin}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
                {visibleStandalone.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                      Other models (no version family)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {visibleStandalone.map((m) => (
                        <Badge
                          key={m.id}
                          variant={scopes.includes(m.id) ? "default" : "outline"}
                          className="cursor-pointer select-none gap-1"
                          onClick={() => togglePin(m.id)}
                        >
                          {scopes.includes(m.id) && <Check className="w-3 h-3" />}
                          {m.id}
                          {hasTools(m) && <Wrench className="w-3 h-3 opacity-70" />}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>
            {scopes.length > 0 && (
              <div className="border-t border-border/50 px-3 py-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-muted-foreground h-6 px-2"
                  onClick={() => apply([])}
                >
                  Clear selection ({scopes.length})
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {scopes.length > 0 && (
        <div className="space-y-2">
          <Label>Default model</Label>
          <p className="text-xs text-muted-foreground">
            Used when a request doesn&apos;t name a model. A family default always uses its newest version.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {scopes.map((scope) => (
              <Badge
                key={scope}
                variant={defaultModel === scope ? "default" : "outline"}
                className="cursor-pointer select-none transition-colors"
                onClick={() => onDefaultChange(defaultModel === scope ? null : scope)}
              >
                {defaultModel === scope && <Check className="w-3 h-3 mr-0.5" />}
                {scopeLabel(scope)}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function FamilyRow({
  family,
  selected,
  pinned,
  onToggleFamily,
  onTogglePin,
}: {
  family: Family;
  selected: boolean;
  pinned: string[];
  onToggleFamily: () => void;
  onTogglePin: (id: string) => void;
}) {
  const tools = hasTools(family.newest);
  const parallel = !!family.newest.capabilities?.supports?.parallel_tool_calls;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge
        variant={selected ? "default" : "outline"}
        className="cursor-pointer select-none gap-1"
        onClick={onToggleFamily}
        title={
          tools
            ? parallel
              ? "Copilot accepts tool calls (parallel) on this family's newest model"
              : "Copilot accepts tool calls on this family's newest model"
            : "Copilot does NOT expose tool calling on this family's newest model"
        }
      >
        {selected && <Check className="w-3 h-3" />}
        {family.label}
        {tools && <Wrench className="w-3 h-3 opacity-70" />}
        {parallel && <Layers className="w-3 h-3 opacity-70" />}
      </Badge>
      <span className="font-mono text-[10px] text-muted-foreground">→ {family.newest.id}</span>
      {family.versions.length > 0 && (
        <span className="flex flex-wrap items-center gap-1">
          {family.versions.map((v) => {
            const isPinned = pinned.includes(v.id);
            return (
              <button
                key={v.id}
                type="button"
                disabled={selected}
                onClick={() => onTogglePin(v.id)}
                title={`${v.id}: ${
                  selected
                    ? "included, the family allows every version"
                    : isPinned
                      ? "pinned, this exact version is allowed"
                      : "pin this exact version"
                }`}
                className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors disabled:cursor-default ${
                  isPinned
                    ? "border-primary/60 bg-primary/15 text-foreground"
                    : selected
                      ? "border-border/40 text-muted-foreground/50"
                      : "border-border/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                {isPinned && <Pin className="w-2.5 h-2.5" />}
                {versionOf(v.id).join(".") || v.id}
                {v.preview && <span className="opacity-60">β</span>}
              </button>
            );
          })}
        </span>
      )}
    </div>
  );
}
