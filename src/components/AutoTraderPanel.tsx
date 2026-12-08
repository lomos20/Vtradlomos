import React from 'react';
import { AssetSymbol, Timeframe } from '../../shared/types';
import { TopLeadersCopyPanel } from './TopLeadersCopyPanel';

interface AutoTraderPanelProps {
  activeSymbol?: AssetSymbol;
  activeTimeframe?: Timeframe;
  latestObservedPrice?: number | null;
  onOpenDerivSettings?: () => void;
}

export const AutoTraderPanel: React.FC<AutoTraderPanelProps> = ({
  onOpenDerivSettings,
}) => {
  return <TopLeadersCopyPanel compact onOpenDerivSettings={onOpenDerivSettings} />;
};
