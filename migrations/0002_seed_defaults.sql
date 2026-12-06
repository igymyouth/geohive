-- Seed baseline configuration entries & sample upcoming event for local development
INSERT OR IGNORE INTO cms_configs (key, scope, value_json, description, version) VALUES
  (
    'igymweb.feature_flags',
    'igymweb',
    '{"eventsApiShimEnabled":false,"applicationsInboxEnabled":true,"publicBannerText":""}',
    'Feature flags controlling gradual cutover of igymweb from hardcoded data to GeoHive DB shims.',
    1
  ),
  (
    'igymweb.redirects',
    'igymweb',
    '{"/uk":"/gb","/usa":"/us","/korea":"/kr"}',
    'Static ISO-2 alias redirects managed from GeoHive.',
    1
  ),
  (
    'geohive.email_routing',
    'geohive',
    '{"transactionalOrder":["gmail","brevo","resend"],"broadcastOrder":["brevo","resend"]}',
    'Provider failover order for the 3-provider emailer wrapper.',
    1
  );

INSERT OR IGNORE INTO events (
  id, slug, title, summary, description_md, event_type, chapter_code,
  location_text, is_virtual, starts_at, ends_at, timezone,
  registration_mode, capacity, registered_count, published
) VALUES (
  'evt_igym_2026_townhall',
  'igym-2026-global-geoscience-townhall',
  'I-GYM 2026 Global Geoscience Youth Townhall',
  'Annual cross-chapter gathering connecting student coordinators, IGEO mentors, and young earth scientists worldwide.',
  'Join student chapter leaders and earth science educators across 30+ countries for lightning talks, outreach planning, and collaborative field project pitches.\n\n- Chapter showcase lightning rounds\n- Earth Systems pedagogy Q&A\n- Regional outreach coordination breakouts',
  'flagship',
  NULL,
  'Online (Global Stream)',
  1,
  '2026-12-20T14:00:00.000Z',
  '2026-12-20T16:00:00.000Z',
  'UTC',
  'open',
  250,
  0,
  1
);
