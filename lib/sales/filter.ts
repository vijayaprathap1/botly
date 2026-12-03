// Pure filtering/mapping of Google Maps scraper items -> prospect rows. No I/O, fully unit-tested.

export const MIN_RATING = 4.3;
export const MIN_REVIEWS = 100;

/** Subset of compass/crawler-google-places output fields we use. */
export interface MapsPlace {
  placeId?: string | null;
  title?: string | null;
  categoryName?: string | null;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  website?: string | null;
  url?: string | null;
  totalScore?: number | null;
  reviewsCount?: number | null;
  permanentlyClosed?: boolean | null;
  temporarilyClosed?: boolean | null;
}

export interface ProspectRow {
  place_id: string;
  name: string;
  city: string;
  category: string | null;
  address: string | null;
  phone: string | null;
  website: string;
  maps_url: string | null;
  rating: number;
  review_count: number;
}

export type RejectReason =
  | 'missing_place_id'
  | 'closed'
  | 'no_website'
  | 'directory_or_social_only'
  | 'low_rating'
  | 'few_reviews'
  | 'duplicate';

/** Hosts that are not the clinic's own website: a demo crawled from these would be useless. */
const NOT_OWN_SITE = [
  'facebook.com', 'instagram.com', 'practo.com', 'justdial.com', 'lybrate.com',
  'sulekha.com', 'clinicspots.com', 'google.com', 'business.site', 'wa.me',
  'whatsapp.com', 'linktr.ee', 'youtube.com', 'x.com', 'twitter.com',
  // URL shorteners: they hide where the link goes, so it is not a site we can crawl for a demo.
  'tinyurl.com', 'bit.ly', 'goo.gl', 'g.co', 't.co', 'ow.ly', 'is.gd', 'rb.gy', 'cutt.ly', 'shorturl.at',
  'tiny.cc', 'rebrand.ly', 'bl.ink', 's.id', 'v.gd', 't.ly', 'buff.ly', 'lnkd.in',
];

export function isOwnWebsite(url: string): boolean {
  let host: string;
  try {
    host = new URL(url.startsWith('http') ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  return !NOT_OWN_SITE.some((d) => host === d || host.endsWith(`.${d}`));
}

export function rejectReason(p: MapsPlace): RejectReason | null {
  if (!p.placeId) return 'missing_place_id';
  if (p.permanentlyClosed || p.temporarilyClosed) return 'closed';
  if (!p.website || !p.website.trim()) return 'no_website';
  if (!isOwnWebsite(p.website)) return 'directory_or_social_only';
  if (typeof p.totalScore !== 'number' || p.totalScore < MIN_RATING) return 'low_rating';
  if (typeof p.reviewsCount !== 'number' || p.reviewsCount < MIN_REVIEWS) return 'few_reviews';
  return null;
}

export function toProspect(p: MapsPlace, city: string): ProspectRow {
  return {
    place_id: p.placeId!,
    name: (p.title ?? '').trim() || 'Unknown clinic',
    city,
    category: p.categoryName ?? null,
    address: p.address ?? null,
    phone: p.phone ?? null,
    website: p.website!.trim(),
    maps_url: p.url ?? null,
    rating: Math.round(p.totalScore! * 10) / 10,
    review_count: p.reviewsCount!,
  };
}

export interface FilterResult {
  kept: ProspectRow[];
  rejected: Record<RejectReason, number>;
  total: number;
}

export function filterPlaces(items: MapsPlace[], city: string): FilterResult {
  const rejected: Record<RejectReason, number> = {
    missing_place_id: 0, closed: 0, no_website: 0, directory_or_social_only: 0,
    low_rating: 0, few_reviews: 0, duplicate: 0,
  };
  const seen = new Set<string>();
  const kept: ProspectRow[] = [];
  for (const item of items) {
    const reason = rejectReason(item);
    if (reason) { rejected[reason]++; continue; }
    if (seen.has(item.placeId!)) { rejected.duplicate++; continue; }
    seen.add(item.placeId!);
    kept.push(toProspect(item, city));
  }
  kept.sort((a, b) => b.review_count - a.review_count || b.rating - a.rating);
  return { kept, rejected, total: items.length };
}
