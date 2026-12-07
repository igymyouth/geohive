-- Migration 0010: Revert temporary chapters.custom_json structured showcase until igymweb Geo Maps move to GeoHive
PRAGMA foreign_keys = ON;

UPDATE chapters SET custom_json = '{}' WHERE code = 'ca';
ALTER TABLE chapters DROP COLUMN custom_json;
