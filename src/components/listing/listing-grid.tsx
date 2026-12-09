import {
  ListingCard,
  type ListingCardData,
} from "@/components/listing/listing-card";

export function ListingGrid({ listings }: { listings: ListingCardData[] }) {
  return (
    <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {listings.map((listing) => (
        <li key={listing.slug}>
          <ListingCard listing={listing} />
        </li>
      ))}
    </ul>
  );
}
