"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { BASE_DESTINATIONS } from "./base-destinations";
import { isInternalHref, type Destination } from "./types";

interface PaletteState {
  readonly open: boolean;
  /** Registered destinations first (the page's own), then the always-available ones; ids are unique. */
  readonly destinations: readonly Destination[];
}

interface PaletteActions {
  /** Open the palette. `opener` is where focus returns on close (defaults to the focused element). */
  readonly openPalette: (opener?: HTMLElement | null) => void;
  readonly closePalette: () => void;
  /** Offer extra destinations while the caller is mounted; returns the function that withdraws them. */
  readonly registerDestinations: (source: string, items: readonly Destination[]) => () => void;
  readonly openerRef: RefObject<HTMLElement | null>;
}

const NO_OPENER: RefObject<HTMLElement | null> = { current: null };

// Without a provider the palette is simply inert (registering and opening do nothing), never an error.
const StateContext = createContext<PaletteState>({ open: false, destinations: BASE_DESTINATIONS });
const ActionsContext = createContext<PaletteActions>({
  openPalette: () => undefined,
  closePalette: () => undefined,
  registerDestinations: () => () => undefined,
  openerRef: NO_OPENER,
});

function isUsable(d: Destination): boolean {
  return d.id !== "" && d.label.trim() !== "" && isInternalHref(d.href);
}

function merge(sources: ReadonlyMap<string, readonly Destination[]>): Destination[] {
  const seen = new Set<string>();
  const merged: Destination[] = [];
  for (const d of [...[...sources.values()].flat(), ...BASE_DESTINATIONS]) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    merged.push(d);
  }
  return merged;
}

/**
 * Holds the palette's open state and the registry of destinations. Mount it once, high enough to wrap both the
 * header (trigger) and the page content (which registers destinations).
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<ReadonlyMap<string, readonly Destination[]>>(() => new Map());
  const openerRef = useRef<HTMLElement | null>(null);

  const openPalette = useCallback((opener?: HTMLElement | null) => {
    const active = document.activeElement;
    openerRef.current = opener ?? (active instanceof HTMLElement ? active : null);
    setOpen(true);
  }, []);
  const closePalette = useCallback(() => setOpen(false), []);
  const registerDestinations = useCallback((source: string, items: readonly Destination[]) => {
    const usable = items.filter(isUsable);
    setSources((prev) => new Map(prev).set(source, usable));
    return () =>
      setSources((prev) => {
        if (!prev.has(source)) return prev;
        const next = new Map(prev);
        next.delete(source);
        return next;
      });
  }, []);

  const actions = useMemo<PaletteActions>(
    () => ({ openPalette, closePalette, registerDestinations, openerRef }),
    [openPalette, closePalette, registerDestinations],
  );
  const destinations = useMemo(() => merge(sources), [sources]);
  const state = useMemo<PaletteState>(() => ({ open, destinations }), [open, destinations]);

  return (
    <ActionsContext.Provider value={actions}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ActionsContext.Provider>
  );
}

export function usePaletteState(): PaletteState {
  return useContext(StateContext);
}

export function usePaletteActions(): PaletteActions {
  return useContext(ActionsContext);
}

/** Offer `items` in the palette for as long as the calling component is mounted. `source` names the registration. */
export function useRegisterDestinations(source: string, items: readonly Destination[]): void {
  const { registerDestinations } = usePaletteActions();
  useEffect(() => registerDestinations(source, items), [registerDestinations, source, items]);
}

/**
 * Render-nothing component for Server Components: `<PaletteDestinations source="company:<id>" items={...} />`
 * registers the items for the lifetime of the page/layout that rendered it.
 */
export function PaletteDestinations({ source, items }: { source: string; items: readonly Destination[] }) {
  useRegisterDestinations(source, items);
  return null;
}
