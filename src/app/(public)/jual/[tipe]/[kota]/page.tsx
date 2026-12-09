import type { Metadata } from "next";

import {
  BrowsePage,
  browseMetadata,
  type BrowseRouteProps,
} from "@/app/(public)/_lib/browse-page";

export function generateMetadata(props: BrowseRouteProps): Promise<Metadata> {
  return browseMetadata("JUAL", props);
}

export default function JualTipeKotaPage(props: BrowseRouteProps) {
  return <BrowsePage purpose="JUAL" {...props} />;
}
