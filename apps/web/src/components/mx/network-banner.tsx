import { Banner } from "@/components/mx/banner";
import { Button } from "@/components/ui/button";

export type NetworkBannerProps = {
  /** Name of the network the wallet is on, or undefined if unknown. */
  currentNetwork?: string;
  expectedNetwork: string;
  /** Called when the user asks to switch. Wiring is added in D5; presentational for now. */
  onSwitch?: () => void;
  switching?: boolean;
};

/** Wrong-network notice (AC-WEB-03). Presentational: no wallet logic here. */
export function NetworkBanner({ currentNetwork, expectedNetwork, onSwitch, switching }: NetworkBannerProps) {
  return (
    <Banner
      tone="warning"
      title="Wrong network"
      action={
        <Button size="sm" variant="outline" onClick={onSwitch} loading={switching} disabled={!onSwitch}>
          Switch to {expectedNetwork}
        </Button>
      }
    >
      Your wallet is connected to {currentNetwork ?? "an unsupported network"}. MilestoneX works on {expectedNetwork}. Actions that
      send transactions are disabled until you switch.
    </Banner>
  );
}
