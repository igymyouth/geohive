import { sanitizeLinkTargetUrl } from "./links";
import { sanitizePublicUrl } from "./members";
import type { ChapterGeoMapRecord } from "./types";

// Pure validation/normalization helpers for Chapter Geo Maps, extracted so
// they can be unit-tested without rendering. Editors paste GeoJSON into the
// dashboard; everything stored and served passes through here.

export const GEO_MAP_MAX_FEATURES = 500;
export const GEO_MAP_MAX_COORDS = 20000;
export const GEO_MAP_MAX_TEXT_CHARS = 512000;
export const GEO_MAP_MAX_SITES = 200;

export interface GeoMapSiteSummary {
  name: string;
  lat: number;
  lng: number;
  category: string;
  region: string;
}

/**
 * Sanitized per-feature properties. This is a superset of the Canada atlas
 * CSV columns (Name, Kind, Province or territory, Geologic time, Age, Why it
 * matters, Visiting, Designations, Pinned at, Read more) plus a photo URL.
 */
export interface GeoMapFeatureProperties {
  name: string;
  description: string;
  category: string;
  region: string;
  sub: string;
  period: string;
  ageText: string;
  ageMa: number | null;
  visiting: string;
  designations: string;
  pinnedAt: string;
  linkUrl: string;
  imageUrl: string;
  thumbUrl: string;
  photoArtist: string;
  photoLicense: string;
  photoLicenseUrl: string;
  photoPage: string;
}

export interface ValidatedGeoJson {
  geojson: {
    type: "FeatureCollection";
    features: Array<{
      type: "Feature";
      id?: string;
      geometry: { type: string; coordinates: unknown };
      properties: GeoMapFeatureProperties;
    }>;
  };
  featureCount: number;
  sites: GeoMapSiteSummary[];
}

export type GeoJsonValidation =
  | { ok: true; value: ValidatedGeoJson }
  | { ok: false; error: string };

