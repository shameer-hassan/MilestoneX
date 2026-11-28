import { Banner } from "@/components/mx/banner";
import { PUBLIC_CONTENT_WARNING } from "@/lib/ipfs/config";

/** Always shown next to any evidence upload control (AC-IPFS-06). The consent checkbox itself is wired in D5. */
export function IpfsPublicNotice({ className }: { className?: string }) {
  return (
    <Banner tone="warning" title="Uploads are public" className={className}>
      {PUBLIC_CONTENT_WARNING}
    </Banner>
  );
}
