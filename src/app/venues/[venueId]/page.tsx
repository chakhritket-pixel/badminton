import { BookingMatrixClient } from "@/components/BookingMatrixClient";
import { VenueReviewsSection } from "@/components/VenueReviewsSection";

export default async function VenueDetailPage({
  params,
}: {
  params: Promise<{ venueId: string }>;
}) {
  const { venueId } = await params;
  return (
    <div className="space-y-8">
      <BookingMatrixClient venueId={venueId} preview={process.env.COURTBOOK_PREVIEW === "1"} />
      <VenueReviewsSection venueId={venueId} />
    </div>
  );
}
