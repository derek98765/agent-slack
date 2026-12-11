import { create } from 'zustand';

/** The Status panel's toggle in the top bar. The open chat registers how to open and close its panel (`toggle`) and
 *  says whether it is open; with no chat open there is no toggle and the top bar shows no button. */
export const useStatusPanel = create<{ open: boolean; toggle: ((source: HTMLElement) => void) | null }>(() => ({ open: false, toggle: null }));
