/**
 * Base wa.me deep link with a prefilled message.
 *
 * `phone` must already be normalized E.164 digits without "+" (628…), as
 * stored on AgentProfile.whatsappPhone.
 */
function whatsappLink(phone: string, message: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

/**
 * Buyer -> agent, from a listing page: "Halo, saya tertarik dengan {title} —
 * {listingUrl}".
 */
export function buildWhatsappLink({
  phone,
  title,
  listingUrl,
}: {
  phone: string;
  title: string;
  listingUrl: string;
}): string {
  return whatsappLink(phone, `Halo, saya tertarik dengan ${title} — ${listingUrl}`);
}

/**
 * Admin -> agent, from the agent list. Deliberately a neutral opener rather
 * than anything about a specific listing or account action: the admin is
 * reaching out for whatever prompted them to click, and an assumed subject
 * would just have to be deleted before typing.
 */
export function buildAgentWhatsappLink({
  phone,
  agentName,
}: {
  phone: string;
  agentName: string;
}): string {
  return whatsappLink(phone, `Halo ${agentName}, saya dari tim RumahPost.`);
}
