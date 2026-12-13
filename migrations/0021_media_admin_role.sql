-- Migration 0021: Seeded Media Admin role — global media administration without Core Admin
-- Holders get the Media & B2 tab and may upload/list/delete media across ALL chapters
-- (including global public scope), via isGlobalMediaAdmin() in src/lib/rbac.ts.
-- Deliberately least-privilege: member base role, only media + profile capabilities.
-- Assigning this role is Core-Admin-only (enforced in /api/users POST + PATCH).
PRAGMA foreign_keys = OFF;

INSERT INTO rbac_roles (slug, name, description, base_role, capabilities_json, is_system) VALUES
  (
    'media_admin',
    'Media Admin',
    'Global media administrator: upload, list and delete media across all chapters (Media & B2 only; no events, CMS, configs, deploys, applications, roles, links, or finance administration).',
    'member',
    '{"events":false,"cms":false,"tlm":false,"media":true,"configs":false,"deploys":false,"applications":false,"expenses":false,"roles":false,"profile":true,"links":false}',
    1
  )
ON CONFLICT(slug) DO NOTHING;

PRAGMA foreign_keys = ON;
