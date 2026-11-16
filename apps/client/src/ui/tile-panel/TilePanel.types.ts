import type { Controllers } from '../../session/controllers';

export interface TilePanelProps {
  readonly controllers: Controllers;
  readonly onClose: () => void;
}
