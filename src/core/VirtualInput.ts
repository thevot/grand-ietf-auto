export type VirtualAction = 'enter' | 'interact' | 'space' | 'primary' | 'repair';

export interface VirtualInputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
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
  virtualInput.space = false;
  virtualInput.shift = false;
  virtualInput.horn = false;
}
