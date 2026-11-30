
export const defaultPanelWidth = 300;
export const minPanelWidth = 240;
export const maxPanelWidth = 400;

export function clampPanelWidth(width: number, available = maxPanelWidth): number {
  return Math.min(Math.max(minPanelWidth, Math.min(maxPanelWidth, available)), Math.max(minPanelWidth, Math.round(width)));
}

export function readPanelWidth(saved: string | null): number {
  return saved !== null && /^\d+$/.test(saved) && Number.isFinite(Number(saved))
    ? clampPanelWidth(Number(saved))
    : defaultPanelWidth;
}
