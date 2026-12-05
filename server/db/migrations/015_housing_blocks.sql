-- Where each student lives on campus, for the warden's home page and the travel manifest.
ALTER TABLE group_members ADD COLUMN IF NOT EXISTS housing_block TEXT;
