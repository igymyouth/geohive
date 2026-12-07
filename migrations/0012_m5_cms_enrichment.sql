-- Migration 0012: Milestone 5 GeoHive CMS Enrichment & Canada Showcase Backport
PRAGMA foreign_keys = ON;

-- Enrich outreach_items for optional long-form stories & B2 media galleries
ALTER TABLE outreach_items ADD COLUMN slug TEXT;
ALTER TABLE outreach_items ADD COLUMN kicker TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN byline_text TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN byline_name TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN lede TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN body_md TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN steps_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE outreach_items ADD COLUMN facts_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE outreach_items ADD COLUMN acknowledgements_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE outreach_items ADD COLUMN afterword TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN closing TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_items ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE outreach_items ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_items_slug
  ON outreach_items(slug)
  WHERE slug IS NOT NULL AND slug != '';

CREATE INDEX IF NOT EXISTS idx_outreach_items_pub_order
  ON outreach_items(published, sort_order, created_at DESC);

-- Enrich past_events for structured workshop write-ups
ALTER TABLE past_events ADD COLUMN subtitle TEXT NOT NULL DEFAULT '';
ALTER TABLE past_events ADD COLUMN dates_label TEXT NOT NULL DEFAULT '';
ALTER TABLE past_events ADD COLUMN venue TEXT NOT NULL DEFAULT '';
ALTER TABLE past_events ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE past_events ADD COLUMN facts_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE past_events ADD COLUMN sections_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE past_events ADD COLUMN aims_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE past_events ADD COLUMN vision TEXT NOT NULL DEFAULT '';
ALTER TABLE past_events ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_past_events_pub_order
  ON past_events(published, sort_order, year_label DESC, created_at DESC);

-- Backport Canada's hardcoded CHAPTER_CUSTOM_CONTENT.ca into chapters.custom_html (if blank)
UPDATE chapters
SET custom_html = '<div class="custom-header">
  <div>
    <p class="eyebrow">Chapter showcase</p>
    <h2>Geological Sites of Canada</h2>
    <p class="custom-copy">An interactive atlas built by the I-GYM Canadian Chapter featuring 73 fossil sites, rock and mineral localities, landforms, and museums across all 13 provinces and territories.</p>
  </div>
  <div class="custom-actions">
    <a href="/ca/geological-sites-of-canada.html" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open full-screen <span aria-hidden="true">&#8599;</span></a>
    <a href="/ca/geological-sites-of-canada.csv" download="geological-sites-of-canada.csv" class="btn btn-ghost">Download CSV</a>
    <a href="/ca/photo-credits.txt" target="_blank" rel="noopener noreferrer" class="btn btn-ghost">Photo credits <span aria-hidden="true">&#8599;</span></a>
  </div>
</div>
<div class="card custom-shell">
  <iframe src="/ca/geological-sites-of-canada.html" title="Geological Sites of Canada — I-GYM Canadian Chapter" class="custom-frame" loading="lazy"></iframe>
</div>',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE code = 'ca' AND trim(COALESCE(custom_html, '')) = '';