const GEOMETRY_TYPES = new Set([
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function shortText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Walk a coordinates nest; returns false on the first invalid position. */
function checkCoordinates(coords: unknown, counter: { count: number }, depth: number): boolean {
  if (depth > 6) return false;
  if (!Array.isArray(coords) || coords.length === 0) return false;
  // A position is [lng, lat, ...] of finite numbers.
  if (coords.length > 0 && typeof coords[0] === "number") {
    counter.count += 1;
    if (counter.count > GEO_MAP_MAX_COORDS) return false;
    const lng = coords[0];
    const lat = coords[1];
    return (
      coords.every((n) => typeof n === "number" && Number.isFinite(n)) &&
      lng >= -180 &&
      lng <= 180 &&
      lat >= -90 &&
      lat <= 90
    );
  }
  return coords.every((c) => checkCoordinates(c, counter, depth + 1));
}

/**
 * Validate and normalize editor-supplied GeoJSON text. Accepts a
 * FeatureCollection or a single Feature. Properties are reduced to text-only
 * `name`/`description` (`title`/`desc` accepted as aliases) so stored data
 * can never carry markup into public consumers.
 */
export function validateChapterGeoJson(text: string): GeoJsonValidation {
  if (!text || !text.trim()) return { ok: false, error: "GeoJSON is empty." };
  if (text.length > GEO_MAP_MAX_TEXT_CHARS) {
    return { ok: false, error: `GeoJSON exceeds the ${GEO_MAP_MAX_TEXT_CHARS}-character limit.` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "GeoJSON is not valid JSON." };
  }
  if (!isRecord(parsed)) return { ok: false, error: "GeoJSON must be an object." };

  const rawFeatures: unknown[] =
    parsed.type === "FeatureCollection" && Array.isArray(parsed.features)
      ? parsed.features
      : parsed.type === "Feature"
        ? [parsed]
        : [];
  if (rawFeatures.length === 0) {
    return { ok: false, error: "GeoJSON must be a FeatureCollection or a Feature with at least one feature." };
  }
  if (rawFeatures.length > GEO_MAP_MAX_FEATURES) {
    return { ok: false, error: `GeoJSON has too many features (max ${GEO_MAP_MAX_FEATURES}).` };
  }

  const counter = { count: 0 };
  const features: ValidatedGeoJson["geojson"]["features"] = [];
  const sites: GeoMapSiteSummary[] = [];
  for (const raw of rawFeatures) {
    if (!isRecord(raw) || raw.type !== "Feature") {
      return { ok: false, error: "Every GeoJSON entry must be a Feature." };
    }
    const geometry = raw.geometry;
    if (!isRecord(geometry) || typeof geometry.type !== "string" || !GEOMETRY_TYPES.has(geometry.type)) {
      return { ok: false, error: "Unsupported or missing geometry type (allowed: Point, MultiPoint, LineString, MultiLineString, Polygon, MultiPolygon)." };
    }
    if (!checkCoordinates(geometry.coordinates, counter, 0)) {
      return { ok: false, error: "Invalid coordinates: positions must be finite [lng, lat] pairs within range." };
    }
    const props = isRecord(raw.properties) ? raw.properties : {};
    const name =
      shortText(props.name, 120) || shortText(props.title, 120) || `Site ${features.length + 1}`;
    const category =
      shortText(props.category, 60) || shortText(props.kind, 60) || shortText(props.cat, 60);
    const region =
      shortText(props.region, 80) || shortText(props.province, 80) || shortText(props.prov, 80);
    // Numeric age (millions of years) drives the deep-time bar in atlas UIs;
    // accept ageMa or the Canada atlas shape's numeric `age`.
    let ageMa: number | null = null;
    const rawAge = props.ageMa ?? props.age;
    if (rawAge !== undefined && rawAge !== null && rawAge !== "") {
      if (typeof rawAge !== "number" || !Number.isFinite(rawAge) || rawAge < 0 || rawAge > 4500) {
        return { ok: false, error: "ageMa (or numeric age) must be a number between 0 and 4500 (millions of years)." };
      }
      ageMa = rawAge;
    }
    // Photo credits: accept the Canada atlas nested `photo` object or the
    // flattened geo-map fields.
    const photo = isRecord(props.photo) ? props.photo : {};
    const properties: GeoMapFeatureProperties = {
      name,
      description:
        shortText(props.description, 600) ||
        shortText(props.why, 600) ||
        shortText(props.desc, 600),
      category,
      region,
      sub: shortText(props.sub, 80),
      period: shortText(props.period, 80),
      ageText: shortText(props.ageText, 200) || shortText(props.age, 200),
      ageMa,
      visiting: shortText(props.visiting, 600) || shortText(props.visit, 600),
      designations:
        shortText(props.designations, 300) ||
        (Array.isArray(props.tags) ? props.tags.map((t) => shortText(t, 80)).filter(Boolean).join("; ").slice(0, 300) : ""),
      pinnedAt: shortText(props.pinnedAt, 200) || shortText(props.pin, 200),
      linkUrl: sanitizeLinkTargetUrl(shortText(props.linkUrl, 500) || shortText(props.link, 500) || shortText(props.readMore, 500)) || "",
      imageUrl:
        sanitizePublicUrl(
          shortText(props.imageUrl, 500) || shortText(photo.src, 500) || shortText(props.photo, 500),
          true,
        ) || "",
      thumbUrl:
        sanitizePublicUrl(shortText(props.thumbUrl, 500) || shortText(photo.thumb, 500), true) || "",
      photoArtist: shortText(props.photoArtist, 120) || shortText(photo.artist, 120),
      photoLicense: shortText(props.photoLicense, 160) || shortText(photo.license, 160),
      photoLicenseUrl:
        sanitizeLinkTargetUrl(shortText(props.photoLicenseUrl, 500) || shortText(photo.licenseUrl, 500)) || "",
      photoPage:
        sanitizeLinkTargetUrl(shortText(props.photoPage, 500) || shortText(photo.page, 500)) || "",
    };
    const rawId = typeof raw.id === "string" ? raw.id.trim().toLowerCase() : "";
    const featureId = /^[a-z0-9][a-z0-9-]{0,79}$/.test(rawId) ? rawId : undefined;
    features.push({
      type: "Feature",
      ...(featureId ? { id: featureId } : {}),
      geometry: { type: geometry.type, coordinates: geometry.coordinates },
      properties,
    });
    if (sites.length < GEO_MAP_MAX_SITES) {
      if (geometry.type === "Point" && Array.isArray(geometry.coordinates)) {
        const [lng, lat] = geometry.coordinates as [number, number];
        sites.push({ name, lat, lng, category, region });
      } else if (
        geometry.type === "MultiPoint" &&
        Array.isArray(geometry.coordinates) &&
        Array.isArray(geometry.coordinates[0])
      ) {
        const [lng, lat] = geometry.coordinates[0] as [number, number];
        sites.push({ name, lat, lng, category, region });
      }
    }
  }

  return {
    ok: true,
    value: {
      geojson: { type: "FeatureCollection", features },
      featureCount: features.length,
      sites,
    },
  };
}

/** Parse stored GeoJSON for serving; returns null when absent/corrupt. */
export function parseStoredChapterGeoJson(text: string): ValidatedGeoJson["geojson"] | null {
  if (!text || !text.trim()) return null;
  const result = validateChapterGeoJson(text);
  return result.ok ? result.value.geojson : null;
}

export interface PublicGeoMapSummary {
  title: string;
  summary: string;
  center_lat: number | null;
  center_lng: number | null;
  zoom: number | null;
  attribution: string;
  feature_count: number;
  sites: GeoMapSiteSummary[];
  updated_at: string;
}

/**
 * Lightweight per-chapter summary embedded in the public chapters feed.
 * Geometry itself is intentionally excluded (served by the dedicated
 * public geo-map endpoint) so the directory bundle stays small.
 */
export function buildPublicGeoMapSummary(row: ChapterGeoMapRecord): PublicGeoMapSummary {
  const validated = row.geojson_text ? validateChapterGeoJson(row.geojson_text) : null;
  const value = validated?.ok ? validated.value : null;
  return {
    title: row.title || "",
    summary: row.summary || "",
    center_lat: row.center_lat,
    center_lng: row.center_lng,
    zoom: row.zoom,
    attribution: row.attribution || "",
    feature_count: value?.featureCount ?? 0,
    sites: value?.sites ?? [],
    updated_at: row.updated_at,
  };
}
