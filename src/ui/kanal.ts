import type { KiKanal } from '../kern/copilot/bruecke.ts';

/** Einziger Weg zu Copilot: Der Nutzer fügt den Text dort selbst ein. */
export const zwischenablage: KiKanal = { name: 'Zwischenablage', uebergib: (text) => navigator.clipboard.writeText(text) };
