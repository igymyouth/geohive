-- Migration 0009: Structured Chapter Showcase JSON (maps/atlases & links, e.g. Canada geo map)
PRAGMA foreign_keys = ON;

ALTER TABLE chapters ADD COLUMN custom_json TEXT NOT NULL DEFAULT '{}';

UPDATE chapters
SET lat = COALESCE(lat, 56.1304),
    lng = COALESCE(lng, -106.3468),
    custom_json = '{"eyebrow":"Chapter showcase","title":"Geological Sites of Canada","description":"An interactive atlas built by the I-GYM Canadian Chapter featuring 73 fossil sites, rock and mineral localities, landforms, and museums across all 13 provinces and territories.","embedUrl":"/ca/geological-sites-of-canada.html","embedTitle":"Geological Sites of Canada — I-GYM Canadian Chapter","links":[{"label":"Open full-screen","href":"/ca/geological-sites-of-canada.html","primary":true,"external":true},{"label":"Download CSV","href":"/ca/geological-sites-of-canada.csv","download":"geological-sites-of-canada.csv"},{"label":"Photo credits","href":"/ca/photo-credits.txt","external":true}]}',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE code = 'ca' AND (custom_json IS NULL OR custom_json = '{}' OR custom_json = '');
