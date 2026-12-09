import type { Metadata } from "next";

import {
  BrowsePage,
  browseMetadata,
  type BrowseRouteProps,
} from "@/app/(public)/_lib/browse-page";

export function generateMetadata(props: BrowseRouteProps): Promise<Metadata> {
  return browseMetadata("SEWA", props);
}

export default function SewaTipeKotaPage(props: BrowseRouteProps) {
  return <BrowsePage purpose="SEWA" {...props} />;
}
