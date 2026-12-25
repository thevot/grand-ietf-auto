export type VirtualAction = 'enter' | 'interact' | 'space' | 'primary' | 'repair';

/** The pull of the touch stick in screen directions (y grows downwards), of length up to 1. */
export interface StickVector {
  x: number;
  y: number;
}

export interface VirtualInputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /** Set while the stick is pulled out of its dead zone. */
  stick: StickVector | null;
  space: boolean;
  shift: boolean;
  horn: boolean;
  onAction: ((action: VirtualAction) => void) | null;
}

export const virtualInput: VirtualInputState = {
  up: false,
  down: false,
  left: false,
  right: false,
  stick: null,
  space: false,
  shift: false,
  horn: false,
  onAction: null,
};

export function resetVirtualInput(): void {
  virtualInput.up = false;
  virtualInput.down = false;
  virtualInput.left = false;
  virtualInput.right = false;
  virtualInput.stick = null;
  virtualInput.space = false;
  virtualInput.shift = false;
  virtualInput.horn = false;
}
