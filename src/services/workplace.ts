/**
 * Workplace Type Detection & Normalization Service
 * 
 * Accurately determines whether a job is "Remote", "Hybrid", or "On-site"
 * using affirmative title indicators, structured description headers,
 * and location context without false positives from boilerplate disclaimers.
 */

export interface WorkplaceDetectionInput {
  title?: string;
  location?: string;
  description?: string;
  rawWorkplaceType?: string;
}

export function detectWorkplaceType(
  titleOrInput?: string | WorkplaceDetectionInput,
  locArg?: string,
  descArg?: string,
  rawTypeArg?: string
): "Remote" | "Hybrid" | "On-site" {
  let title = "";
  let location = "";
  let description = "";
  let rawWorkplaceType = "";

  if (typeof titleOrInput === "object" && titleOrInput !== null) {
    title = titleOrInput.title || "";
    location = titleOrInput.location || "";
    description = titleOrInput.description || "";
    rawWorkplaceType = titleOrInput.rawWorkplaceType || "";
  } else {
    title = titleOrInput || "";
    location = locArg || "";
    description = descArg || "";
    rawWorkplaceType = rawTypeArg || "";
  }

  const titleLower = title.toLowerCase();
  const locLower = location.toLowerCase().trim();
  const rawTypeLower = rawWorkplaceType.toLowerCase().trim();

  // Strip HTML tags for clean regex scanning
  const cleanDesc = description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const descLower = cleanDesc.toLowerCase();

  // 1. Explicit On-Site Indicators (Highest Priority)
  // Check title, e.g. "(Onsite)", "On-site", "In-Office", "Plant-based"
  const titleHasOnsite =
    /\b(onsite|on-site|in-office|in office|plant-based|facility-based)\b/i.test(titleLower) ||
    /\((?:on-?site|in-?office)\)/i.test(titleLower);

  const rawIsOnsite =
    rawTypeLower === "on-site" || rawTypeLower === "onsite" || rawTypeLower === "in-office";

  // Check structured role headers in description (e.g. "Position Role Type: Onsite", "Workplace Type: On-site")
  const descHasOnsiteHeader =
    /(?:position\s+role\s+type|workplace\s+type|work\s+model|workplace|work\s+arrangement|role\s+type)\s*[:\-]\s*(?:onsite|on-site|in-office)/i.test(descLower) ||
    /\b(this\s+is\s+an?\s+on-?site\s+role|100%\s+on-?site|fully\s+on-?site|primarily\s+on-?site|must\s+work\s+on-?site|work\s+on-?site\s+only|on-?site\s+position|on-?site\s+role)\b/i.test(descLower);

  if (titleHasOnsite || rawIsOnsite || descHasOnsiteHeader) {
    return "On-site";
  }

  // 2. Explicit Hybrid Indicators
  const titleHasHybrid = /\b(hybrid)\b/i.test(titleLower) || /\(hybrid\)/i.test(titleLower);
  const locHasHybrid = locLower.includes("hybrid");
  const rawIsHybrid = rawTypeLower === "hybrid";
  const descHasHybridHeader =
    /(?:position\s+role\s+type|workplace\s+type|work\s+model|workplace|work\s+arrangement|role\s+type)\s*[:\-]\s*hybrid/i.test(descLower) ||
    /\b(this\s+is\s+a\s+hybrid\s+role|hybrid\s+schedule|hybrid\s+work\s+model|hybrid\s+arrangement|hybrid\s+position|days\s+in\s+office|days\s+per\s+week\s+in\s+office|days\s+on-?site)\b/i.test(descLower);

  if (titleHasHybrid || locHasHybrid || rawIsHybrid || descHasHybridHeader) {
    return "Hybrid";
  }

  // 3. Explicit Remote Indicators
  const titleHasRemote =
    /\b(remote|work\s+from\s+home|wfh|telecommute|virtual)\b/i.test(titleLower) ||
    /\((?:remote)\)/i.test(titleLower);
  const locIsRemote =
    locLower === "remote" ||
    locLower.startsWith("remote,") ||
    locLower.endsWith(", remote") ||
    locLower.includes("(remote)") ||
    locLower.includes("remote in ") ||
    locLower.includes("remote - ");
  const rawIsRemote = rawTypeLower === "remote";
  const descHasRemoteHeader =
    /(?:position\s+role\s+type|workplace\s+type|work\s+model|workplace|work\s+arrangement|role\s+type)\s*[:\-]\s*remote/i.test(descLower) ||
    /\b(100%\s+remote|fully\s+remote|strictly\s+remote|work\s+from\s+home\s+full-?time|this\s+is\s+a\s+(?:fully\s+)?remote\s+role|remote\s+position|remote\s+opportunity)\b/i.test(descLower);

  // 4. Fallback / Default when Ambiguous
  const isNationwide =
    locLower === "united states" ||
    locLower === "usa" ||
    locLower === "us" ||
    locLower === "anywhere";

  const hasPhysicalLocation = locLower.length > 0 && !locIsRemote && !isNationwide;

  // Affirmative remote proof in title, location string, or structured description header
  const isAffirmativeRemote = titleHasRemote || locIsRemote || descHasRemoteHeader;

  // A physical city/state (e.g. "Utica, NY", "Auburn Hills, MI") without affirmative remote evidence
  // in the title, location string, or description header is NEVER remote just because rawWorkplaceType says "Remote".
  // A rawType of "Remote" alone without affirmative evidence is rejected as an inherited search filter artifact.
  if (isAffirmativeRemote || (rawIsRemote && !hasPhysicalLocation)) {
    return "Remote";
  }

  // If location is nationwide / US without specific city, and description or title mentions remote work capabilities
  if (isNationwide) {
    return "Remote";
  }

  // If a physical city/state is specified (e.g. "San Marcos, TX", "Detroit, MI"):
  // Physical job locations without remote indicators default to On-site or Hybrid
  if (/\b(plant|facility|manufacturing|shop\s+floor|warehouse|assembly|laboratory|lab)\b/i.test(descLower)) {
    return "On-site";
  }

  // Default for physical locations
  return "Hybrid";
}
